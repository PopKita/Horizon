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
    const task = await app.create();
    const now = new Date().toISOString().slice(0, 10);
    await app.repository.saveCandidate({ ...task, plannedSubmitDate: now, plannedCompletionDate: new Date(Date.now() + 86400000).toISOString().slice(0, 10) });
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
    await page.locator(".pg-task").waitFor();
    await page.getByText("＋ 创建虚拟任务").click();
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
