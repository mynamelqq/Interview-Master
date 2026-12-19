import { PublicFrame } from "@/components/public-frame";
import Link from "next/link";
export default function Privacy() {
  return (
    <PublicFrame>
      <article className="im-article">
        <h1>隐私政策 · 内测版</h1>
        <p>
          Interview Master
          团队维护本服务。无需注册即可阅读公开专题和自测。自测选项与分数保留在当前页面。登录后会按账号记录访问日期和当天是否完成整套自测，用于统计活跃与留存。
        </p>
        <h2>账号与学习</h2>
        <p>
          Supabase 处理邮箱、登录凭据、验证码验证和会话。启用 Cloudflare Turnstile
          时，该服务会处理网络与设备验证信号以识别自动化请求。浏览器保存登录状态、阅读设置及你选择离线保存的内容。共享设备使用后请退出并清除站点数据。
        </p>
        <p>
          我们保存昵称、阅读进度、笔记、收藏、复习、会员权益和主动填写的购买意愿。授权管理员可查看邮箱、最近登录、学习数量、反馈和会员记录，用于提供支持和分析内测效果。开售提醒可自行取消。
        </p>
        <h2>文字点评</h2>
        <p>
          提交作答会把题目、评分依据和回答发送给配置的第三方 AI
          服务。请去除姓名、联系方式和企业敏感信息。我们保存点评、回答摘录、复习时间、模型、调用状态和用量以提供复习、限流和费用统计。可以只使用免费自测，不提交
          AI 作答。
        </p>
        <h2>保存与删除</h2>
        <p>
          账号和学习记录在提供服务期间保存。退出内测会删除报名信息及内测意见，不影响账号。需要查询、更正、删除记录或注销账号，请通过
          <Link href="/practice?tab=pilot">内测反馈</Link>联系管理员
          {process.env.NEXT_PUBLIC_SUPPORT_EMAIL
            ? "，或发邮件至 " + process.env.NEXT_PUBLIC_SUPPORT_EMAIL
            : ""}
          。我们将在核实账号归属后处理，依法需保留的记录除外。
        </p>
      </article>
    </PublicFrame>
  );
}
