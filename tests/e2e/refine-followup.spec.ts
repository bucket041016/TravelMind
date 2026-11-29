import { test, expect } from "@playwright/test";

test("追问触发结构化 refine 并显示版本徽标", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "生成旅行计划" }).click();
  await expect(page.locator("#budgetSection")).toBeVisible({ timeout: 60_000 });

  // 桌面端右侧追问侧栏默认常驻可见；移动视口下点击悬浮追问球展开抽屉。
  const floatingBtn = page.locator("#floatingFollowupBtn");
  if (await floatingBtn.isVisible()) {
    await floatingBtn.click();
  }

  // E2EBrain 固定把追问解析为 adjust_budget 操作（确定性 refine 路径）。
  await page.locator("#followupInput").fill("预算改为 2000 元");
  await page.locator("#followupForm button.send-button").click();

  await expect(page.locator(".bubble", { hasText: "计划已更新到 v" })).toBeVisible({
    timeout: 60_000,
  });
});
