import { expect, test, type Page } from "@playwright/test";
import { loadEnvConfig } from "@next/env";
loadEnvConfig(process.cwd());

async function fixture(page: Page, auto = false, back = "/practice?tab=pilot") {
  const calls: { path: string; body: Record<string, string | boolean> }[] = [];
  const user = { id: "00000000-0000-4000-8000-000000000001", email: "otp@example.test", user_metadata: {} };
  await page.route(new URL(process.env.NEXT_PUBLIC_SUPABASE_URL!).origin + "/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.split("/").pop()!;
    const body = request.postDataJSON() ?? {};
    calls.push({ path, body });
    if (path === "settings") return route.fulfill({ json: { mailer_autoconfirm: auto } });
    if (path === "verify" && body.token === "123456") {
      return route.fulfill({
        json: {
          user,
          access_token: "mock-token",
          refresh_token: "mock-refresh",
          expires_in: 3600,
          token_type: "bearer",
        },
      });
    }
    if (path === "verify")
      return route.fulfill({ status: 403, json: { error_code: "otp_expired", message: "Invalid" } });
    return route.fulfill({ json: path === "signup" || path === "user" ? user : {} });
  });
  await page.goto("/workspace?back=" + encodeURIComponent(back));
  await page.getByLabel("邮箱", { exact: true }).fill(user.email);
  return calls;
}

test("registration waits for verification and blocks duplicate sends", async ({ page }) => {
  const calls = await fixture(page);
  await page.getByRole("button", { name: /注册/ }).click();
  await page.getByLabel("显示名称").fill("测试同学");
  await page.locator("#password").fill("Test-123456");
  await page.getByRole("checkbox").check();
  await page.locator("#confirm-password").fill("Test-123456");
  await page.getByRole("button", { name: "发送验证码" }).click();
  await expect(page.getByRole("button", { name: /秒后重发/ })).toBeDisabled();
  await page.getByLabel("邮箱验证码").fill("000000");
  await page.getByRole("button", { name: "验证并完成注册" }).click();
  await expect(page.locator("form").getByRole("alert")).toContainText("过期");
  expect(calls.filter((x) => x.path === "signup")).toHaveLength(1);
  expect(calls.find((x) => x.path === "verify")?.body.type).toBe("signup");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("auto-confirm configuration stops registration before creating an account", async ({ page }) => {
  const calls = await fixture(page, true);
  await page.getByRole("button", { name: /注册/ }).click();
  await page.getByLabel("显示名称").fill("测试用户");
  await page.locator("#password").fill("Test-123456");
  await page.getByRole("checkbox").check();
  await page.locator("#confirm-password").fill("Test-123456");
  await page.getByRole("button", { name: "发送验证码" }).click();
  await expect(page.locator("form").getByRole("alert")).toContainText("注册验证暂未开放");
  expect(calls.some((x) => x.path === "signup")).toBe(false);
});

test("OTP login never requests user creation", async ({ page }) => {
  const calls = await fixture(page);
  await page.getByRole("button", { name: "验证码登录" }).click();
  await page.getByRole("button", { name: "发送验证码" }).click();
  await page.getByLabel("邮箱验证码").fill("000000");
  await page.getByRole("button", { name: "验证并登录" }).click();
  await expect(page.locator("form").getByRole("alert")).toBeVisible();
  expect(calls.find((x) => x.path === "otp")?.body.create_user).toBe(false);
  expect(calls.find((x) => x.path === "verify")?.body.type).toBe("email");
});

test("recovery does not redirect or persist the reset session", async ({ page }) => {
  const calls = await fixture(page);
  await page.getByRole("button", { name: /忘记密码/ }).click();
  await page.getByRole("button", { name: "发送验证码" }).click();
  await page.getByLabel("邮箱验证码").fill("123456");
  await page.getByRole("button", { name: "验证并继续" }).click();
  await page.getByLabel("新密码", { exact: true }).fill("New-test-123");
  await page.getByLabel("确认密码").fill("New-test-123");
  await page.getByRole("button", { name: "保存新密码" }).click();
  await expect(page.getByRole("status")).toContainText("密码已更新");
  expect(calls.some((x) => x.path === "user" && x.body.password === "New-test-123")).toBe(true);
  expect(await page.evaluate(() => JSON.stringify(localStorage).includes("mock-token"))).toBe(false);
});

test("login restores the exact question and draft without submitting an answer", async ({ page }) => {
  await fixture(page, false, "/practice?tab=train&topic=collections&question=collections-2");
  await page.evaluate(() => sessionStorage.setItem("training-draft:collections-2", "先明确比较规则"));
  await page.route("**/api/training", route => {
    expect(route.request().postDataJSON().action).toBe("load");
    return route.fulfill({ json: { available: true, balance: { remaining: 3 }, orders: [],
      questions: [1, 2].map(n => ({ id: "collections-" + n, topic: "collections", approved: true, question: "集合题" + n })) } });
  });
  await page.getByRole("button", { name: "验证码登录" }).click();
  await page.getByRole("button", { name: "发送验证码" }).click();
  await page.getByLabel("邮箱验证码").fill("123456");
  await page.getByRole("button", { name: "验证并登录" }).click();
  await expect(page.getByRole("heading", { name: "集合题2" })).toBeVisible();
  await expect(page.getByLabel("我的回答")).toHaveValue("先明确比较规则");
});

test("successful login code returns to the requested pilot page", async ({ page }) => {
  await fixture(page);
  await page.route("**/api/training", (route) => route.fulfill({ json: { questions: [], orders: [] } }));
  await page.getByRole("button", { name: "验证码登录" }).click();
  await page.getByRole("button", { name: "发送验证码" }).click();
  await page.getByLabel("邮箱验证码").fill("123456");
  await page.getByRole("button", { name: "验证并登录" }).click();
  await expect(page).toHaveURL(/practice\?tab=pilot/);
});
