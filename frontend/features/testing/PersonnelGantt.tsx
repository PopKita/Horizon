import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { platformStorageKey } from "../../../src/branding.js";
import { taskSignal, type TaskWorkspaceBoard } from "../../../src/release-testing/task-catalog.js";
import type { ReleaseCandidate, TestPersonnel } from "../../../src/release-testing/types.js";
import { taskWorkflow } from "../../../src/release-testing/workflow-profiles.js";
import { taskProgressLabel } from "./board-model.js";
import { taskTestingPercent } from "./task-testing-progress.js";
import { createClientUuid } from "../../shared/client-id.js";
import { loadBoard } from "./board-store.js";
import { automaticEnd, day, iso, isScheduleDay, monday, nextWorkingDay, share, stamp, taskWeekLoad, workdays, type Allocation } from "./schedule-days.js";
import "./personnel-gantt.css";

type Plan = { manualEnd?: boolean; id: string; owner: string; project: string; title: string; start: string; end: string; points: number; priority: string };
type Bar = Plan & { virtual?: boolean; support?: boolean; estimated?: boolean; tentative?: boolean; issue?: string };
const round = (n: number) => Math.round(n * 100) / 100;
const color = (p: number) => p > 80 ? "#df5656" : p > 60 ? "#cc9229" : "#209d75";
const days = [0, 1, 2, 3, 4, 5, 6];

// Inclusive end: stop before the same day next month, clamping overflow to month-end.
function tentativeEnd(start: string) {
  const date = new Date(start);
  if (!Number.isFinite(date.getTime())) return "";
  const year = date.getUTCFullYear(), month = date.getUTCMonth();
  const boundary = Date.UTC(year, month + 1, date.getUTCDate());
  return iso(Math.min(boundary, Date.UTC(year, month + 2, 1)) / day - 1);
}

const statusLabels = {
  pending: "待提测 / 待开发", ready: "待测试", running: "执行中", release: "报告 / 发布",
  completed: "阶段完成 / 已上线", paused: "暂停", blocked: "阻塞",
};

function taskStatus(task: ReleaseCandidate, board: TaskWorkspaceBoard) {
  const profile = taskWorkflow(task, board.projects);
  const signal = taskSignal(task, profile);
  const stage = taskProgressLabel(board, task, profile);
  const percent = taskTestingPercent(task, profile);
  // A completed test stage is not necessarily a completed release.
  let tone: keyof typeof statusLabels = "running";
  let label = stage;
  if (signal.completed) {
    tone = "completed";
    label = "已上线";
  } else if (signal.blocked || task.progressStatus === "blocked") {
    tone = "blocked";
    label = "阻塞";
  } else if (signal.paused || task.progressStatus === "paused") {
    tone = "paused";
    label = "暂停";
  } else if (task.currentProgress === "release-flow") {
    tone = "release";
  } else if (task.progressStatus === "completed") {
    tone = "completed";
    label = "阶段完成";
  } else if (task.currentProgress === "test-ready") {
    tone = "ready";
  } else if (task.currentProgress === "to-submit" || task.currentProgress === "development-ready") {
    tone = "pending";
  }
  const description = [stage, label !== stage ? label : "", "整体测试进度 " + percent + "%"].filter(Boolean).join(" · ");
  return { tone, label, percent, description, actual: task.actualCompletionDate, active: !signal.completed && !signal.archived };
}

function reschedule(plan: Plan, changes: Partial<Pick<Plan, "start" | "points" | "manualEnd">>) {
  const next = { ...plan, ...changes };
  if (!next.manualEnd) next.end = automaticEnd(next.start, next.points);
  return next;
}

function readPlans(key: string): Plan[] {
  try {
    const data: unknown = JSON.parse(localStorage.getItem(key) ?? "[]");
    if (!Array.isArray(data)) return [];
    return data.filter(t => t && ["id", "owner", "project", "title", "start", "end", "priority"].every(k => typeof t[k] === "string" && t[k])
      && Number.isFinite(t.points) && t.points > 0 && stamp(t.end) >= stamp(t.start) && stamp(t.end) - stamp(t.start) <= 365)
      .map((t: Plan) => t.manualEnd === false ? { ...t, end: automaticEnd(t.start, t.points) || t.end } : t);
  } catch { return []; }
}

function isTester(person: TestPersonnel) {
  const title = person.position?.trim();
  return person.enabled && (title ? /测试|\b(?:QA|SDET|tester|testing|quality assurance|test engineer)\b/i.test(title) : person.role === "tester");
}

function testingTeam(person: TestPersonnel) {
  const path = person.departmentPath?.length ? person.departmentPath : person.department?.split("-") ?? [];
  const root = path.indexOf("测试组");
  return root >= 0 ? path[root + 1] || "测试组直属" : path.at(-1)?.trim() || "未分组";
}

function scheduleTasks(items: ReleaseCandidate[], people: TaskWorkspaceBoard["personnel"]): Bar[] {
  const byName = new Map<string, string>();
  for (const person of people ?? []) {
    const name = person.name.trim();
    byName.set(name, byName.has(name) ? "" : person.id);
  }
  // Pre-directory tasks may only have names. Never assign an ambiguous name to a real account.
  const legacyId = (name: string) => name.trim() ? byName.get(name.trim()) || "legacy:" + name.trim() : "";
  return items.flatMap(task => {
    const created = Date.parse(task.createdAt);
    const createdDay = Number.isFinite(created) ? iso(Math.floor((created + 8 * 3600000) / day)) : "";
    const start = task.plannedSubmitDate || createdDay;
    const tentative = !task.plannedCompletionDate;
    const end = task.plannedCompletionDate || tentativeEnd(start);
    const issue = !end ? "待定完成日" : !start ? "待定开始日" : !(stamp(start) <= stamp(end)) ? "日期异常" : "";
    const owner = task.assignees?.ownerId || legacyId(task.owner);
    const supports = task.assignees?.supportIds ?? task.testSupports.map(legacyId);
    const ids = new Set([owner, ...supports.filter(Boolean)]);
    return [...ids].map(id => ({
      id: task.id, title: task.title, project: task.projectId, start, end, owner: id,
      issue, tentative, estimated: !task.plannedSubmitDate, priority: task.priority, support: id !== owner,
      points: 0,
    }));
  });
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

export function PersonnelGantt({ board, account, openTask, openNewTask }: {
  openNewTask?: (ownerId?: string, projectId?: string) => void;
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
  const [team, setTeam] = useState("");
  const testers = useMemo(() => (board.personnel ?? []).filter(isTester), [board.personnel]);
  const teams = useMemo(() => {
    const groups = new Map<string, TestPersonnel[]>();
    for (const person of testers) {
      const name = testingTeam(person);
      if (!groups.has(name)) groups.set(name, []);
      groups.get(name)!.push(person);
    }
    return groups;
  }, [testers]);
  const selected = teams.has(team) ? team : "";
  const people = teams.get(selected) ?? testers;
  const testerIds = useMemo(() => new Set(people.map(p => p.id)), [people]);
  // Resolve legacy names against the full directory before restricting the schedule.
  const real = useMemo(() => scheduleTasks(items ?? [], board.personnel).filter(t => testerIds.has(t.owner)), [items, board.personnel, testerIds]);
  const statuses = useMemo(() => new Map(items?.map(task => [task.id, taskStatus(task, board)])), [items, board]);
  const query = board.taskQuery;
  const available = plans.filter(t => testerIds.has(t.owner) && board.projects.some(p => p.id === t.project));
  const bars: Bar[] = [...real, ...available.filter(t => query.view === "active" && !query.mine && !query.unassigned && !query.platform && !query.taskType && !query.stage && (!query.projectId || t.project === query.projectId)
    && (!query.business || board.projects.some(p => p.id === t.project && p.business === query.business))
    && (!query.priority || query.priority === t.priority) && (!query.ownerId || query.ownerId === t.owner)
    && t.title.toLowerCase().includes(query.q.toLowerCase())).map(t => ({ ...t, virtual: true }))];
  const names = new Map(people.map(p => [p.id, p.name]));
  // A tester may only support a task owned by another department.
  const primary = [...new Map(real.map(t => [t.id, t])).values()];
  const missing = primary.filter(t => t.issue);
  const completedOn = (t: Bar) => {
    const actual = statuses.get(t.id)?.actual;
    return actual && stamp(actual) <= today ? stamp(actual) : undefined;
  };
  const overdue = primary.filter(t => !t.issue && !t.tentative && stamp(t.end) < today && statuses.get(t.id)?.active && completedOn(t) === undefined)
    .sort((a, b) => a.end.localeCompare(b.end));
  const overdueIds = new Set(overdue.map(t => t.id));
  const displayEnd = (t: Bar) => {
    const due = stamp(t.end);
    if (t.virtual || t.tentative) return due;
    return overdueIds.has(t.id) ? today : Math.max(due, completedOn(t) ?? due);
  };
  function exclusion(t: Bar) {
    if (t.virtual) return "";
    const status = statuses.get(t.id);
    if (t.issue) return t.issue;
    if (status?.tone === "paused" || status?.tone === "blocked") return status.label;
    if (!status?.active && completedOn(t) === undefined) return "已结束，未填实际完成日";
    return "";
  }
  function contribution(t: Bar, w: number) {
    if (t.virtual) return share(t, w);
    return taskWeekLoad({
      start: stamp(t.start), due: stamp(t.end), through: Math.min(displayEnd(t), completedOn(t) ?? Infinity),
      tentative: t.tentative, support: t.support, excluded: Boolean(exclusion(t)),
    }, w);
  }
  function breakdown(t: Bar) {
    const role = t.virtual ? "虚拟" : t.support ? "支持" : "主责";
    const reason = exclusion(t) || (!t.virtual && completedOn(t) !== undefined ? "截至 " + statuses.get(t.id)?.actual :
      t.tentative ? "暂排" : !t.virtual && overdueIds.has(t.id) ? "逾期" : "");
    return round(contribution(t, week)) + " X · " + role + (reason ? " · " + reason : "");
  }
  const visibleInWeek = (t: Bar) => !t.issue && stamp(t.start) <= week + 6 && displayEnd(t) >= week;
  const thisWeek = primary.filter(visibleInWeek).length;
  const rows = new Map<string, Bar[]>();
  for (const p of people) if (!query.ownerId || p.id === query.ownerId) rows.set(p.id, []);
  for (const t of bars) {
    if (!visibleInWeek(t)) continue;
    if (!rows.has(t.owner)) rows.set(t.owner, []);
    rows.get(t.owner)!.push(t);
  }
  const load = (owner: string, w: number, skip?: string) => bars.reduce((sum, t) =>
    sum + (t.owner === owner && (!t.virtual || t.id !== skip) ? contribution(t, w) : 0), 0);
  const percent = (n: number) => Math.round(n / cap * 100);
  const startDate = nextWorkingDay(week === monday(today) ? today : week);
  const simulation = { manualEnd: false, start: startDate, end: automaticEnd(startDate, points), points };
  const allocations = daysForWeeks(simulation).map(w => ({ week: w, amount: share(simulation, w) })).filter(w => w.amount > 0);
  const ranking = !allocations.length ? [] : people.filter(p => rows.has(p.id)).map(p => {
    const weeks = allocations.map(({ week, amount }) => {
      const before = load(p.id, week);
      return { week, amount, before, after: before + amount };
    });
    const peak = weeks.reduce((highest, current) => current.after > highest.after ? current : highest);
    return { ...p, weeks, peak };
  }).sort((a, b) => a.peak.after - b.peak.after);
  const best = ranking[0];
  const projects = board.projects.filter(p => (!query.projectId || p.id === query.projectId) && (!query.business || query.business === p.business));
  function edit(t?: Plan) {
    // Existing plans predate automatic scheduling. Keep their saved dates until explicitly recalculated.
    setDraft(t ? { ...t, manualEnd: t.manualEnd ?? true } : {
      id: "", owner: best?.id ?? "", project: projects[0]?.id ?? "", title: "", ...simulation,
      priority: query.priority || "P1",
    });
    dialog.current?.showModal();
  }
  function save(next: Plan[]) {
    setPlans(next);
    try { localStorage.setItem(key, JSON.stringify(next)); setWarning(""); }
    catch { setWarning("本机存储不可用，修改仅在当前视图有效"); }
    dialog.current?.close();
  }
  const valid = draft && testerIds.has(draft.owner) && draft.start >= "2026-01-01" && draft.end <= "2027-12-31" && stamp(draft.start) <= stamp(draft.end) && stamp(draft.end) - stamp(draft.start) <= 365 && workdays(stamp(draft.start), stamp(draft.end)) > 0;
  const exists = draft && available.some(t => t.id === draft.id);
  return <div className="pgantt">
    <section>
      <div className="pg-tools"><strong>人员排期</strong>
        <button aria-label="上一周" onClick={() => setWeek(week - 7)}>‹</button>
        <b>{iso(week)} — {iso(week + 6).slice(5)}</b>
        <button aria-label="下一周" onClick={() => setWeek(week + 7)}>›</button>
        <button onClick={() => setWeek(monday(today))}>本周</button>
        {openNewTask && <button className="pg-create" onClick={() => openNewTask(query.ownerId || undefined, query.projectId || undefined)}>＋ 新建任务</button>}
      </div>
      {teams.size > 1 && <div className="pg-teams" role="group" aria-label="测试组筛选">
        {["", ...teams.keys()].map(name => <button key={name} aria-pressed={selected === name} onClick={() => setTeam(name)}>
          {name || "全部测试组"} <span>{(teams.get(name) ?? testers).length}</span>
        </button>)}
      </div>}
      {items && <div className="pg-summary">
        <small className="pg-totals">所选周 {thisWeek} 项任务（不含虚拟任务，主责与支持去重）</small>
        {overdue.length > 0 && <details className="pg-overdue">
          <summary>已逾期未完成 · {overdue.length} 项</summary>
          <div>{overdue.map(t => <button key={t.id} onClick={() => openTask(t.id)}>
            逾期 {today - stamp(t.end)} 天 · {t.end} · {t.title}
          </button>)}</div>
        </details>}
        {missing.length > 0 && <details>
          <summary>待确认日期 · {missing.length} 项</summary>
          <div>{missing.map(t => <button key={t.id} onClick={() => openTask(t.id)}>{t.issue} · {t.title}</button>)}</div>
        </details>}
      </div>}
      <div className="pg-legend" aria-label="任务状态">{Object.entries(statusLabels).map(([tone, label]) =>
        <span key={tone} data-tone={tone}><i className="pg-dot" />{label}</span>)}</div>
      {!items ? <p role="status">{items === null ? "正在汇总各页任务…" : "任务汇总不完整，请刷新重试"}</p> :
      <div className="pg-scroll"><div className="pg-grid">
        {today >= week && today < week + 7 && <div className="pg-today-frame" aria-hidden="true">
          <span style={{ gridColumn: today - week + 2 }} />
        </div>}
        <div className="pg-row pg-head"><strong>成员 / 周负载</strong>{days.map(i => <div key={i} data-off={!isScheduleDay(week + i)} data-today={week + i === today}>周{"一二三四五六日"[i]}{!isScheduleDay(week + i) && " 休"}<b>{iso(week + i).slice(8)}</b></div>)}</div>
        {[...teams].map(([name, members]) => {
          const visible = members.filter(p => rows.has(p.id));
          if (!visible.length) return null;
          return <Fragment key={name}>
            {!selected && teams.size > 1 && <div className="pg-team-heading">{name} · {visible.length} 人</div>}
            {visible.map(({ id }) => {
              const tasks = rows.get(id)!;
              const value = load(id, week), pct = percent(value), lanes: number[] = [];
              const assigned = tasks.filter(t => !t.virtual).length;
              const virtual = tasks.filter(t => t.virtual).length;
              const name = names.get(id) ?? (id ? "停用成员" : "未分配");
              return <div className="pg-row" key={id}>
                <div className="pg-name" title={[`所选周负载 ${round(value)} / ${cap} X（${pct}%）`,
                  ...tasks.map(t => breakdown(t) + " · " + t.title)].join("\n")}><strong>{name}
                    {openNewTask && testerIds.has(id) && <button className="pg-owner-create" title={`为${name}新建任务`} aria-label={`为${name}新建任务`}
                      onClick={() => openNewTask(id, query.projectId || undefined)}>＋</button>}
                    <span style={{ color: color(pct) }}>{pct}%</span></strong>
                  <div>{Array.from({ length: 10 }, (_, i) => <i key={i} style={{ background: `linear-gradient(90deg,${color(i * 10 + 10)} ${Math.min(100, Math.max(0, pct * 10 - i * 100))}%,var(--line) 0)` }}/>)}</div>
                  <small>{round(value)} / {cap} X · {assigned} 项任务{virtual ? " · 虚拟 " + virtual : ""}</small>
                </div>
                <div className="pg-line">
                  {days.map(i => <div key={i} className="pg-cell" data-off={!isScheduleDay(week + i)} data-today={week + i === today} style={{ gridColumn: i + 1 }}/>)}
                  {tasks.sort((a, b) => a.start.localeCompare(b.start)).map(t => {
                    const start = stamp(t.start), end = displayEnd(t), due = stamp(t.end);
                    let lane = lanes.findIndex(last => last < start);
                    if (lane < 0) lane = lanes.length;
                    lanes[lane] = end;
                    const status = t.virtual ? undefined : statuses.get(t.id);
                    const span = Math.min(week + 6, end) - Math.max(week, start) + 1;
                    const lateDays = Math.max(0, Math.min(week + 6, end) - Math.max(week - 1, due));
                    const delay = lateDays ? (overdueIds.has(t.id) ? "逾期 " : "延期完成 ") + (end - due) + " 天" : "";
                    const name = (t.virtual ? "虚 · " : "") + t.title;
                    return <button key={t.id} data-tone={status?.tone} data-tentative={t.tentative || undefined} className={t.virtual ? "pg-virtual" : t.support ? "pg-support" : "pg-task"}
                      title={`${delay ? delay + " · " : ""}${status ? status.description + " · " : ""}${t.estimated ? "以创建日估算开始 · " : ""}${t.priority} · ${t.title} · ${t.start} — ${t.end} · ${t.tentative ? "未填写预计完成时间，暂排一个月 · " : ""}本周 ${breakdown(t)}`}
                      style={{ gridColumn: `${Math.max(1,start-week+1)} / ${Math.min(8,end-week+2)}`, gridRow: lane + 1 }}
                      onClick={() => t.virtual ? edit(t) : openTask(t.id)}>
                      {lateDays > 0 && <span aria-hidden="true" className="pg-late-fill" style={{ width: (lateDays / span * 100) + "%" }} />}
                      {delay && <span className="pg-delay">{delay}</span>}
                      {status && (!delay || t.support) && <i className="pg-dot" aria-hidden="true" />}
                      <span className="pg-title">{name}</span>
                      {status && <>
                        <span className="pg-status" data-compact={span < (delay ? 4 : 3) || undefined}>{status.label} · {status.percent}%</span>
                        <span className="pg-progress" aria-hidden="true"><i style={{ width: status.percent + "%" }} /></span>
                      </>}
                    </button>;
                  })}
                </div>
              </div>;
            })}
          </Fragment>;
        })}
        {!rows.size && <p>当前范围没有已启用的测试人员，请检查职位和主责筛选</p>}
      </div></div>}
      <small>人员负载　绿色 ≤ 60%　黄色 ≤ 80%　红色 ＞ 80%　左侧色条为主责 · 空心圆为支持 · 浅色底为暂排 · 绿色斜纹为虚拟任务 · 红色斜纹为逾期区间，每工作日 1 X</small>
      <small>任务条底线为整体测试进度。「暂」表示未填写预计完成时间，暂排一个月，每工作日 0.5 X。「估」以创建日作为开始。暂停、阻塞和日期异常不计负载，已完成任务计至实际完成日，已结束但未填实际完成日不计。悬停成员负载可查看明细。</small>
      <details><summary>本机虚拟任务（{available.length}）</summary>{available.map(t => <button key={t.id} onClick={() => { setWeek(monday(stamp(t.start))); edit(t); }}>{t.start} · {t.title}</button>)}</details>
    </section>
    <aside><strong>工作量试算</strong><p>每人每周标准容量</p>
      <div className="pg-caps">{[10,12,15].map(v => <button key={v} aria-pressed={cap === v} onClick={() => setCap(v)}>{v} X</button>)}</div>
      <p>新增需求 <b>{points} X</b></p><input aria-label="新增工作量" type="range" min="1" max="10" value={points} onChange={e => setPoints(+e.target.value)}/>
      <small>{simulation.end ? `每工作日 1 X · ${simulation.start} 至 ${simulation.end.slice(5)}` : "排期超出已配置的节假日日历"}</small>
      {best && items && <div className="pg-result"><small>按排期内最低周峰值推荐</small><h3>{best.name} · {percent(best.peak.after)}%</h3>
        {best.weeks.map(w => <div className="pg-rank" key={w.week}>
          <span>{iso(w.week).slice(5)} 周起</span><span>+{round(w.amount)} X · {percent(w.after)}%</span>
        </div>)}
        {percent(best.peak.after) > 80 ? "高负载，建议拆分或延期" : "峰值周剩余 " + round(cap - best.peak.after) + " X"}</div>}
      <button className="pg-primary" disabled={!best || !projects.length || !items} onClick={() => edit()}>＋ 创建虚拟任务</button>
      <small role="status">{warning || "仅保存在本机当前账号，不实际派发"}</small>
      <p>派发后峰值周负载</p>
      {items && ranking.map(p => <div className="pg-rank" key={p.id}>{p.name}<span>{percent(p.peak.before)}% → <b style={{ color: color(percent(p.peak.after)) }}>{percent(p.peak.after)}%</b></span></div>)}
    </aside>
    <small>仅统计当前筛选中与本周重合的排期。起始优先取预计提测日，未填提测日则取创建日，主责每天 1 X，支持每天 0.5 X。仅计算周一至周五，排除法定节假日，调休周末不计。当前日历覆盖 2026–2027 年。虚拟任务按工作日均摊，仅在当前任务下按项目、业务、主责、优先级与标题展示，其他筛选请通过本机虚拟任务查看。</small>
    <dialog ref={dialog} onClose={() => setDraft(undefined)}>
      {draft && <form onSubmit={e => {
        e.preventDefault();
        if (!valid || !draft.title.trim()) return;
        const task = { ...draft, title: draft.title.trim(), id: draft.id || createClientUuid() };
        setWeek(monday(stamp(nextWorkingDay(stamp(task.start)))));
        save(exists ? plans.map(t => t.id === task.id ? task : t) : [...plans, task]);
      }}>
        <h3>{exists ? "编辑虚拟任务" : "创建虚拟任务"}</h3>
        <label>任务名称<input required maxLength={80} placeholder="例如：登录异常场景补测" value={draft.title} onChange={e => setDraft({ ...draft,title:e.target.value })}/></label>
        <div className="pg-pair">
          <label>所属项目<select required value={draft.project} onChange={e => setDraft({ ...draft,project:e.target.value })}>{board.projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
          <label>负责人<select required value={draft.owner} onChange={e => setDraft({ ...draft,owner:e.target.value })}>{people.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
          <label>计划提测<input type="date" required value={draft.start} onChange={e => setDraft(reschedule(draft, { start: e.target.value }))}/></label>
          <label>计划完成<input type="date" required min={draft.start} value={draft.end} onChange={e => setDraft({ ...draft, end: e.target.value, manualEnd: true })}/></label>
          <label>工作量（X）<input type="number" required min="0.5" max="100" step="0.5" value={draft.points || ""} onChange={e => setDraft(reschedule(draft, { points: +e.target.value }))}/></label>
          <label>优先级<select value={draft.priority} onChange={e => setDraft({ ...draft,priority:e.target.value })}>{["P0","P1","P2","P3"].map(v => <option key={v}>{v}</option>)}</select></label>
        </div>
        <div className="pg-rank"><small>{draft.manualEnd ? "手动日期 · 按工作日均摊" : "自动排期 · 每个工作日 1 X，跳过周末与节假日"}</small>
          {draft.manualEnd && <button type="button" onClick={() => setDraft(reschedule(draft, { manualEnd: false }))}>恢复自动排期</button>}
        </div>
        <div className="pg-result">{valid ? <>
          同期其他任务 {bars.filter(t => !t.issue && t.id !== draft.id && draft.owner === t.owner && workdays(Math.max(stamp(t.start), stamp(draft.start)), Math.min(displayEnd(t), stamp(draft.end))) > 0).length} 项
          {daysForWeeks(draft).filter(w => share(draft, w) > 0).map(w => {
            const before = load(draft.owner,w,draft.id), after = percent(before + share(draft,w));
            return <div className="pg-rank" key={w}>{iso(w)} 当周 · {round(share(draft, w))} X <b style={{ color: color(after) }}>{percent(before)}% → {after}%</b></div>;
          })}
        </> : "请选择含工作日的有效区间，最长 366 天，日历覆盖 2026–2027 年"}</div>
        <div className="pg-tools">{exists && <button type="button" onClick={() => { if (confirm("删除此虚拟任务并释放工作量？")) save(plans.filter(t => t.id !== draft.id)); }}>删除任务</button>}
          <button type="button" onClick={() => dialog.current?.close()}>取消</button>
          <button className="pg-primary" disabled={!valid || !draft.title.trim()}>{exists ? "保存调整" : "创建并排期"}</button>
        </div>
      </form>}
    </dialog>
  </div>;
}

function daysForWeeks(t: Allocation) {
  if (!t.start || !t.end) return [];
  const start = monday(stamp(t.start));
  return Array.from({ length: 1 + (monday(stamp(t.end)) - start) / 7 }, (_, i) => start + i * 7);
}
