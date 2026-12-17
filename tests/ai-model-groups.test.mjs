import assert from "node:assert/strict";
import test from "node:test";
import { decryptApiKey, encryptApiKey, followupModelConfig, resolveImageModelConfig, resolveModelConfig, validateBaseUrl } from "../lib/ai-model-groups.ts";

test("followup answers require their own fast model configuration", () => {
  const names = ["AI_FOLLOWUP_BASE_URL", "AI_FOLLOWUP_MODEL", "AI_FOLLOWUP_API_KEY"];
  const previous = Object.fromEntries(names.map(name => [name, process.env[name]]));
  try {
    for (const name of names) delete process.env[name];
    assert.throws(() => followupModelConfig(), /AI_FOLLOWUP_BASE_URL/);
    process.env.AI_FOLLOWUP_BASE_URL = "https://fast.example.com/v1";
    process.env.AI_FOLLOWUP_MODEL = "fast-model";
    process.env.AI_FOLLOWUP_API_KEY = "fast-secret";
    assert.deepEqual(followupModelConfig(), { baseUrl: "https://fast.example.com/v1", model: "fast-model", apiKey: "fast-secret" });
  } finally {
    for (const name of names) {
      if (previous[name] === undefined) delete process.env[name];
      else process.env[name] = previous[name];
    }
  }
});
import { generateOutline } from "../lib/ai.ts";

test("model group API keys are encrypted with authenticated encryption", () => {
  const previous = process.env.AI_CONFIG_ENCRYPTION_KEY;
  process.env.AI_CONFIG_ENCRYPTION_KEY = "1".repeat(64);
  try {
    const encrypted = encryptApiKey("secret-model-key");
    assert.ok(!encrypted.includes("secret-model-key"));
    assert.equal(decryptApiKey(encrypted), "secret-model-key");
    const parts = encrypted.split(".");
    parts[2] = (parts[2][0] === "A" ? "B" : "A") + parts[2].slice(1);
    assert.throws(() => decryptApiKey(parts.join(".")));
  } finally {
    if (previous === undefined) delete process.env.AI_CONFIG_ENCRYPTION_KEY;
    else process.env.AI_CONFIG_ENCRYPTION_KEY = previous;
  }
});

test("a selected model group controls URL, model, and key for generation", async () => {
  const originalFetch = globalThis.fetch;
  const db = { from(table) {
    assert.equal(table, "ai_model_groups");
    return { select() { return { eq(column, value) {
      assert.equal(column, "id"); assert.equal(value, "group-1");
      return { eq(ownerColumn, ownerId) {
        assert.equal(ownerColumn, "user_id"); assert.equal(ownerId, "owner-1");
        return { async single() { return { data: { base_url: "https://model.example/v1", model: "custom-model", encrypted_api_key: encrypted }, error: null }; } };
      } };
    } }; } };
  } };
  const previous = process.env.AI_CONFIG_ENCRYPTION_KEY;
  process.env.AI_CONFIG_ENCRYPTION_KEY = "2".repeat(64);
  const encrypted = encryptApiKey("custom-secret");
  globalThis.fetch = async (url, options) => {
    assert.equal(url, "https://model.example/v1/chat/completions");
    assert.equal(options.headers.Authorization, "Bearer custom-secret");
    assert.equal(JSON.parse(options.body).model, "custom-model");
    return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ summary: "摘要", answer_focus: "直接回答", sections: [{ title: "第一章", points: ["知识点"] }] }) } }] }), { status: 200 });
  };
  try {
    const config = await resolveModelConfig(db, "owner-1", "group-1");
    assert.equal((await generateOutline("专题", [], config)).answer_focus, "直接回答");
  } finally {
    globalThis.fetch = originalFetch;
    if (previous === undefined) delete process.env.AI_CONFIG_ENCRYPTION_KEY;
    else process.env.AI_CONFIG_ENCRYPTION_KEY = previous;
  }
});

test("model URLs require a secure endpoint without embedded credentials", () => {
  assert.equal(validateBaseUrl("https://model.example/v1/"), "https://model.example/v1");
  assert.throws(() => validateBaseUrl("https://user:secret@model.example/v1"));
  assert.throws(() => validateBaseUrl("https://model.example/v1?key=secret"));
});

test("resolveModelConfig falls back to environment settings when groupId is env or omitted", async () => {
  const names = ["AI_BASE_URL", "AI_MODEL", "AI_API_KEY"];
  const previous = Object.fromEntries(names.map(name => [name, process.env[name]]));
  const unusedDb = { from() { throw new Error("should not query database for env group"); } };
  try {
    process.env.AI_BASE_URL = "https://env.example/v1";
    process.env.AI_MODEL = "env-model";
    process.env.AI_API_KEY = "env-secret";
    assert.deepEqual(await resolveModelConfig(unusedDb, "owner-1", "env"), { baseUrl: "https://env.example/v1", model: "env-model", apiKey: "env-secret" });
    assert.deepEqual(await resolveModelConfig(unusedDb, "owner-1", undefined), { baseUrl: "https://env.example/v1", model: "env-model", apiKey: "env-secret" });
  } finally {
    for (const name of names) {
      if (previous[name] === undefined) delete process.env[name];
      else process.env[name] = previous[name];
    }
  }
});

test("resolveImageModelConfig resolves environment and custom image groups and enforces kind isolation", async () => {
  const names = ["AI_CONFIG_ENCRYPTION_KEY", "AI_IMAGE_BASE_URL", "AI_IMAGE_URL", "AI_IMAGE_MODEL", "AI_IMAGE_API_KEY"];
  const previous = Object.fromEntries(names.map(name => [name, process.env[name]]));
  process.env.AI_CONFIG_ENCRYPTION_KEY = "3".repeat(64);
  const encrypted = encryptApiKey("image-secret");
  const mockDb = (row) => ({
    from(table) {
      assert.equal(table, "ai_model_groups");
      return { select() { return { eq() { return { eq() { return { async single() { return { data: row, error: null }; } }; } }; } }; } };
    },
  });
  try {
    process.env.AI_IMAGE_BASE_URL = "https://dashscope.aliyuncs.com";
    delete process.env.AI_IMAGE_URL;
    process.env.AI_IMAGE_MODEL = "qwen-image-2.1-pro";
    process.env.AI_IMAGE_API_KEY = "env-image-secret";
    const envConfig = await resolveImageModelConfig(mockDb(null), "owner-1", "env");
    assert.equal(envConfig.endpoint, "https://dashscope.aliyuncs.com/api/v1/services/aigc/multimodal-generation/generation");
    assert.equal(envConfig.model, "qwen-image-2.1-pro");
    assert.equal(envConfig.apiKey, "env-image-secret");

    const customConfig = await resolveImageModelConfig(
      mockDb({ base_url: "https://images.example.com/v1", model: "custom-image", encrypted_api_key: encrypted, kind: "image" }),
      "owner-1",
      "img-group-1",
    );
    assert.deepEqual(customConfig, {
      baseUrl: "https://images.example.com/v1",
      endpoint: "https://images.example.com/v1/images/generations",
      model: "custom-image",
      apiKey: "image-secret",
    });

    await assert.rejects(
      () => resolveImageModelConfig(mockDb({ base_url: "https://chat.example.com/v1", model: "chat-model", encrypted_api_key: encrypted, kind: "chat" }), "owner-1", "chat-group-1"),
      /视觉模型分组不存在/,
    );
    await assert.rejects(
      () => resolveModelConfig(mockDb({ base_url: "https://images.example.com/v1", model: "custom-image", encrypted_api_key: encrypted, kind: "image" }), "owner-1", "img-group-1"),
      /模型分组不存在/,
    );
  } finally {
    for (const name of names) {
      if (previous[name] === undefined) delete process.env[name];
      else process.env[name] = previous[name];
    }
  }
});
