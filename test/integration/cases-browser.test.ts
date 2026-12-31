import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { build } from "vite";
import { it } from "node:test";
import { chromium, type Page } from "playwright-core";
import { fulfillAuthenticatedFrontend } from "../helpers/frontend-route.js";
import { releaseFlowHttp } from "../helpers/release-flow-http.js";

const executablePath = [chromium.executablePath(), "C:/Program Files/Google/Chrome/Application/chrome.exe", "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", "/usr/bin/chromium"].find(existsSync);

// Build fixtures in memory so they never replace the production assets.
async function buildExamples() {
  const result = await build({ mode: "cases-test", logLevel: "error", build: { write: false } });
  const files = new Map<string, string | Uint8Array>();
  for (const output of Array.isArray(result) ? result : [result]) {
    if (!("output" in output)) throw new Error("Expected a single build");
    for (const file of output.output) files.set("/management/" + file.fileName, file.type === "chunk" ? file.code : file.source);
  }
  return files;
}
let examples: ReturnType<typeof buildExamples> | undefined;

async function withCases(run: (page: Page, app: Awaited<ReturnType<typeof releaseFlowHttp>>) => Promise<void>, insecure = false, production = false) {
  const files = production ? undefined : await (examples ??= buildExamples());
  const app = await releaseFlowHttp();
  const browser = await chromium.launch({ executablePath, headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    page.setDefaultTimeout(6000);
    const errors: string[] = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.route("**/*", async route => {
      const path = new URL(route.request().url()).pathname;
      const body = files?.get(path === "/management" ? "/management/index.html" : path);
      if (body !== undefined) {
        await route.fulfill({ body: typeof body === "string" ? body : Buffer.from(body), contentType: path === "/management" ? "text/html; charset=utf-8" : path.endsWith(".css") ? "text/css" : "text/javascript" });
        return;
      }
      if (await fulfillAuthenticatedFrontend(route)) return;
      if (!insecure) return route.continue();
      const { pathname } = new URL(route.request().url());
      if (pathname === "/api/v1/management/board") return route.fulfill({ json: await app.json(pathname) });
      await route.fulfill({ status: 204 });
    });
    await page.goto((insecure ? "http://platform.test" : app.base) + "/management#cases", { waitUntil: "domcontentloaded" });
    if (insecure) assert.equal(await page.evaluate(() => isSecureContext), false);
    await page.locator("#trail").waitFor();
    await run(page, app);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    await app.close();
  }
}

interface Plan {
  planId: string;
  configuration: { target: string; chain: boolean };
  tasks: { taskId: string; version: number; mode: string; steps: unknown[] }[];
  excluded: { reason: string }[];
}

async function exportPlan(page: Page): Promise<Plan> {
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "导出 AI 任务" }).click()]);
  return JSON.parse(await readFile(await download.path(), "utf8"));
}

it("preserves manual execution and opens the retry plan on plain HTTP", { skip: !executablePath }, async () => {
  await withCases(async page => {
    await page.locator("#trigger").click();
    await page.locator("#parents").getByText("Studio", { exact: true }).click();
    await page.locator("#bulk").click();
    const csv = "用例标题,所属模块,操作步骤,预期结果,执行方式\n手动清理,示例,删除示例,已移除,人工\n复核清理,示例,删除数据,已移除,AI";
    await page.locator("#sourceFile").setInputFiles({ name: "cases.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
    await page.locator("#publish").selectOption("ready");
    await page.locator("#commit").click();
    for (const title of ["手动清理", "复核清理"]) await page.locator("#rows tr").filter({ hasText: title }).locator("input").click();
    await page.locator("#add").click();
    await page.locator("#panel [name=title]").fill("清理测试");
    await page.locator("#panel .blue").click();
    await page.locator("#board tr").filter({ hasText: "清理测试" }).getByText("创建计划").click();
    await page.locator("#panel .blue").click();
    await page.getByText("串行演练", { exact: false }).click();
    await page.getByText("创建复跑计划").click();
    await page.locator("#board .agentHead").filter({ hasText: "复跑" }).waitFor();
    await page.getByText("复核运行范围").click();
    assert.equal(await page.locator("#panel input[name=approve]").count(), 1);
    await page.locator("#panel input[name=approve]").check();
    await page.getByText("确认所选").click();
    const plan = await exportPlan(page);
    assert.deepEqual(plan.tasks.map(task => task.mode), ["AI"]);
    assert.deepEqual(plan.excluded.map(item => item.reason), ["仅人工执行"]);
  }, true);
});

it("commits configuration atomically and validates chained reports before writing mobile records", { skip: !executablePath }, async () => {
  await withCases(async page => {
    await page.locator("#tabs").getByText("AI 执行").click();
    await page.getByText("查看计划", { exact: true }).click();
    const before = await exportPlan(page);
    await page.locator(".quick").getByText("环境与设备", { exact: false }).click();
    await page.locator("input[name=target]").fill("changed.invalid");
    await page.locator("input[name=account]").fill("   ");
    await page.getByText("保存配置").click();
    await page.locator("#panel .warn").filter({ hasText: "空格" }).waitFor();
    await page.keyboard.press("Escape");
    assert.deepEqual(await exportPlan(page), before);
    await page.locator(".quick").getByText("依赖与清理", { exact: false }).click();
    await page.locator("input[name=chain]").check();
    await page.getByText("保存配置").click();
    const plan = await exportPlan(page);
    assert.notEqual(plan.planId, before.planId);
    assert.equal(plan.configuration.chain, true);
    await page.getByText("导入执行结果").click();
    const upload = async (blocked: boolean) => {
      const results = plan.tasks.map((task, i) => ({
        taskId: task.taskId, caseVersion: task.version, result: i === 0 ? "失败" : blocked ? "阻塞" : "通过",
        observations: task.steps.map(() => "已检查"), note: i === 0 ? "未完成" : "前置失败",
      })).reverse();
      await page.locator("#reportFile").setInputFiles({
        name: blocked ? "valid.json" : "conflict.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify({ planId: plan.planId, results })),
      });
    };
    await upload(false);
    await page.locator("#panel .warn").filter({ hasText: "前置用例未通过" }).waitFor();
    assert.ok(await page.locator("#applyReport").isDisabled());
    await upload(true);
    await page.locator("#applyReport").click();
    await page.locator("#tabs").getByText("执行记录").click();
    await page.setViewportSize({ width: 390, height: 844 });
    assert.equal(await page.locator("#board tbody tr").count(), plan.tasks.length);
    const labels = await page.locator("#board tbody tr:first-child td").evaluateAll(cells => cells.map(cell => cell.getAttribute("data-label")));
    assert.deepEqual(labels, ["归属", "时间", "计划", "用例", "平台", "来源", "结果", "证据"]);
  });
});

it("updates the project picker by ID without losing the active editor", { skip: !executablePath }, async () => {
  await withCases(async (page, app) => {
    await page.locator(".platform-sync-status[data-state=live]").waitFor();
    assert.equal(await page.locator("#trail").textContent(), "Neewer Home");
    assert.equal(await page.locator("#parents button").count(), 1);
    assert.equal(await page.locator("#rows input").count(), 0);
    await page.locator("#trigger").click();
    await page.locator("#parents").getByText("Neewer Home", { exact: true }).click();
    await page.locator("#action").click();
    const title = page.locator("#panel input[name=title]");
    await title.fill("保留草稿");
    await app.json("/api/v1/management/projects/" + app.project.id, "PATCH", { name: "Home 2" });
    await page.locator("#trail").filter({ hasText: "Home 2" }).waitFor();
    assert.equal(await title.inputValue(), "保留草稿");
    await page.keyboard.press("Escape");
    const project = await app.json<{ id: string }>("/api/v1/management/projects", "POST", { name: "临时项目", owner: "QA", business: "app" }, "root", 201);
    await page.locator("#trigger").click();
    const added = page.locator("#parents").getByText("临时项目", { exact: true });
    await added.waitFor();
    await app.json("/api/v1/management/projects/" + project.id, "DELETE");
    await added.waitFor({ state: "detached" });
    assert.equal(await page.locator("#trail").textContent(), "Home 2");
    await page.getByText("继续编辑").click();
    await page.locator("#caseModule").fill("登录");
    await page.locator("#pairs textarea").first().fill("打开页面");
    await page.locator("#pairs textarea").last().fill("显示表单");
    const save = page.waitForResponse(r => r.request().method() === "PUT" && r.url().endsWith("/testing/workspaces"));
    await page.locator(".caseBar .blue").click();
    const response = await save;
    assert.equal(response.status(), 200, await response.text());
    await page.reload();
    await page.locator("#rows .case-name").filter({ hasText: "保留草稿" }).waitFor();
    await page.locator(".versionLink").click();
    await page.locator(".historyList").filter({ hasText: "root" }).waitFor();
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "用例工具与设置" }).click();
    const [download] = await Promise.all([page.waitForEvent("download"), page.getByText("导出 Excel", { exact: true }).click()]);
    await page.keyboard.press("Escape");
    await page.locator("#bulk").click();
    await page.locator("#sourceFile").setInputFiles({ name: "cases.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buffer: await readFile(await download.path()) });
    await page.locator("#preview").filter({ hasText: "已有用例" }).waitFor();
    await page.locator("#duplicate").selectOption("update");
    page.once("dialog", dialog => dialog.accept());
    const updated = page.waitForResponse(r => r.request().method() === "PUT" && r.url().endsWith("/testing/workspaces"));
    await page.locator("#commit").click();
    assert.equal((await updated).status(), 200);
    await page.reload();
    await page.locator(".versionLink").filter({ hasText: "v2" }).waitFor();
  }, false, true);
});

it("keeps case filters and unsaved steps across drawer dismissal, and makes mixed selections explicit", { skip: !executablePath }, async () => {
  await withCases(async page => {
    await page.locator("#openFilters").click();
    await page.locator("#priority").selectOption("P0");
    await page.locator("#openFilters").click();
    assert.match(await page.locator(".activeFilters").innerText(), /P0/);
    const row = page.locator("#rows tr").filter({ hasText: "Q7-103" });
    await row.locator(".case-name").click();
    await page.locator("#plusStep").click();
    await page.getByLabel("步骤 2 操作", { exact: true }).fill("打开详情");
    await page.getByLabel("步骤 2 预期结果", { exact: true }).fill("显示单号");
    const pairs = page.locator("#pairs .pair");
    await pairs.last().getByText("上移").click();
    await pairs.first().getByText("复制").click();
    await pairs.first().getByText("删除").click();
    await page.getByText("撤销删除").click();
    assert.equal(await pairs.count(), 3);
    await pairs.first().getByText("删除").click();
    await page.keyboard.press("Escape");
    await page.getByText("继续编辑").click();
    assert.equal(await page.getByLabel("步骤 1 操作", { exact: true }).inputValue(), "打开详情");
    await page.locator(".caseBar .blue").click();
    assert.equal(await page.locator("#priority").inputValue(), "P0");
    assert.match(await row.innerText(), /v3/);
    await page.locator(".activeFilters button").click();
    await page.locator("#selectPage").check();
    assert.equal(await page.locator("#add").isDisabled(), true);
    await page.getByText("仅保留可用项").click();
    assert.equal(await page.locator("#add").isEnabled(), true);
    assert.equal(await page.locator("#rows input:checked").count(), 7);
    await page.locator("#clearSelection").click();
    await page.locator("#q").fill("采购单提交审批");
    await row.locator(".case-name").click();
    await page.locator("#panel input[name=title]").fill("订单审批变更");
    await page.locator(".caseBar .blue").click();
    await page.getByText("定位用例", { exact: true }).click();
    assert.match(await row.innerText(), /订单审批变更/);
  });
});

it("keeps plan evidence when the source suite is removed and the page reloads", { skip: !executablePath }, async () => {
  await withCases(async page => {
    async function save(click: () => Promise<void>) {
      const response = page.waitForResponse(r => r.request().method() === "PUT" && r.url().endsWith("/testing/workspaces"));
      await click();
      const result = await response;
      assert.equal(result.status(), 200, await result.text());
    }
    await page.locator("#bulk").click();
    const csv = "用例标题,所属模块,操作步骤,预期结果,执行方式\n登录检查,账号,打开登录页,显示表单,AI";
    await page.locator("#sourceFile").setInputFiles({ name: "sample.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
    await page.locator("#publish").selectOption("ready");
    await save(() => page.locator("#commit").click());
    await page.locator("#rows input").check();
    await page.getByText("批量维护", { exact: true }).click();
    await page.locator("#panel [name=module]").fill("认证");
    await save(() => page.locator("#panel .blue").click());
    await page.locator("#rows tr").filter({ hasText: "认证" }).locator("input").check();
    await page.locator("#add").click();
    await page.locator("#panel [name=title]").fill("登录套件");
    await save(() => page.locator("#panel .blue").click());
    await page.locator("#board").getByText("创建计划").click();
    await save(() => page.locator("#panel .blue").click());
    await save(() => page.getByText("串行演练", { exact: false }).click());
    await page.locator("#tabs").getByText("执行套件").click();
    page.once("dialog", dialog => dialog.accept());
    await save(() => page.locator("#board").getByText("删除", { exact: true }).click());
    await page.reload();
    await page.locator("#tabs").getByText("执行记录").click();
    await page.locator("#board").getByText("查看详情").first().click();
    await page.locator("#panel").filter({ hasText: "显示表单" }).waitFor();
  }, false, true);
});
