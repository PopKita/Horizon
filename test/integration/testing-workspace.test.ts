import assert from "node:assert/strict";
import { it } from "node:test";
import { releaseFlowHttp, flowActor } from "../helpers/release-flow-http.js";
import { Client } from "pg";
import { WorkspaceRepository } from "../../src/testing/workspace.js";
import { readFile } from "node:fs/promises";

const path = "/api/v1/testing/workspaces";
const doc = {
  name: "测试项目", prefix: "P001-", version: "1.0", groups: ["全部用例", "基础功能"], platforms: ["Chrome"],
  needs: [], info: [], suites: [], plans: [], logs: [], links: [[]],
  data: [[1, "打开", "P1", "测试", "", "打开", "可见", false, "登录",
    { v: 1, steps: [["打开", "可见"]], mode: "AI", platforms: ["Chrome"] }, null,
    [{ actor: "其他人", actorId: "伪造", snap: { id: "P001-101", title: "打开", version: 1, requirements: [], platforms: ["Chrome"], steps: [] } }], "P001-101"]],
};
it("protects workspace writes, assigns the authenticated actor and rejects stale revisions", async () => {
  const editor = flowActor("member");
  editor.permissions.push("cases:edit");
  const app = await releaseFlowHttp([], { editor });
  try {
    const write = { id: "local:example", revision: 0, document: doc };
    await app.json(path, "PUT", write, "member", 403);
    await app.json(path, "PUT", write, "editor", 403);
    await app.json(path, "PUT", { ...write, document: { ...doc, links: [[999]] } }, "root", 400);
    await app.json(path, "PUT", write);
    await app.json(path, "PUT", write, "root", 409);
    const { rows } = await app.json<{ rows: (typeof write)[] }>(path, "GET", undefined, "member");
    assert.equal(rows[0]!.revision, 1);
    const history = rows[0]!.document.data[0]![11] as { actor: string; actorId: string }[];
    assert.equal(history[0]!.actor, "root");
    assert.equal(history[0]!.actorId, "root");
    const edit = rows[0]!;
    edit.document.suites = [];
    const replies = await Promise.all([app.raw(path, "PUT", edit, "editor"), app.raw(path, "PUT", edit, "editor")]);
    assert.deepEqual(replies.map(r => r.status).sort(), [200, 409]);
    history[0]!.actorId = "changed";
    await app.json(path, "PUT", { ...edit, revision: 2 }, "root", 400);
  } finally { await app.close(); }
});

it("reapplies workspace SQL without losing revisions", { skip: !process.env.TEST_REPORT_DATABASE_URL }, async () => {
  const client = new Client({ connectionString: process.env.TEST_REPORT_DATABASE_URL });
  await client.connect();
  try {
    await client.query("BEGIN");
    await client.query("CREATE TEMP TABLE workspace_marker (id int)");
    await client.query("SET LOCAL search_path TO pg_temp");
    const sql = await readFile("deploy/sql/testing-workspace-v1.sql", "utf8");
    await client.query(sql);
    const repo = new WorkspaceRepository(client);
    const row = { id: "local:test", revision: 0, document: doc };
    assert.equal(await repo.save(row, "root"), true);
    await client.query(sql);
    assert.equal(await repo.save(row, "root"), false);
    assert.equal(await repo.save({ ...row, revision: 1 }, "root"), true);
    assert.equal((await repo.list())[0]!.revision, 2);
  } finally {
    await client.query("ROLLBACK");
    await client.end();
  }
});
