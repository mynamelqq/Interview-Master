import Link from "next/link";
import { notFound } from "next/navigation";
import { PublicFrame } from "@/components/public-frame";
import { topics } from "@/lib/java-topics";

type Props = { params: Promise<{ slug: string }> };
export const dynamicParams = false;
export function generateStaticParams() {
  return topics.map(({ slug }) => ({ slug }));
}
export async function generateMetadata({ params }: Props) {
  const { slug } = await params;
  const t = topics.find((item) => item.slug === slug);
  if (!t) notFound();
  return {
    title: t.title + "面试题 | Interview Master",
    description: t.question + t.explanation,
    robots: { index: true, follow: true },
  };
}
export default async function Lesson({ params }: Props) {
  const { slug } = await params;
  const t = topics.find((item) => item.slug === slug);
  if (!t) notFound();
  const next = topics[(topics.indexOf(t) + 1) % topics.length];
  return (
    <PublicFrame>
      <article className="im-article">
        <Link href="/#library">全部专题</Link> / {t.title}
        <h1>{t.question}</h1>
        <p>{t.explanation}</p>
        <h2>举个例子</h2>
        <p>{t.example}</p>
        <h2>面试官可能继续问</h2>
        <p>{t.followup}</p>
        <details>
          <summary>查看参考回答</summary>
          <p>{t.answer}</p>
        </details>
        <a href={t.source} target="_blank" rel="noreferrer">
          延伸阅读 · {new URL(t.source).hostname} ↗
        </a>
        <div className="im-actions">
          <Link className="im-btn" href={"/practice?topic=" + slug}>
            练习这个专题
          </Link>
          <Link href={"/java/" + next.slug}>下一篇 · {next.title}</Link>
        </div>
      </article>
    </PublicFrame>
  );
}
