import { monday, stamp, workdays } from "../../frontend/features/testing/schedule-days.js";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { it } from "node:test";
import { chromium } from "playwright-core";
import { releaseFlowHttp } from "../helpers/release-flow-http.js";
import { fulfillAuthenticatedFrontend } from "../helpers/frontend-route.js";

const executablePath = [chromium.executablePath(), "C:/Program Files/Google/Chrome/Application/chrome.exe", "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", "/usr/bin/chromium"].find(existsSync);

it("adds a personnel schedule without publishing virtual tasks or changing card/list views", { skip: !executablePath }, async () => {
  const app = await releaseFlowHttp();
  const browser = await chromium.launch({ executablePath });
  try {
    const [person] = await app.repository.listPersonnel();
    assert.ok(person);
    await app.repository.savePersonnel([
      { ...person, position: "高级测试工程师", departmentPath: ["测试组", "App测试"] },
      { ...person, id: "qa", userId: "qa-user", name: "旧支持人员", position: "QA Engineer", departmentPath: ["测试组", "Web测试"] },
      { ...person, id: "dev", userId: "dev-user", name: "开发同事", position: "开发工程师" },
      { ...person, id: "disabled", userId: "disabled-user", name: "已停用人员", position: "测试经理", enabled: false },
    ]);
    const task = await app.create();
    const date = (days: number) => new Date(Date.now() + 8 * 3600000 + days * 86400000).toISOString().slice(0, 10);
    const now = date(0);
    await app.repository.saveCandidate({ ...task, plannedSubmitDate: now, plannedCompletionDate: new Date(Date.now() + 86400000).toISOString().slice(0, 10) });
    const estimated = await app.create(undefined, "只填完成日期");
    await app.repository.saveCandidate({ ...estimated, plannedCompletionDate: now, assignees: undefined, owner: "负责人", testSupports: ["旧支持人员"] });
    const paused = await app.create(undefined, "尚未设置日期");
    for (const progress of Object.values(paused.targetProgress ?? {})) {
      progress.currentProgress = "test-running";
      progress.progressStatus = "paused";
      progress.progressPercent = 60;
    }
    await app.repository.saveCandidate(paused);
    const past = await app.create(undefined, "上周未完成");
    await app.repository.saveCandidate({ ...past, plannedSubmitDate: date(-8), plannedCompletionDate: date(-7) });
    const future = await app.create(undefined, "下周任务");
    await app.repository.saveCandidate({ ...future, plannedSubmitDate: date(7), plannedCompletionDate: date(8) });
    const other = await app.create(undefined, "开发主责");
    const dev = { ...other, owner: "开发同事", plannedSubmitDate: now, plannedCompletionDate: now,
      assignees: { ownerId: "dev", supportIds: [], relatedIds: [] } };
    await app.repository.saveCandidate(dev);
    const shared = await app.create(undefined, "跨团队协作");
    await app.repository.saveCandidate({ ...dev, id: shared.id, title: shared.title, testSupports: ["旧支持人员"],
      assignees: { ...dev.assignees, supportIds: ["qa"] } });
    const page = await browser.newPage({ viewport: { width: 1440, height: 960 } });
    page.setDefaultTimeout(4000);
    const writes: string[] = [];
    await page.route("**/*", async route => {
      if (route.request().method() !== "GET" && route.request().url().includes("/management/tasks")) writes.push(route.request().method());
      if (!await fulfillAuthenticatedFrontend(route)) await route.continue();
    });
    await page.goto(app.base + "/management#tasks", { waitUntil: "domcontentloaded" });
    await page.locator(".task-card-grid").waitFor();
    const gantt = page.getByRole("button", { name: "人员甘特图" });
    await gantt.click();
    await page.locator(".pg-task").filter({ hasText: task.title }).waitFor();
    assert.match(await page.locator(".pg-totals").innerText(), /所选周 5 项任务/);
    const owner = page.locator(".pg-row").filter({ hasText: "负责人" });
    const estimatedBar = owner.locator(".pg-task").filter({ hasText: estimated.title });
    assert.equal(await estimatedBar.locator(".pg-title").textContent(), estimated.title);
    assert.match(await estimatedBar.getAttribute("title") ?? "", /以创建日估算开始/);
    await page.locator(".pg-row").filter({ hasText: "旧支持人员" }).locator(".pg-support").filter({ hasText: estimated.title }).waitFor();
    await page.locator(".pg-support").filter({ hasText: shared.title }).waitFor();
    assert.equal(await page.locator(".pg-name").count(), 2);
    assert.equal(await page.locator(".pgantt aside > .pg-rank").count(), 2);
    assert.doesNotMatch(await page.locator(".pgantt").innerText(), /开发同事|已停用人员|开发主责/);
    assert.equal(await page.locator(".pg-team-heading").count(), 2);
    await page.getByRole("button", { name: "Web测试 1" }).click();
    assert.equal(await page.locator(".pg-name").count(), 1);
    await page.locator(".pg-support").filter({ hasText: shared.title }).waitFor();
    assert.equal(await page.locator(".pg-task").count(), 0);
    await page.getByRole("button", { name: "全部测试组 2" }).click();
    const tentative = owner.locator("[data-tentative=true]").filter({ hasText: paused.title });
    await tentative.waitFor();
    assert.equal(await tentative.locator(".pg-title").textContent(), paused.title);
    assert.equal(await tentative.evaluate(el => getComputedStyle(el).borderTopStyle), "none");
    assert.equal(await tentative.getAttribute("data-tone"), "paused");
    assert.match(await tentative.innerText(), /暂停/);
    const pending = owner.locator(".pg-task").filter({ hasText: task.title });
    assert.equal(await pending.getAttribute("data-tone"), "pending");
    assert.notEqual(await tentative.locator(".pg-dot").evaluate(el => getComputedStyle(el).backgroundColor),
      await pending.locator(".pg-dot").evaluate(el => getComputedStyle(el).backgroundColor));
    assert.match(await tentative.getAttribute("title") ?? "", /暂排一个月 · 本周 0 X · 主责 · 暂停/);
    for (const bar of [tentative, pending]) {
      assert.equal(await bar.evaluate(el => {
        const before = getComputedStyle(el).backgroundColor;
        el.style.setProperty("--pg-tone", "#ff00ff");
        const changed = getComputedStyle(el).backgroundColor !== before;
        el.style.removeProperty("--pg-tone");
        return changed;
      }), true);
    }
    assert.doesNotMatch(await owner.innerText(), /下周任务/);
    const late = owner.locator(".pg-task").filter({ hasText: "上周未完成" });
    assert.equal(await late.locator(".pg-delay").innerText(), "逾期 7 天");
    assert.equal(await late.locator(".pg-late-fill").evaluate(el => el.style.width), "100%");
    const lateLoad = workdays(monday(stamp(now)), stamp(now));
    assert.ok((await late.getAttribute("title"))?.includes(`本周 ${lateLoad} X`));
    assert.ok((await owner.locator(".pg-name").getAttribute("title"))?.includes(`${lateLoad} X · 主责 · 逾期 · 上周未完成`));
    await page.locator(".pg-overdue summary").click();
    assert.match(await page.locator(".pg-overdue").innerText(), /逾期 7 天 .*上周未完成/);
    await page.locator(".pg-overdue summary").click();
    await page.getByRole("button", { name: "上一周" }).click();
    await late.waitFor();
    const weekday = (new Date(now).getUTCDay() + 6) % 7;
    if (weekday === 6) assert.equal(await late.locator(".pg-late-fill").count(), 0);
    else assert.ok(parseFloat(await late.locator(".pg-late-fill").evaluate(el => el.style.width)) < 100);
    await page.getByRole("button", { name: "本周", exact: true }).click();
    await page.getByRole("button", { name: "下一周" }).click();
    await owner.locator(".pg-task").filter({ hasText: "下周任务" }).waitFor();
    await tentative.waitFor();
    assert.equal(await late.count(), 0);
    for (let i = 0; i < 5; i++) await page.getByRole("button", { name: "下一周" }).click();
    assert.equal(await tentative.count(), 0);
    await page.getByRole("button", { name: "本周", exact: true }).click();
    await page.getByLabel("新增工作量").fill("5");
    await page.getByText("＋ 创建虚拟任务").click();
    const start = page.locator(".pgantt dialog").getByLabel("计划提测");
    const end = page.locator(".pgantt dialog").getByLabel("计划完成");
    const points = page.locator(".pgantt dialog").getByLabel("工作量（X）");
    await start.fill("2026-12-31");
    assert.equal(await end.inputValue(), "2027-01-07");
    await points.fill("6");
    assert.equal(await end.inputValue(), "2027-01-08");
    await end.fill("2027-01-11");
    await points.fill("5");
    assert.equal(await end.inputValue(), "2027-01-11");
    await page.getByText("恢复自动排期").click();
    assert.equal(await end.inputValue(), "2027-01-07");
    assert.deepEqual((await page.locator(".pgantt dialog select").nth(1).locator("option").allTextContents()).sort(), ["负责人", "旧支持人员"].sort());
    await page.getByLabel("任务名称", { exact: true }).fill("本机模拟");
    await page.getByText("创建并排期", { exact: true }).click();
    const bar = page.locator(".pg-virtual");
    await bar.waitFor();
    assert.match(await bar.getAttribute("title") ?? "", /本周 1 X/);
    await page.getByRole("button", { name: "下一周" }).click();
    assert.match(await bar.getAttribute("title") ?? "", /本周 4 X/);
    await page.reload({ waitUntil: "domcontentloaded" });
    await gantt.click();
    await page.locator(".pgantt summary").filter({ hasText: "本机虚拟任务" }).click();
    await page.locator(".pgantt details button").filter({ hasText: "本机模拟" }).click();
    await page.getByLabel("任务名称", { exact: true }).fill("改名模拟");
    await page.getByText("保存调整").click();
    await bar.filter({ hasText: "改名模拟" }).click();
    page.once("dialog", dialog => dialog.accept());
    await page.locator(".pgantt dialog").getByText("删除任务").click();
    await bar.waitFor({ state: "detached" });
    await page.getByRole("button", { name: "列表视图" }).click();
    await page.locator(".task-list").waitFor();
    assert.deepEqual(writes, []);
    await gantt.click();
    await page.getByRole("button", { name: "本周", exact: true }).click();
    await page.locator(".pg-create").click();
    await page.locator("#candidate-form").waitFor();
    await page.locator("#close-modal").click();
    await page.getByRole("button", { name: "为负责人新建任务" }).click();
    assert.equal(await page.locator("#candidate-owner").inputValue(), person.id);
    await page.locator("#candidate-title").fill("排期正式创建");
    await page.locator("#project-id-select .custom-select-trigger").click();
    await page.locator(`#project-id-options [data-value="${app.project.id}"]`).click();
    const response = page.waitForResponse(r => r.request().method() === "POST" && r.url().endsWith("/management/tasks"));
    await page.locator('#candidate-form button[type="submit"]').click();
    const created = await response;
    assert.equal(created.status(), 201);
    await owner.locator(".pg-task").filter({ hasText: "排期正式创建" }).waitFor();
    assert.deepEqual(writes, ["POST"]);
  } finally {
    await browser.close();
    await app.close();
  }
});
