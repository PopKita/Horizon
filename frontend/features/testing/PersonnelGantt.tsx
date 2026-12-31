import { useEffect, useMemo, useRef, useState } from "react";
import { platformStorageKey } from "../../../src/branding.js";
import type { TaskWorkspaceBoard } from "../../../src/release-testing/task-catalog.js";
import type { ReleaseCandidate } from "../../../src/release-testing/types.js";
import { createClientUuid } from "../../shared/client-id.js";
import { loadBoard } from "./board-store.js";
import "./personnel-gantt.css";

type Plan = { id: string; owner: string; project: string; title: string; start: string; end: string; points: number; priority: string };
type Bar = Plan & { virtual?: boolean; support?: boolean };
const day = 86400000;
const stamp = (date: string) => Date.parse(date) / day;
const iso = (n: number) => new Date(n * day).toISOString().slice(0, 10);
const monday = (n: number) => n - (n + 3) % 7;
const round = (n: number) => Math.round(n * 100) / 100;
const color = (p: number) => p > 80 ? "#df5656" : p > 60 ? "#cc9229" : "#209d75";
const days = [0, 1, 2, 3, 4, 5, 6];

function share(t: Plan, week: number) {
  const start = stamp(t.start), end = stamp(t.end);
  return t.points * Math.max(0, Math.min(week + 6, end) - Math.max(week, start) + 1) / (end - start + 1);
}

function readPlans(key: string): Plan[] {
  try {
    const data: unknown = JSON.parse(localStorage.getItem(key) ?? "[]");
    if (!Array.isArray(data)) return [];
    return data.filter(t => t && ["id", "owner", "project", "title", "start", "end", "priority"].every(k => typeof t[k] === "string" && t[k])
      && Number.isFinite(t.points) && t.points > 0 && stamp(t.end) >= stamp(t.start) && stamp(t.end) - stamp(t.start) <= 365);
  } catch { return []; }
}

function scheduled(task: ReleaseCandidate): Bar[] {
  const start = task.plannedSubmitDate?.slice(0, 10), end = task.plannedCompletionDate?.slice(0, 10);
  if (!start || !end || !(stamp(start) <= stamp(end))) return [];
  const owner = task.assignees?.ownerId || "";
  return [...new Set([owner, ...task.assignees?.supportIds ?? []])].map(id => ({
    id: task.id, title: task.title, project: task.projectId, start, end, owner: id,
    priority: task.priority, support: id !== owner, points: (stamp(end) - stamp(start) + 1) * (id === owner ? 1 : 0.5),
  }));
}

function useSchedule(board: TaskWorkspaceBoard) {
  const [result, setResult] = useState<{ board: TaskWorkspaceBoard; items?: ReleaseCandidate[] }>();
  useEffect(() => {
    if (board.taskPage.total <= board.candidates.length) return;
    const controller = new AbortController();
    const collect = async () => {
      const items = [...board.candidates];
      const { pageSize, page, total } = board.taskPage;
      for (let i = 1; i <= Math.ceil(total / pageSize); i++) {
        if (i === page) continue;
        const part = await loadBoard(controller.signal, { ...board.taskQuery, page: i });
        if (part.taskPage.total !== total) throw new Error("任务已变化");
        items.push(...part.candidates);
      }
      if (new Set(items.map(t => t.id)).size !== total) throw new Error("任务已变化");
      if (!controller.signal.aborted) setResult({ board, items });
    };
    void collect().catch(() => { if (!controller.signal.aborted) setResult({ board }); });
    return () => controller.abort();
  }, [board]);
  return board.taskPage.total <= board.candidates.length ? board.candidates : result?.board === board ? result.items : null;
}

export function PersonnelGantt({ board, account, openTask }: {
  board: TaskWorkspaceBoard; account: string; openTask: (id: string) => void;
}) {
  const key = platformStorageKey("virtual-tasks:" + account);
  const [plans, setPlans] = useState(() => readPlans(key));
  const today = Math.floor((Date.now() + 8 * 3600000) / day);
  const [week, setWeek] = useState(monday(today));
  const [cap, setCap] = useState(10), [points, setPoints] = useState(1);
  const [draft, setDraft] = useState<Plan>();
  const [warning, setWarning] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const items = useSchedule(board);
  const real = useMemo(() => items?.flatMap(scheduled) ?? [], [items]);
  const query = board.taskQuery;
  const people = (board.personnel ?? []).filter(p => p.enabled);
  const available = plans.filter(t => board.projects.some(p => p.id === t.project));
  const bars: Bar[] = [...real, ...available.filter(t => (!query.projectId || t.project === query.projectId)
    && (!query.business || board.projects.some(p => p.id === t.project && p.business === query.business))
    && (!query.priority || query.priority === t.priority) && (!query.ownerId || query.ownerId === t.owner)
    && t.title.toLowerCase().includes(query.q.toLowerCase())).map(t => ({ ...t, virtual: true }))];
  const names = new Map(people.map(p => [p.id, p.name]));
  const rows = new Map<string, Bar[]>();
  for (const p of people) if (!query.ownerId || p.id === query.ownerId) rows.set(p.id, []);
  for (const t of bars) {
    if (!share(t, week)) continue;
    if (!rows.has(t.owner)) rows.set(t.owner, []);
    rows.get(t.owner)!.push(t);
  }
  const load = (owner: string, w: number, skip?: string) => bars.reduce((sum, t) =>
    sum + (t.owner === owner && (!t.virtual || t.id !== skip) ? share(t, w) : 0), 0);
  const percent = (n: number) => Math.round(n / cap * 100);
  const ranking = people.filter(p => rows.has(p.id)).map(p => ({ ...p, value: load(p.id, week) })).sort((a, b) => a.value - b.value);
  const best = ranking[0];
  const unscheduled = items?.filter(t => scheduled(t).length === 0) ?? [];
  const projects = board.projects.filter(p => (!query.projectId || p.id === query.projectId) && (!query.business || query.business === p.business));
  function edit(t?: Plan) {
    const start = Math.min(week + 6, Math.max(week, today));
    setDraft(t ?? { id: "", owner: best?.id ?? "", project: projects[0]?.id ?? "", title: "", points,
      start: iso(start), end: iso(Math.min(start + 1, week + 6)), priority: query.priority || "P1" });
    dialog.current?.showModal();
  }
  function save(next: Plan[]) {
    setPlans(next);
    try { localStorage.setItem(key, JSON.stringify(next)); setWarning(""); }
    catch { setWarning("本机存储不可用，修改仅在当前视图有效"); }
    dialog.current?.close();
  }
  const valid = draft && stamp(draft.start) <= stamp(draft.end) && stamp(draft.end) - stamp(draft.start) <= 365;
  const exists = draft && available.some(t => t.id === draft.id);
  return <div className="pgantt">
    <section>
      <div className="pg-tools"><strong>人员排期</strong>
        <button aria-label="上一周" onClick={() => setWeek(week - 7)}>‹</button>
        <b>{iso(week)} — {iso(week + 6).slice(5)}</b>
        <button aria-label="下一周" onClick={() => setWeek(week + 7)}>›</button>
        <button onClick={() => setWeek(monday(today))}>本周</button>
        <button onClick={() => edit()} disabled={!best || !projects.length || !items}>＋ 虚拟任务</button>
      </div>
      {!items ? <p role="status">{items === null ? "正在汇总各页任务…" : "任务汇总不完整，请刷新重试"}</p> :
      <div className="pg-scroll"><div className="pg-grid">
        <div className="pg-row pg-head"><strong>成员 / 周负载</strong>{days.map(i => <div key={i} data-today={week + i === today}>周{"一二三四五六日"[i]}<b>{iso(week + i).slice(8)}</b></div>)}</div>
        {[...rows].map(([id, tasks]) => {
          const value = load(id, week), pct = percent(value), lanes: number[] = [];
          const name = names.get(id) ?? (id ? "停用成员" : "未分配");
          return <div className="pg-row" key={id}>
            <div className="pg-name"><strong>{name} <span style={{ color: color(pct) }}>{pct}%</span></strong>
              <div>{Array.from({ length: 10 }, (_, i) => <i key={i} style={{ background: `linear-gradient(90deg,${color(i * 10 + 10)} ${Math.min(100, Math.max(0, pct * 10 - i * 100))}%,var(--line) 0)` }}/>)}</div>
              <small>{round(value)} / {cap} X · {tasks.length} 项任务</small>
            </div>
            <div className="pg-line">
              {days.map(i => <div key={i} className="pg-cell" data-today={week + i === today} style={{ gridColumn: i + 1 }}/>)}
              {tasks.sort((a, b) => a.start.localeCompare(b.start)).map(t => {
                const start = stamp(t.start), end = stamp(t.end);
                let lane = lanes.findIndex(last => last < start);
                if (lane < 0) lane = lanes.length;
                lanes[lane] = end;
                return <button key={t.id} className={t.virtual ? "pg-virtual" : t.support ? "pg-support" : "pg-task"}
                  title={`${t.priority} · ${t.title} · ${t.start} — ${t.end} · 本周 ${round(share(t, week))} X`}
                  style={{ gridColumn: `${Math.max(1,start-week+1)} / ${Math.min(8,end-week+2)}`, gridRow: lane + 1 }}
                  onClick={() => t.virtual ? edit(t) : openTask(t.id)}>{t.virtual ? "虚 · " : ""}{t.title}</button>;
              })}
            </div>
          </div>;
        })}
        {!rows.size && <p>当前范围没有可排期人员</p>}
      </div></div>}
      <small>绿色 ≤ 60%　黄色 ≤ 80%　红色 ＞ 80%　实线主责 · 虚线支持 · 斜纹虚拟</small>
      <details><summary>待补充日期（{unscheduled.length}）</summary>{unscheduled.map(t => <button key={t.id} onClick={() => openTask(t.id)}>{t.title}</button>)}</details>
      <details><summary>本机虚拟任务（{available.length}）</summary>{available.map(t => <button key={t.id} onClick={() => { setWeek(monday(stamp(t.start))); edit(t); }}>{t.start} · {t.title}</button>)}</details>
    </section>
    <aside><strong>工作量试算</strong><p>每人每周标准容量</p>
      <div className="pg-caps">{[10,12,15].map(v => <button key={v} aria-pressed={cap === v} onClick={() => setCap(v)}>{v} X</button>)}</div>
      <p>新增需求 <b>{points} X</b></p><input aria-label="新增工作量" type="range" min="1" max="10" value={points} onChange={e => setPoints(+e.target.value)}/>
      {best && items && <div className="pg-result"><small>按当前筛选推荐</small><h3>{best.name} · {percent(best.value + points)}%</h3>
        {percent(best.value + points) > 80 ? "高负载，建议拆分或延期" : "派发后剩余 " + round(cap - best.value - points) + " X"}</div>}
      <button className="pg-primary" disabled={!best || !projects.length || !items} onClick={() => edit()}>＋ 创建虚拟任务</button>
      <small role="status">{warning || "仅保存在本机当前账号，不实际派发"}</small>
      <p>派发后负载</p>
      {items && ranking.map(p => <div className="pg-rank" key={p.id}>{p.name}<span>{percent(p.value)}% → <b style={{ color: color(percent(p.value + points)) }}>{percent(p.value + points)}%</b></span></div>)}
    </aside>
    <small>仅统计当前筛选的已排期任务。正式任务按计划提测至完成估算，主责每天 1 X，支持每天 0.5 X。虚拟任务按自然日均摊，仅匹配项目、业务、主责、优先级与标题。</small>
    <dialog ref={dialog} onClose={() => setDraft(undefined)}>
      {draft && <form onSubmit={e => {
        e.preventDefault();
        if (!valid || !draft.title.trim()) return;
        const task = { ...draft, title: draft.title.trim(), id: draft.id || createClientUuid() };
        setWeek(monday(stamp(task.start)));
        save(exists ? plans.map(t => t.id === task.id ? task : t) : [...plans, task]);
      }}>
        <h3>{exists ? "编辑虚拟任务" : "创建虚拟任务"}</h3>
        <label>任务名称<input required maxLength={80} placeholder="例如：登录异常场景补测" value={draft.title} onChange={e => setDraft({ ...draft,title:e.target.value })}/></label>
        <div className="pg-pair">
          <label>所属项目<select required value={draft.project} onChange={e => setDraft({ ...draft,project:e.target.value })}>{board.projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
          <label>负责人<select required value={draft.owner} onChange={e => setDraft({ ...draft,owner:e.target.value })}>{people.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
          <label>计划提测<input type="date" required value={draft.start} onChange={e => setDraft({ ...draft,start:e.target.value })}/></label>
          <label>计划完成<input type="date" required min={draft.start} value={draft.end} onChange={e => setDraft({ ...draft,end:e.target.value })}/></label>
          <label>工作量（X）<input type="number" required min="0.5" max="100" step="0.5" value={draft.points || ""} onChange={e => setDraft({ ...draft,points:+e.target.value })}/></label>
          <label>优先级<select value={draft.priority} onChange={e => setDraft({ ...draft,priority:e.target.value })}>{["P0","P1","P2","P3"].map(v => <option key={v}>{v}</option>)}</select></label>
        </div>
        <div className="pg-result">{valid ? <>
          同期其他任务 {bars.filter(t => t.id !== draft.id && draft.owner === t.owner && t.start <= draft.end && t.end >= draft.start).length} 项
          {daysForWeeks(draft).map(w => {
            const before = load(draft.owner,w,draft.id), after = percent(before + share(draft,w));
            return <div className="pg-rank" key={w}>{iso(w)} 当周 <b style={{ color: color(after) }}>{percent(before)}% → {after}%</b></div>;
          })}
        </> : "请检查起止日期，最长 366 天"}</div>
        <div className="pg-tools">{exists && <button type="button" onClick={() => { if (confirm("删除此虚拟任务并释放工作量？")) save(plans.filter(t => t.id !== draft.id)); }}>删除任务</button>}
          <button type="button" onClick={() => dialog.current?.close()}>取消</button>
          <button className="pg-primary" disabled={!valid || !draft.title.trim()}>{exists ? "保存调整" : "创建并排期"}</button>
        </div>
      </form>}
    </dialog>
  </div>;
}

function daysForWeeks(t: Plan) {
  const start = monday(stamp(t.start));
  return Array.from({ length: 1 + (monday(stamp(t.end)) - start) / 7 }, (_, i) => start + i * 7);
}
