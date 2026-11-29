import { test, expect } from "@playwright/test";

test("移动视口：主流程完成且无横向溢出", async ({ page }, testInfo) => {
  test.skip(
    testInfo.project.name !== "chromium-mobile",
    "溢出断言仅在移动视口项目执行",
  );

  await page.goto("/");
  const homeOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(homeOverflow).toBeLessThanOrEqual(1);

  await page.getByRole("button", { name: "生成旅行计划" }).click();
  await expect(page.locator("#budgetSection")).toBeVisible({ timeout: 60_000 });

  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);
});
