import { PublicFrame } from "@/components/public-frame";
import { TrainingPanel } from "@/components/training-panel";

export const metadata = { title: "Java 面试训练 | Interview Master" };
export default async function Practice({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; topic?: string }>;
}) {
  const { tab, topic } = await searchParams;
  return (
    <PublicFrame>
      <TrainingPanel key={(tab ?? "") + ":" + (topic ?? "")} tab={tab} topic={topic} />
    </PublicFrame>
  );
}
