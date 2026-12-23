import { expect, test } from "@playwright/test";
import { loadEnvConfig } from "@next/env";

loadEnvConfig(process.cwd());

test("public quiz explains answers and can repeat only missed questions", async ({ page }) => {
  const result = await page.goto("/");
  expect(result?.headers()["x-robots-tag"]).toBeUndefined();
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", "index, follow");
  await expect(page.getByRole("link", { name: /10 个免费专题/ })).toHaveAttribute("href", "#library");
  await page.getByRole("link", { name: "看 AI 点评示例" }).click();
  await expect(page.locator("#feedback h2")).toBeInViewport();
  await expect(page.getByText("试答一题 · 不计分")).toBeVisible();
  await page.locator(".im-options button").first().click();
  await expect(page.getByRole("link", { name: /重写 equals/ })).toHaveAttribute("href", "/java/collections");
  await expect(page.getByRole("link", { name: /开始 10 题自测/ })).toHaveAttribute("href", "/quiz");
  await page
    .getByRole("link", { name: /免费自测/ })
    .first()
    .click();
  await expect(page).toHaveURL(/\/quiz$/);
  await expect(page.getByRole("heading",{name:"Java 后端免费自测"})).toBeVisible();
  for (const option of [0, 2, 0, 1, 2, 1, 0, 2, 1, 0]) {
    await page.locator(".im-options button").nth(option).click();
    await expect(page.locator(".im-options .correct")).toHaveCount(1);
    await page.getByRole("button", { name: /下一题|查看结果/ }).click();
  }
  await expect(page.getByText("本轮答对 9 / 10 题")).toBeVisible();
  await page.reload();
  await expect(page.getByText("本轮答对 9 / 10 题")).toBeVisible();
  await expect(page.getByRole("link", { name: "选题练习" })).toHaveAttribute("href", "/questions?topic=collections");
  await expect(page.getByRole("link", { name: "AI 作答" })).toHaveAttribute("href", "/practice?tab=train&topic=collections");
  await page.getByRole("button", { name: "重练错题" }).click();
  await page.locator(".im-options button").nth(1).click();
  await page.getByRole("button", { name: "查看结果" }).click();
  await expect(page.getByText("本轮答对 1 / 1 题")).toBeVisible();
  await page.getByRole("link",{name:"返回免费专题"}).click();
  await page.locator('#library a[href="/java/redis"]').click();
  await page.getByText("查看参考回答", { exact: true }).click();
  await expect(page.locator("details p")).toBeVisible();
  await page.getByRole("link", { name: "练习这个专题" }).click();
  await page.getByRole("link", { name: "登录或注册" }).click();
  await expect(page.getByRole("heading", { name: "欢迎回来" })).toBeVisible();
  expect(new URL(page.url()).searchParams.get("back")).toBe("/practice?tab=train&topic=redis");
});

test("published questions support search and carry the selected exercise through login", async ({ page }) => {
  await page.goto("/questions");
  test.skip(!process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL === "https://example.supabase.co", "Needs a configured catalogue");
  await page.getByLabel("筛选专题").selectOption("collections");
  await page.getByLabel("搜索题库").fill("bigdecimal");
  const row = page.locator(".im-question").first();
  await expect(row).toHaveAttribute("href", "/questions/collections-2");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await row.click();
  await expect(page.locator("h1")).toContainText("BigDecimal");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByRole("textbox").fill("先明确比较规则");
  await page.getByRole("button", { name: "进入 AI 训练" }).click();
  await page.getByRole("link", { name: "登录或注册" }).click();
  await expect(page).toHaveURL(/workspace/);
  expect(new URL(page.url()).searchParams.get("back")).toBe("/practice?tab=train&topic=collections&question=collections-2");
  expect(await page.evaluate(() => sessionStorage.getItem("training-draft:collections-2"))).toBe("先明确比较规则");
});

test("private endpoints reject anonymous users and invalid payment callbacks", async ({ request }) => {
  const result = await request.post("/api/training", { data: { action: "load" } });
  expect(result.status()).toBe(401);
  const callback = await request.post("/api/training/alipay", { form: { trade_status: "TRADE_SUCCESS" } });
  expect(callback.status()).toBe(400);
});

test("signed-in UI shows a graded review and permits withdrawing from the pilot", async ({ page }) => {
  const origin = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL!);
  await page.addInitScript(
    (key) => {
      localStorage.setItem(
        key,
        JSON.stringify({
          access_token: "test-session",
          refresh_token: "test-refresh",
          token_type: "bearer",
          expires_at: Math.floor(Date.now() / 1000) + 3600,
          user: { id: "sample" },
        }),
      );
    },
    "sb-" + origin.hostname.split(".")[0] + "-auth-token",
  );
  await page.route(origin.origin + "/**", (route) => route.fulfill({ json: { id: "sample" } }));
  let joined = false;
  let pilotFeedback = "";
  let answered = false;
  let releaseAnswer!: () => void;
  const waitForAnswer = new Promise<void>(resolve => { releaseAnswer = resolve; });
  let submissions = 0;
  let failResultLoad = true;
  let firstLoad = true;
  await page.route("**/api/training", async (route) => {
    const input = route.request().postDataJSON();
    if (firstLoad && input.action === "load") {
      firstLoad = false;
      expect(input.tab).toBe("pilot");
      return route.fulfill({ status: 503, json: { error: "暂时无法读取报名状态，请重试" } });
    }
    if (input.action === "join") joined = true;
    if (input.action === "feedback") pilotFeedback = input.feedback;
    if (input.action === "leave") joined = false;
    if (input.action === "answer") {
      submissions++;
      await waitForAnswer;
      answered = true;
      return route.fulfill({ json: { ok: true } });
    }
    if (input.action === "load" && answered && failResultLoad) {
      failResultLoad = false;
      return route.fulfill({ status: 503, json: { error: "暂时无法读取记录" } });
    }
    await route.fulfill({
      json: {
        joined,
        pilotFeedback,
        available: true,
        balance: { remaining: 2 },
        orders: [],
        questions: [
          {
            id: "test",
            topic: "redis",
            question: "如何处理失效？",
            approved: true,
            version: "v1",
            due: answered ? null : "2020-01-01",
            feedback: answered
              ? { checks: [{ met: true, note: "已覆盖关键点", quote: "重试" }], followup: "并发呢？" }
              : null,
          },
        ],
      },
    });
  });
  await page.goto("/practice?tab=pilot");
  await expect(page.getByRole("article").getByRole("alert")).toContainText("暂时无法读取报名状态");
  await page.getByRole("button", { name: "重新加载" }).click();
  await page.getByRole("button", { name: "同意并报名" }).click();
  await page.getByRole("textbox", { name: /最想改进/ }).fill("希望看到更多示例");
  await page.getByRole("button", { name: "提交反馈" }).click();
  await expect(page.getByText("反馈已保存")).toBeVisible();
  await page.getByRole("button", { name: "退出内测" }).click();
  await expect(page.getByRole("button", { name: "同意并报名" })).toBeVisible();
  await page.getByRole("link", { name: /薄弱题复习/ }).click();
  await page.getByRole("textbox", { name: "我的回答" }).fill("重试");
  await page.getByRole("button", { name: /提交点评/ }).click();
  await expect(page.getByText("正在等待 AI 点评")).toBeVisible();
  await expect(page.getByRole("timer")).toHaveText(/已等待 [1-9]\d* 秒/);
  await expect(page.getByRole("textbox", { name: "我的回答" })).toBeDisabled();
  await expect(page.getByRole("button", { name: /提交点评/ })).toHaveCount(0);
  releaseAnswer();
  await expect(page.getByText(/点评已保存，暂时无法读取/)).toBeVisible();
  await page.getByRole("button", { name: "读取已保存的点评" }).click();
  await expect(page.getByText(/已覆盖关键点/)).toBeVisible();
  await expect(page.getByRole("timer")).toHaveCount(0);
  expect(submissions).toBe(1);
  await page.getByRole("button", { name: "返回到期列表" }).click();
  await expect(page.getByText(/当前没有到期/)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test("membership interest, reminders, redemption and admin tools work with sales off", async ({ page }) => {
  const origin = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL!);
  await page.addInitScript(
    (key) => {
      localStorage.setItem(
        key,
        JSON.stringify({
          access_token: "test-session",
          refresh_token: "test-refresh",
          token_type: "bearer",
          expires_at: Math.floor(Date.now() / 1000) + 3600,
          user: { id: "sample" },
        }),
      );
    },
    "sb-" + origin.hostname.split(".")[0] + "-auth-token",
  );
  await page.route(origin.origin + "/**", (route) => route.fulfill({ json: { id: "sample" } }));

  await page.route("**/api/training", (route) =>
    route.fulfill({ json: { admin: true, questions: [], orders: [], payment: null } }),
  );
  let intent = null as null | string;
  let remind = false,
    active = false;
  await page.route("**/rest/v1/rpc/member_center", (route) => {
    const { p_action, p_value } = route.request().postDataJSON();
    if (p_action === "intent") intent = p_value;
    if (p_action === "remind") remind = p_value === "on";
    if (p_action === "redeem") active = true;
    const json =
      p_action === "issue"
        ? { code: "0123456789ABCDEF0123456789ABCDEF" }
        : p_action === "redeem"
          ? { starts: new Date().toISOString() }
          : {
              interest: { intent, remind },
              balance: { remaining: active ? 300 : 3 },
              until: active ? "2030-01-01" : null,
              stats: { yes: 1, maybe: 0, no: 0, waiting: 1, sent: 0, unused: 0, used: 1, gifted: 0 },
            };
    return route.fulfill({ json });
  });
  await page.goto("/practice?tab=pass");
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await button("愿意购买").click();
  await expect(button("愿意购买")).toHaveAttribute("aria-pressed", "true");
  await button("开售时提醒我").click();
  await button("取消开售提醒").click();
  await page.getByLabel("会员激活码").fill("sample");
  await button("兑换会员").click();
  await expect(page.getByText("冲刺卡已生效")).toBeVisible();
  await page.getByRole("link", { name: "会员管理" }).click();
  await button("生成激活码").click();
  await expect(page.locator(".im-member code")).toContainText("0123-4567");
  await expect(button("发送开售提醒")).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});
