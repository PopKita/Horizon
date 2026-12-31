import { isDeepStrictEqual as equal } from "node:util";
import type { SqlExecutor } from "../storage/database.js";
import type { ApiPrincipal, ApiResponse } from "../core/http-routes.js";

type Row = { id: string; revision: number; document: Record<string, unknown> };

export class WorkspaceRepository {
  private readonly rows = new Map<string, Row>();
  constructor(private readonly db?: SqlExecutor) {}

  async list(id?: string): Promise<Row[]> {
    if (!this.db) return structuredClone([...this.rows.values()].filter(row => !id || row.id === id));
    return (await this.db.query<Row>("SELECT id, revision, document FROM testing_workspaces WHERE ($1::text IS NULL OR id=$1) ORDER BY id", [id ?? null])).rows;
  }

  async save(row: Row, actor: string): Promise<boolean> {
    if (!this.db) {
      if ((this.rows.get(row.id)?.revision ?? 0) !== row.revision) return false;
      this.rows.set(row.id, structuredClone({ ...row, revision: row.revision + 1 }));
      return true;
    }
    const result = await this.db.query(row.revision
      ? "UPDATE testing_workspaces SET document=$2, updated_by=$3, updated_at=now(), revision=revision+1 WHERE id=$1 AND revision=$4"
      : "INSERT INTO testing_workspaces (id, document, updated_by, revision) VALUES ($1,$2,$3,1) ON CONFLICT DO NOTHING",
    [row.id, JSON.stringify(row.document), actor, ...(row.revision ? [row.revision] : [])]);
    return result.rowCount === 1;
  }
}

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}
function safe(value: unknown, depth = 0): boolean {
  if (depth > 20) return false;
  if (typeof value === "string") return !value.includes("\0");
  return !value || typeof value !== "object" || Object.entries(value).every(([key, item]) =>
    !["__proto__", "constructor", "prototype"].includes(key) && safe(item, depth + 1));
}
function snapshot(value: unknown): boolean {
  return record(value) && typeof value.id === "string" && typeof value.title === "string"
    && Number.isInteger(value.version) && Array.isArray(value.requirements) && Array.isArray(value.platforms)
    && Array.isArray(value.steps) && value.steps.every(step => record(step)
      && typeof step.action === "string" && typeof step.expected === "string");
}
function valid(d: Record<string, unknown>) {
  const { groups, data, links, needs, info, suites, plans, logs, children, owners, dirs } = d;
  const strings = (v: unknown): v is string[] => Array.isArray(v) && v.every(x => typeof x === "string" && x.trim());
  const index = (i: unknown, list: unknown[]) => typeof i === "number" && Number.isInteger(i) && i >= 0 && i < list.length;
  return safe(d) && typeof d.name === "string" && d.name.trim() && typeof d.prefix === "string" && /^[a-zA-Z0-9-]+-$/.test(d.prefix)
    && typeof d.version === "string" && (!d.archivedChildren || (Array.isArray(d.archivedChildren) && d.archivedChildren.every(Number.isInteger)))
    && strings(groups) && groups.length >= 2 && strings(d.platforms) && strings(needs)
    && Array.isArray(info) && info.length === needs.length && info.every(record)
    && Array.isArray(data) && Array.isArray(links) && data.length === links.length
    && (!children || (strings(children) && Array.isArray(owners) && Array.isArray(dirs) && dirs.length === groups.length
      && owners.length === data.length && owners.every((x,i) => index(x, children) && x === dirs[data[i]?.[0]])))
    && data.every((row,i) => Array.isArray(row) && row[0] && index(row[0], groups) && typeof row[1] === "string"
      && typeof row[12] === "string" && row[12] === d.prefix + String(101 + i)
      && typeof row[2] === "string" && /^P[0-3]$/.test(row[2]) && typeof row[3] === "string" && typeof row[8] === "string" && [true,false,null,"待评审","已废弃"].includes(row[7])
      && record(row[9]) && Number.isInteger(row[9].v) && Array.isArray(row[9].steps) && row[9].steps.length && row[9].steps.every((step: unknown) => strings(step) && step.length === 2)
      && strings(row[9].platforms) && Array.isArray(row[11]) && row[11].length && row[11].every((h: unknown) => record(h) && snapshot(h.snap) && record(h.snap) && h.snap.id === row[12])
      && Array.isArray(links[i]) && links[i].every((n: unknown) => index(n, needs)))
    && Array.isArray(suites) && suites.every(s => record(s) && Array.isArray(s.ids) && s.ids.every((n: unknown) => index(n, data)))
    && Array.isArray(plans) && plans.every(p => record(p) && record(p.cfg) && strings(p.cfg.targets) && strings(p.suites) && typeof p.uid === "string" && Array.isArray(p.items)
      && p.items.every((x: unknown) => record(x) && snapshot(x.c) && Array.isArray(x.trace) && (!x.events || Array.isArray(x.events))))
    && Array.isArray(logs) && logs.every(l => record(l) && strings(l.values) && l.values.length === 6 && plans.some(p => p.uid === l.plan && index(l.index, p.items)));
}

const error = (status: number, message: string) => ({ status, body: { error: message } });
export async function saveWorkspace(repo: WorkspaceRepository, input: unknown, user?: ApiPrincipal): Promise<ApiResponse> {
  const allowed = (permission: string) => user?.permissions.includes("cases:" + permission);
  if (!user || user.kind !== "user" || !user.permissions.includes("management:read")) return error(403, "无操作权限");
  if (!record(input) || typeof input.id !== "string" || !/^(catalog|local):[\w-]{1,128}$/.test(input.id)
    || typeof input.revision !== "number" || !Number.isSafeInteger(input.revision) || !record(input.document)
    || !valid(input.document)) return error(400, "项目数据格式无效，请检查必填字段和特殊字符");
  const { id, revision, document } = input;
  const previous = (await repo.list(id))[0];
  const conflict = error(409, "该项目已被其他人修改，请先导出本地修改，再刷新核对");
  if ((previous?.revision ?? 0) !== revision) return conflict;
  const old = previous?.document ?? {};
  if (previous && old.prefix !== document.prefix) return error(400, "项目编号不可更改");
  const changed = (keys: string[]) => keys.some(k => !equal(old[k] ?? [], document[k] ?? []));
  const denied = error(403, "没有相应的测试管理权限");
  if (!allowed("manage") && ((!previous && id.startsWith("local:")) || changed(["children","dirs","archivedChildren"])
    || (previous && changed(["groups","name","platforms"])))) return denied;
  if (!allowed("execute") && changed(["plans","logs"])) return denied;
  if (!allowed("edit") && changed(["data","owners","links","suites","needs","info"])) return denied;
  if (!allowed("edit") && !allowed("execute") && !allowed("manage")) return denied;
  const rows = document.data as unknown[][];
  const prior = (old.data ?? []) as unknown[][];
  if (rows.length < prior.length) return error(400, "请使用回收站");
  for (const [i, row] of rows.entries()) {
    const history = row[11] as Record<string, unknown>[];
    const before = (prior[i]?.[11] ?? []) as unknown[];
    const count = history.length - before.length;
    if (count === 0 && prior[i] && (!equal(row.slice(1, 11), prior[i]?.slice(1, 11)) || !equal((document.links as unknown[])[i], (old.links as unknown[])[i]))) {
      return error(400, "修改用例时必须追加编辑记录");
    }
    if (count < 0 || !equal(history.slice(count), before)) return error(400, "不能覆盖历史记录");
    for (const entry of history.slice(0, count)) {
      entry.actor = user.displayName || user.username || user.id;
      entry.actorId = user.id;
    }
  }
  return await repo.save({ id, revision, document }, user.id)
    ? { status: 200, body: { revision: revision + 1 } } : conflict;
}
