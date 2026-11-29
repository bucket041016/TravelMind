import { test, expect } from "@playwright/test";

test("规划失败显示错误态（SSE error 事件路径）", async ({ page }) => {
  await page.goto("/");

  // 切换到分步向导第 2 步（节奏与偏好），填写补充要求触发错误注入。
  await page.locator('[data-wizard-step="1"]').click();
  await page.locator("#freeText").fill("__e2e_force_error__");
  await page.getByRole("button", { name: "生成旅行计划" }).click();

  await expect(page.locator(".bubble", { hasText: "请求失败" })).toBeVisible({
    timeout: 60_000,
  });
  await expect(page.locator("#progressLabel")).toHaveText("规划失败");
});

test("无 EventSource 时回退同步端点并完成规划", async ({ page }) => {
  // 模拟旧浏览器：删除 EventSource 后 sendPlan 必须直接走同步 /api/plan。
  await page.addInitScript(() => {
    delete (window as unknown as { EventSource?: unknown }).EventSource;
  });
  await page.goto("/");
  await page.getByRole("button", { name: "生成旅行计划" }).click();
  await expect(page.locator("#budgetSection")).toBeVisible({ timeout: 60_000 });
});
