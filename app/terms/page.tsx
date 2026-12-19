import { PublicFrame } from "@/components/public-frame";
import Link from "next/link";
export default function Terms() {
  return (
    <PublicFrame>
      <article className="im-article">
        <h1>用户协议 · 内测版</h1>
        <p>
          Interview Master
          提供技术知识阅读、免费自测和文字作答练习。你可以只浏览公开内容。注册后可同步学习记录、报名内测和使用已开放的训练功能。
        </p>
        <h2>账号和使用规则</h2>
        <p>
          请使用本人可控制的邮箱，妥善保管密码和验证码。不得批量注册、转售激活码、绕开使用额度或干扰服务。异常请求可能被限流。请仅提交有权使用的内容，不要上传他人个人信息、未公开面试材料或公司机密。
        </p>
        <h2>训练和冲刺卡</h2>
        <p>
          AI 点评可能出错，仅供练习参考，不承诺录用或面试结果。普通账号每天可使用 3
          次文字点评。内测暂不收款。赠送或激活的冲刺卡每期 30 天共 300
          次，未用次数不结转，不自动续费。页面上的价格仅用于意愿调研，选择意愿不会创建订单。
        </p>
        <h2>反馈与退出</h2>
        <p>
          可在内测报名页退出并删除报名反馈。服务或规则发生重要变更时将通过站内公告告知。有关数据处理、账号注销和联系方式请查看
          <Link href="/privacy">隐私政策</Link>。
        </p>
      </article>
    </PublicFrame>
  );
}
