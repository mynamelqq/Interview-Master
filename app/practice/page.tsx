import { PublicFrame } from "@/components/public-frame";
import { TrainingPanel } from "@/components/training-panel";

export const metadata = { title: "Java 面试训练 | Interview Master" };
export default async function Practice({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; topic?: string; question?: string }>;
}) {
  const { tab, topic, question } = await searchParams;
  const id = typeof question === "string" && /^[a-z]+-\d+$/.test(question) ? question : "";
  return (
    <PublicFrame>
      <TrainingPanel key={[tab, topic, id].join(":")} tab={tab} topic={topic} question={id} />
    </PublicFrame>
  );
}
