import { expect, test } from "@playwright/test";
import { loadEnvConfig } from "@next/env";

loadEnvConfig(process.cwd());

test("管理员取消或确认删除分类后，专题和子分类仍可访问", async ({ page, isMobile }) => {
  const db = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL!);
  const user = { id: "00000000-0000-4000-8000-000000000001", email: "admin@example.test", user_metadata: {} };
  await page.addInitScript(({ key, user }) => {
    localStorage.setItem(key, JSON.stringify({
      user, access_token: "mock-token", refresh_token: "mock-refresh",
      expires_at: Math.floor(Date.now() / 1000) + 3600, token_type: "bearer",
    }));
  }, { key: `sb-${db.hostname.split(".")[0]}-auth-token`, user });

  let deleted = false;
  await page.route(db.origin + "/**", async route => {
    const request = route.request();
    const url = new URL(request.url());
    const table = url.pathname.split("/").pop();
    if (table === "user") return route.fulfill({ json: user });
    if (table === "profiles") return route.fulfill({ json: { is_admin: true } });
    if (request.method() === "DELETE") {
      expect(table).toBe("categories");
      expect(url.searchParams.get("id")).toBe("eq.parent");
      expect(url.searchParams.get("user_id")).toBe("eq." + user.id);
      deleted = true;
      return route.fulfill({ json: { id: "parent" } });
    }
    if (table === "categories") {
      const parent = { id: "parent", user_id: user.id, name: "后端", parent_id: null, sort_order: 1 };
      const child = { ...parent, id: "child", name: "缓存", parent_id: deleted ? null : parent.id };
      return route.fulfill({ json: deleted ? [child] : [parent, child] });
    }
    if (table === "topics") return route.fulfill({ json: [{
      id: "topic", user_id: user.id, title: "数据库索引", status: "published",
      category_id: deleted ? null : "parent", created_at: "2026-01-01T00:00:00Z",
    }] });
    return route.fulfill({ json: [] });
  });
  await page.route("**/api/**", route => route.fulfill({ json: {} }));
  await page.goto("/workspace");
  await page.getByRole("button", { name: isMobile ? /知识库 浏览全部专题/ : /我的知识库/ }).click();
  await page.getByRole("button", { name: /后端 1/ }).click();
  await page.getByRole("button", { name: "管理分类" }).click();
  const remove = page.getByRole("button", { name: "删除分类后端", exact: true });
  page.once("dialog", dialog => dialog.dismiss());
  await remove.click();
  expect(deleted).toBe(false);
  page.once("dialog", dialog => dialog.accept());
  await remove.click();
  await expect(page.getByRole("status").filter({ hasText: "已删除分类" })).toBeVisible();
  await expect(page.getByRole("button", { name: "删除分类缓存" })).toBeVisible();
  await expect(page.getByRole("group", { name: "按专题分类筛选" }).getByRole("button", { name: /全部 1/ })).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".library-row .category-tag")).toHaveText("未分类");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
