import Link from "next/link";
import { JavaTest } from "@/components/java-test";
import { PublicFrame } from "@/components/public-frame";
import { topics } from "@/lib/java-topics";

export const metadata = { title: "Java 后端免费自测 | Interview Master", robots: { index: true, follow: true } };

export default function Quiz() {
  return (
    <PublicFrame>
      <section className="im-article">
        <Link href="/#library">返回免费专题</Link>
        <h1>Java 后端免费自测</h1>
        <p>共 {topics.length} 题，选择答案即可查看解析。完成后可以只重练错题。</p>
        <JavaTest />
      </section>
    </PublicFrame>
  );
}
