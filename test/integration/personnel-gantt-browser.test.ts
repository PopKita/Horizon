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
      { ...person, position: "高级测试工程师" },
      { ...person, id: "qa", userId: "qa-user", name: "旧支持人员", position: "QA Engineer" },
      { ...person, id: "dev", userId: "dev-user", name: "开发同事", position: "开发工程师" },
      { ...person, id: "disabled", userId: "disabled-user", name: "已停用人员", position: "测试经理", enabled: false },
    ]);
    const task = await app.create();
    const date = (days: number) => new Date(Date.now() + 8 * 3600000 + days * 86400000).toISOString().slice(0, 10);
    const now = date(0);
    await app.repository.saveCandidate({ ...task, plannedSubmitDate: now, plannedCompletionDate: new Date(Date.now() + 86400000).toISOString().slice(0, 10) });
    const estimated = await app.create(undefined, "只填完成日期");
    await app.repository.saveCandidate({ ...estimated, plannedCompletionDate: now, assignees: undefined, owner: "负责人", testSupports: ["旧支持人员"] });
    await app.create(undefined, "尚未设置日期");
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
    assert.match(await page.locator(".pg-totals").innerText(), /筛选结果 5 项 · 本周 4 · 其他周 1 · 待确认日期 0/);
    const owner = page.locator(".pg-row").filter({ hasText: "负责人" });
    await owner.locator(".pg-task").filter({ hasText: "估 · 只填完成日期" }).waitFor();
    await page.locator(".pg-row").filter({ hasText: "旧支持人员" }).locator(".pg-support").filter({ hasText: estimated.title }).waitFor();
    await page.locator(".pg-support").filter({ hasText: shared.title }).waitFor();
    assert.equal(await page.locator(".pg-name").count(), 2);
    assert.equal(await page.locator(".pg-rank").count(), 2);
    assert.doesNotMatch(await page.locator(".pgantt").innerText(), /开发同事|已停用人员|开发主责/);
    const tentative = owner.locator("[data-tentative=true]").filter({ hasText: "暂 · 尚未设置日期" });
    await tentative.waitFor();
    assert.match(await tentative.getAttribute("title") ?? "", /暂排一个月，不计负载/);
    assert.equal(await tentative.evaluate(el => getComputedStyle(el).backgroundColor), "rgb(233, 236, 240)");
    await owner.locator(".pg-other").getByText("下周任务").click();
    await owner.locator(".pg-task").filter({ hasText: "下周任务" }).waitFor();
    await tentative.waitFor();
    for (let i = 0; i < 5; i++) await page.getByRole("button", { name: "下一周" }).click();
    assert.equal(await tentative.count(), 0);
    await page.getByRole("button", { name: "本周", exact: true }).click();
    await page.getByText("＋ 创建虚拟任务").click();
    assert.deepEqual((await page.locator(".pgantt dialog select").nth(1).locator("option").allTextContents()).sort(), ["负责人", "旧支持人员"].sort());
    await page.getByLabel("任务名称", { exact: true }).fill("本机模拟");
    await page.getByText("创建并排期", { exact: true }).click();
    const bar = page.locator(".pg-virtual");
    await bar.waitFor();
    await page.reload({ waitUntil: "domcontentloaded" });
    await gantt.click();
    await bar.click();
    await page.getByLabel("任务名称", { exact: true }).fill("改名模拟");
    await page.getByText("保存调整").click();
    await bar.filter({ hasText: "改名模拟" }).click();
    page.once("dialog", dialog => dialog.accept());
    await page.locator(".pgantt dialog").getByText("删除任务").click();
    await bar.waitFor({ state: "detached" });
    await page.getByRole("button", { name: "列表视图" }).click();
    await page.locator(".task-list").waitFor();
    assert.deepEqual(writes, []);
  } finally {
    await browser.close();
    await app.close();
  }
});
