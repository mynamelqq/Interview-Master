import { AlipaySdk } from "alipay-sdk";

export function paymentEnv() {
  return process.env.ALIPAY_ENV === "sandbox" ? "sandbox" : "live";
}

export function paymentConfig() {
  const {
    ALIPAY_ENV: env,
    ALIPAY_APP_ID: appId,
    ALIPAY_SELLER_ID: seller,
    ALIPAY_PRIVATE_KEY: privateKey,
    ALIPAY_PUBLIC_KEY: alipayPublicKey,
    SITE_URL: origin,
  } = process.env;
  if (
    (env !== "live" && env !== "sandbox") ||
    !appId ||
    !seller ||
    !privateKey ||
    !alipayPublicKey ||
    !origin ||
    !/^https:\/\/[a-z0-9.-]+(:\d+)?$/i.test(origin)
  )
    return null;
  return {
    env,
    seller,
    appId,
    origin,
    sdk: new AlipaySdk({
      appId,
      privateKey: privateKey.replaceAll("\\n", "\n"),
      alipayPublicKey: alipayPublicKey.replaceAll("\\n", "\n"),
      signType: "RSA2",
      keyType: "PKCS8",
      gateway:
        env === "sandbox"
          ? "https://openapi-sandbox.dl.alipaydev.com/gateway.do"
          : "https://openapi.alipay.com/gateway.do",
    }),
  };
}

type Config = NonNullable<ReturnType<typeof paymentConfig>>;

export function checkout(config: Config, id: string, mobile: boolean) {
  return config.sdk.pageExecute(mobile ? "alipay.trade.wap.pay" : "alipay.trade.page.pay", "GET", {
    returnUrl: config.origin + "/practice?tab=pass",
    notifyUrl: config.origin + "/api/training/alipay",
    bizContent: {
      out_trade_no: id,
      total_amount: "39.00",
      subject: "Interview Master 30 天文字点评冲刺卡",
      product_code: mobile ? "QUICK_WAP_WAY" : "FAST_INSTANT_TRADE_PAY",
      timeout_express: "15m",
    },
  });
}

export function verifiedTrade(config: Config, body: string) {
  const params = new URLSearchParams(body);
  const data = Object.fromEntries(params);
  if (
    params.size !== Object.keys(data).length ||
    data.sign_type !== "RSA2" ||
    !config.sdk.checkNotifySignV2(data) ||
    data.app_id !== config.appId ||
    data.seller_id !== config.seller ||
    !/^39(?:\.0{1,2})?$/.test(data.total_amount) ||
    !/^[0-9a-f-]{36}$/.test(data.out_trade_no) ||
    !/^\d{10,64}$/.test(data.trade_no) ||
    !["TRADE_SUCCESS", "TRADE_FINISHED", "TRADE_CLOSED"].includes(data.trade_status)
  )
    return null;
  return {
    p_id: data.out_trade_no,
    p_trade: data.trade_no,
    p_env: config.env,
    p_amount: 3900,
    p_closed: data.trade_status === "TRADE_CLOSED",
  };
}
