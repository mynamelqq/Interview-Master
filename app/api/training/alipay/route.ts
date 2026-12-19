import { paymentConfig, verifiedTrade } from "@/lib/training-payment";
import { serviceDb } from "@/lib/training-server";

export async function POST(request: Request) {
  const reject = () => new Response("failure", { status: 400 });
  try {
    const config = paymentConfig();
    const db = serviceDb();
    if (
      !config ||
      !db ||
      !request.headers.get("content-type")?.startsWith("application/x-www-form-urlencoded")
    )
      return reject();
    const trade = verifiedTrade(config, await request.text());
    if (!trade) return reject();
    const { data, error } = await db.rpc("settle_training_order", trade);
    return data === true && !error ? new Response("success") : reject();
  } catch {
    return reject();
  }
}
