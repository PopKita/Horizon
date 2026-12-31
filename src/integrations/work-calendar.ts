import { CHINA_CALENDAR } from "./china-calendar.js";
export { CHINA_CALENDAR } from "./china-calendar.js";
import { readFile } from "node:fs/promises";

export interface WorkCalendar {
  years: number[];
  holidays: string[];
  workdays: string[];
}

export function shanghaiDateTime(date: Date): string {
  return new Date(date.getTime() + 8 * 60 * 60 * 1000).toISOString().slice(0, 19);
}

export function isWorkday(date: string, calendar = CHINA_CALENDAR): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || new Date(date).toISOString().slice(0, 10) !== date) {
    throw new Error("Invalid calendar date");
  }
  if (!calendar.years.includes(Number(date.slice(0, 4)))) {
    throw new Error(`Workday calendar does not cover ${date.slice(0, 4)}; update QA_REPORT_CALENDAR_FILE`);
  }
  if (calendar.holidays.includes(date)) return false;
  if (calendar.workdays.includes(date)) return true;
  const day = new Date(date).getUTCDay();
  return day !== 0 && day !== 6;
}

export async function loadCalendar(path?: string): Promise<WorkCalendar> {
  if (!path) return CHINA_CALENDAR;
  const value: unknown = JSON.parse(await readFile(path, "utf8"));
  const calendar = value as WorkCalendar | null;
  if (!calendar || !Array.isArray(calendar.years) || !calendar.years.length
    || !calendar.years.every((year) => Number.isInteger(year) && year >= 2026 && year <= 2100)
    || !Array.isArray(calendar.holidays) || !Array.isArray(calendar.workdays)) {
    throw new Error("Invalid workday calendar: expected years, holidays and workdays arrays");
  }
  for (const date of [...calendar.holidays, ...calendar.workdays]) {
    if (typeof date !== "string") throw new Error("Invalid calendar date");
    isWorkday(date, calendar);
    if (calendar.holidays.includes(date) && calendar.workdays.includes(date)) {
      throw new Error(`Conflicting calendar date: ${date}`);
    }
  }
  return calendar;
}
