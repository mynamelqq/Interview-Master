import { test, expect } from "@playwright/test";

test("login and registration remain usable when browser storage is blocked", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.addInitScript(() => {
    for (const name of ["localStorage", "sessionStorage"]) {
      Object.defineProperty(window, name, {
        configurable: true,
        get() { throw new DOMException("Storage disabled", "SecurityError"); },
      });
    }
  });
  await page.goto("/workspace");
  await expect(page.getByRole("heading", { name: "欢迎回来" })).toBeVisible();
  await page.getByLabel("邮箱", { exact: true }).fill("reader@example.test");
  await page.getByLabel("密码", { exact: true }).fill("test-password");
  await page.getByRole("button", { name: /注册/ }).click();
  await expect(page.getByLabel("显示名称")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  expect(errors).toEqual([]);
});

test("offline navigation restores the cached application shell", async ({ page, context }) => {
  await page.goto("/workspace");
  await expect(page.getByRole("heading", { name: "欢迎回来" })).toBeVisible();
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) {
      await new Promise<void>(resolve => navigator.serviceWorker.addEventListener("controllerchange", () => resolve(), { once: true }));
    }
  });
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole("heading", { name: "欢迎回来" })).toBeVisible();
  await context.setOffline(false);
});

test("generation and dispatch require authentication", async ({ request }) => {
  for (const path of ["/api/topics/generate", "/api/topics/dispatch", "/api/topics/delete"]) {
    const response = await request.post(path, { data: {} });
    expect(response.status()).toBe(401);
  }
});
