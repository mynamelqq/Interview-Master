import { expect, test } from "@playwright/test";
import { loadEnvConfig } from "@next/env";
loadEnvConfig(process.cwd());

test("operators can inspect all five sections without confusing targets and observations", async ({
  page,
}) => {
  const origin = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL!).origin;
  await page.route(origin + "/**", async (route) => {
    const r = route.request();
    if (!r.url().includes("operations_snapshot")) return route.fulfill({ json: {} });
    await route.fulfill({
      json: r.postDataJSON().batch
        ? ["CODE-DEMO"]
        : {
            total: 9,
            newToday: 1,
            daily: 2,
            weekly: 3,
            monthly: 5,
            quiz: 4,
            graded: 1,
            matches: 1,
            expiring: 1,
            members: 1,
            stats: { yes: 2, maybe: 3, no: 0, used: 1, gifted: 0, unused: 0 },
            growth: [["2026-12-19", 1]],
            people: [
              { id: "test", name: "示例", email: "learner@example.test", read: 1, reviews: 0, graded: 0 },
            ],
            calls: [
              {
                day: "2026-12-19",
                model: "demo",
                total: 4,
                failed: 1,
                inputs: null,
                outputs: null,
                cost: null,
                priced: 0,
              },
            ],
          },
    });
  });
  await page.goto("/operations");
  await expect(page.getByText("样本不足").first()).toBeVisible();
  await page.getByRole("button", { name: "用户管理" }).click();
  await expect(page.getByText(/learner@example/)).toBeVisible();
  await page.getByRole("button", { name: "会员运营" }).click();
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "批量生成激活码" }).click();
  await expect(page.getByRole("textbox", { name: "激活码" })).toHaveValue("CODE-DEMO");
  await page.getByRole("button", { name: "内容运营" }).click();
  await expect(page.getByText("进入训练题审核")).toBeVisible();
  await page.getByRole("button", { name: "AI 成本" }).click();
  await expect(page.getByText("25.0%")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
