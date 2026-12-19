import assert from "node:assert/strict";
import test from "node:test";
import { generateKeyPairSync, sign, randomUUID } from "node:crypto";
import { topics } from "../lib/java-topics.ts";
import { bank } from "../lib/training-bank.ts";
import { nextReview, parseFeedback, practiceQueue } from "../lib/training.ts";
import { checkout, paymentConfig, verifiedTrade } from "../lib/training-payment.ts";

test("every Java topic has a diagnostic, a reference and ten unique exercises", () => {
  assert.equal(topics.length, 10);
  assert.equal(bank.length, 100);
  for (const key of ["id", "question", "version"]) assert.equal(new Set(bank.map((q) => q[key])).size, 100);
  for (const topic of topics) {
    assert.ok(topic.choices[topic.correct]);
    assert.equal(new Set(topic.choices).size, 3);
    assert.equal(new URL(topic.source).protocol, "https:");
    assert.equal(bank.filter((q) => q.topic === topic.slug).length, 10);
  }
  for (const q of bank) assert.ok(q.criteria.every((c) => c.length > 5));
});

test("AI grading requires evidence and schedules missed criteria only", () => {
  const now = new Date("2026-01-01T00:00:00Z");
  const hit = { met: true, note: "提到了原子性", quote: "原子性" };
  const miss = { met: false, note: "缺少例子", quote: "" };
  function evaluate(...checks) {
    return parseFeedback(JSON.stringify({ checks, followup: "怎样复现？" }), "需要原子性");
  }
  assert.equal(nextReview(evaluate(miss, miss), now), "2026-01-01T06:00:00.000Z");
  assert.equal(nextReview(evaluate(hit, miss), now), "2026-01-02T00:00:00.000Z");
  assert.equal(nextReview(evaluate(hit, hit), now), null);
  assert.throws(() => evaluate(hit));
  assert.throws(() => evaluate({ ...hit, quote: "伪造引文" }, hit));
  assert.throws(() => evaluate({ ...hit, met: "true" }, hit));
  assert.throws(() => evaluate({ ...hit, quote: "" }, hit));
  assert.deepEqual(
    practiceQueue(
      [{ due: null }, { due: "2026-01-02" }, { due: "2026-01-01" }, { due: "2025-12-31" }],
      now.getTime(),
    ),
    [{ due: "2025-12-31" }, { due: "2026-01-01" }],
  );
});

test("Alipay SDK builds mobile and desktop sandbox orders and verifies the full callback", () => {
  const { privateKey, publicKey } = generateKeyPairSync("rsa", {
    modulusLength: 2048,
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
  });
  const id = randomUUID();
  const env = {
    SITE_URL: "https://im.example",
    ALIPAY_APP_ID: "123",
    ALIPAY_SELLER_ID: "1234",
    ALIPAY_PRIVATE_KEY: privateKey,
    ALIPAY_PUBLIC_KEY: publicKey,
    ALIPAY_ENV: "sandbox",
  };
  const prior = { ...process.env };
  Object.assign(process.env, env);
  try {
    const config = paymentConfig();
    for (const mobile of [true, false]) {
      const url = new URL(checkout(config, id, mobile));
      assert.equal(url.hostname, "openapi-sandbox.dl.alipaydev.com");
      assert.equal(url.searchParams.get("method"), mobile ? "alipay.trade.wap.pay" : "alipay.trade.page.pay");
      assert.equal(url.searchParams.get("notify_url"), "https://im.example/api/training/alipay");
      const biz = JSON.parse(url.searchParams.get("biz_content"));
      assert.equal(biz.out_trade_no, id);
      assert.equal(biz.total_amount, "39.00");
    }
    function notify(extra = {}) {
      const fields = {
        app_id: "123",
        seller_id: "1234",
        trade_no: "1234567890123",
        total_amount: "39.00",
        out_trade_no: id,
        trade_status: "TRADE_SUCCESS",
        ...extra,
      };
      const value = Object.keys(fields)
        .sort()
        .map((k) => k + "=" + fields[k])
        .join("&");
      return new URLSearchParams({
        ...fields,
        sign_type: "RSA2",
        sign: sign("RSA-SHA256", Buffer.from(value), privateKey).toString("base64"),
      }).toString();
    }
    assert.equal(verifiedTrade(config, notify()).p_id, id);
    assert.equal(verifiedTrade(config, notify({ trade_status: "TRADE_CLOSED" })).p_closed, true);
    for (const wrong of [
      { app_id: "bad" },
      { seller_id: "bad" },
      { total_amount: "0.01" },
      { trade_status: "WAIT_BUYER_PAY" },
    ]) {
      assert.equal(verifiedTrade(config, notify(wrong)), null);
    }
    assert.equal(verifiedTrade(config, notify() + "&seller_id=1234"), null);
    assert.equal(verifiedTrade(config, notify().replace("TRADE_SUCCESS", "TRADE_FINISHED")), null);
    delete process.env.ALIPAY_ENV;
    assert.equal(paymentConfig(), null);
  } finally {
    for (const key of Object.keys(env)) {
      if (prior[key] === undefined) delete process.env[key];
      else process.env[key] = prior[key];
    }
  }
});
