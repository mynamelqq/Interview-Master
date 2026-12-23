import Link from "next/link";
import { notFound } from "next/navigation";
import { PublicFrame } from "@/components/public-frame";
import { QuestionDraft } from "@/components/question-draft";
import { publicQuestions } from "@/lib/public-questions";
import { topics } from "@/lib/java-topics";

type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props) {
  const { id } = await params;
  const item = (await publicQuestions())?.find(q => q.id === id);
  return item ? { title: item.question + " | Java 面试题库", robots: { index: true, follow: true } } : {};
}

export default async function QuestionPage({ params }: Props) {
  const { id } = await params;
  const questions = await publicQuestions();
  if (!questions) return <PublicFrame><section className="im-article">题库暂时无法读取，请刷新重试。
    <Link href="/quiz">先做免费自测</Link></section></PublicFrame>;
  const index = questions.findIndex(q => q.id === id);
  if (index < 0) notFound();
  const item = questions[index];
  const topic = topics.find(t => t.slug === item.topic)!;
  return (
    <PublicFrame>
      <article className="im-article">
        <Link href="/questions">面试题库</Link> / <Link href={"/questions?topic=" + topic.slug}>{topic.title}</Link>
        <h1>{item.question}</h1>
        <QuestionDraft key={id} id={id} topic={topic.slug} />
        <p>需要提示？<Link href={"/java/" + topic.slug}><u>阅读{topic.title}专题讲解</u></Link></p>
        <div className="im-actions">
          {index > 0 && <Link className="im-outline" href={"/questions/" + questions[index - 1].id}>上一题</Link>}
          {index + 1 < questions.length && <Link className="im-outline" href={"/questions/" + questions[index + 1].id}>下一题</Link>}
        </div>
      </article>
    </PublicFrame>
  );
}
