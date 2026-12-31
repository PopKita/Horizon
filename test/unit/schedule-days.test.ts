import assert from "node:assert/strict";
import { it } from "node:test";
import { automaticEnd, isScheduleDay, nextWorkingDay, share, stamp, taskWeekLoad, workdays } from "../../frontend/features/testing/schedule-days.js";

it("skips weekends, weekend make-up shifts and public holidays across years", () => {
  assert.equal(automaticEnd("2026-12-31", 5), "2027-01-07");
  assert.equal(nextWorkingDay(stamp("2027-01-01")), "2027-01-04");
  assert.equal(isScheduleDay(stamp("2026-10-10")), false);
  assert.equal(isScheduleDay(stamp("2027-02-14")), false);
  assert.equal(automaticEnd("2027-02-04", 2), "2027-02-15");
  assert.equal(workdays(stamp("2027-02-05"), stamp("2027-02-14")), 0);
  assert.equal(automaticEnd("2027-12-31", 2), "");
});

it("allocates only working days and preserves fractional work across week boundaries", () => {
  const t = { start: "2026-12-31", end: "2027-01-07", points: 5 };
  const week = stamp("2026-12-28");
  assert.equal(share(t, week), 1);
  assert.equal(share(t, week + 7), 4);
  assert.equal(share({ ...t, points: 2.5 }, week), 0.5);
  assert.equal(share({ ...t, manualEnd: false, points: 4.5 }, week + 7), 3.5);
  assert.equal(share({ ...t, start: "2027-01-01", end: "2027-01-03" }, week), 0);
});

it("counts tentative, support and late days once and stops at actual completion", () => {
  const week = stamp("2026-12-28");
  const task = { start: week, due: week + 1, through: week + 6 };
  assert.equal(taskWeekLoad(task, week), 4);
  assert.equal(taskWeekLoad({ ...task, support: true }, week), 3);
  assert.equal(taskWeekLoad({ ...task, tentative: true, due: week + 6 }, week), 2);
  assert.equal(taskWeekLoad({ ...task, through: week }, week), 1);
  assert.equal(taskWeekLoad({ ...task, excluded: true }, week), 0);
  assert.equal(taskWeekLoad(task, week + 7), 0);
});
