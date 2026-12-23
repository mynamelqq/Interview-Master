import Link from "next/link";
import { PublicFrame } from "@/components/public-frame";
import { QuestionList } from "@/components/question-list";
import { publicQuestions } from "@/lib/public-questions";

export const metadata = { title: "Java 面试题库 | Interview Master", robots: { index: true, follow: true } };

export default async function Questions() {
  const questions = await publicQuestions();
  return (
    <PublicFrame>
      <section className="im-article im-bank">
        <h1>Java 面试题库</h1>
        {questions?.length ? <QuestionList questions={questions} /> : (
          <p>{questions ? "暂时没有已发布的题目。" : "题库暂时无法加载，请刷新重试。"}
            <Link href="/quiz">先做免费自测</Link>
          </p>
        )}
      </section>
    </PublicFrame>
  );
}
