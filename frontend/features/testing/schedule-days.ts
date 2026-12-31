import { CHINA_CALENDAR } from "../../../src/integrations/china-calendar.js";

export const day = 86400000;
export const stamp = (date: string) => Date.parse(date) / day;
export const iso = (n: number) => new Date(n * day).toISOString().slice(0, 10);
export const monday = (n: number) => n - (n + 3) % 7;

// 国办发明电〔2026〕10号 https://www.forestry.gov.cn/lyj/1/szxx/20261105/695102.html
// Weekend make-up days are deliberately excluded from personnel scheduling.
const holidays = new Set([
  ...CHINA_CALENDAR.holidays,
  "2027-01-01", "2027-01-02", "2027-01-03",
  "2027-02-05", "2027-02-06", "2027-02-07", "2027-02-08", "2027-02-09",
  "2027-02-10", "2027-02-11", "2027-02-12", "2027-02-13",
  "2027-04-03", "2027-04-04", "2027-04-05",
  "2027-05-01", "2027-05-02", "2027-05-03", "2027-05-04", "2027-05-05",
  "2027-06-09", "2027-09-15",
  "2027-10-01", "2027-10-02", "2027-10-03", "2027-10-04", "2027-10-05", "2027-10-06", "2027-10-07",
].map(stamp));

export type Allocation = { start: string; end: string; points: number; manualEnd?: boolean };
const first = stamp("2026-01-01"), last = stamp("2027-12-31");

export function isScheduleDay(n: number) {
  return n >= first && n <= last && n - monday(n) < 5 && !holidays.has(n);
}

// Prefix counts make every task/week intersection constant-time.
const counts = [0];
for (let n = first; n <= last; n++) counts.push(counts[counts.length - 1]! + Number(isScheduleDay(n)));

export function workdays(a: number, b: number) {
  if (!(a <= b) || b < first || a > last) return 0;
  return counts[Math.min(last, b) - first + 1]! - counts[Math.max(first, a) - first]!;
}

export function nextWorkingDay(n: number) {
  if (n < first) return "";
  while (n <= last && !isScheduleDay(n)) n++;
  return n <= last ? iso(n) : "";
}

export function automaticEnd(start: string, points: number) {
  const from = stamp(start);
  if (!(from >= first && points > 0 && points <= 100)) return "";
  for (let n = from; n <= last; n++) {
    if (workdays(from, n) >= points) return iso(n);
  }
  return "";
}

export function share(t: Allocation, week: number) {
  const a = stamp(t.start), b = stamp(t.end);
  const total = workdays(a, b);
  if (!t.points || !total) return 0;
  const overlap = workdays(Math.max(week, a), Math.min(week + 6, b));
  if (t.manualEnd === false) {
    const remaining = t.points - workdays(a, Math.min(week - 1, b));
    return Math.max(0, Math.min(overlap, remaining));
  }
  return t.points * overlap / total;
}

export function taskWeekLoad(task: {
  start: number; due: number; through: number; tentative?: boolean; support?: boolean; excluded?: boolean;
}, week: number) {
  if (task.excluded) return 0;
  const start = Math.max(week, task.start);
  const end = Math.min(week + 6, task.through);
  const planned = workdays(start, Math.min(end, task.due));
  const overdue = workdays(Math.max(start, task.due + 1), end);
  return planned * (task.tentative || task.support ? 0.5 : 1) + overdue;
}
