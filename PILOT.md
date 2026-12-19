# Java 后端训练首期试运营

## 当前内测发布

本版在服务端固定关闭支付宝下单和开售提醒。旧版支付联调章节仅供后续参考，单独修改环境变量无法开售。

已有库仅追加执行 [运营增量迁移](supabase/migrations/202612200001_operations.sql)，依赖 202612190002_memberships.sql。管理员从工作台打开 /operations。上线后核对普通用户拒绝访问、首次注册、登录自测、会员赠送、榜单和真实点评。测试脚本 supabase/tests/operations.sql 仅在隔离库运行。

- 运营中心按北京时间统计，增长以已验证普通用户的账号创建日期归组。自测只统计登录后完成整套题的账号，未回填匿名访问；历史访问不完整。运营数据由管理员权限校验后的数据库函数返回，后台不读取私人笔记和回答原文。
- AI 点评需配置 SUPABASE_SERVICE_ROLE_KEY 和 AI_FOLLOWUP_BASE_URL、AI_FOLLOWUP_MODEL、AI_FOLLOWUP_API_KEY。管理员逐题发布后普通用户才可提交。每账号每分钟最多 5 次、每小时最多 60 次预占，失败仍计入防刷次数。GRADING_INPUT_PRICE 和 GRADING_OUTPUT_PRICE 按人民币每百万 Token 设置，未配置时保留空值。费用不覆盖缓存折扣、阶梯计价和其他 AI 业务。
- 启用注册防刷需设置 NEXT_PUBLIC_TURNSTILE_SITE_KEY 后重新构建，并在 Supabase Auth 配置对应的 Cloudflare Turnstile 密钥和邮件限频，参见 [验证码防护](https://supabase.com/docs/guides/auth/auth-captcha) 与 [认证限频](https://supabase.com/docs/guides/auth/rate-limits)。未配置时仅沿用现有邮件冷却与服务商限制。
- 核实运营主体、实际模型供应商、数据保存规则及支持渠道，设置 NEXT_PUBLIC_SUPPORT_EMAIL，再复核 /privacy 与 /terms。分别记录 QQ、163 实际收信延时及登录结果，不保存验证码。

## 目前可交付的内容

- 首页 `/` 提供免登录的 10 道选择题，答完可只重练错题。成绩只在当前页面保留，不能用来判断实际面试通过率。
- `/java/redis` 等 10 篇公开短专题由 `lib/java-topics.ts` 维护，含场景、追问和参考资料。本文库独立于 Supabase 私有专题，不会改变已有读者的访问权限。
- `/workspace` 承接已有登录、阅读和离线功能。旧的随机卡片与继续阅读链接仍可用。
- `/practice` 是需要登录的文字训练区。题库有 100 道候选题，每题两条评分依据。初始人工审核数为 0，普通用户只能看见逐题审核通过的当前版本。
- 试验商品只增加文字点评额度。所有已发布训练题、复习和公开文章保持免费。此前 VIP_PLAN.md 中的付费文章、模拟面试和年费计划未启用。

## 上线顺序

1. 先在隔离环境按顺序应用数据库迁移。旧库从尚未执行的文件开始，本阶段新增 `supabase/migrations/202612190001_training.sql`。核对管理员列表，历史的 `202611250002_admin_readers.sql` 会将当时的已有账号设为管理员。用隔离库执行 `psql "$TEST_DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/training.sql`，脚本在事务中回滚。
2. 按 `.env.example` 补齐配置。将正式 HTTPS 域名写入 SITE_URL，不带尾斜线，重新构建 sitemap。Supabase Auth 允许跳回本机和正式域名的 `/workspace` 以及带 back 参数的同一路径。注册邮件确认与普通登录各测试一次。
3. 报名和审核使用登录态与数据库权限。额度、点评历史和订单另需 SUPABASE_SERVICE_ROLE_KEY，此密钥只可放在服务端。AI 复用 AI_FOLLOWUP_BASE_URL、AI_FOLLOWUP_MODEL、AI_FOLLOWUP_API_KEY，模型须支持 Chat Completions JSON。每次最多提交 2000 字，服务端发给模型的内容包含题目、评分依据和回答，保存的点评中可能有回答摘录。
4. 管理员登录 `/practice?tab=review`，选择专题，逐题检查后发布。使用普通账号检查发布范围，分别以完整回答、只答到一点、跑题回答验证评分。两项遗漏安排 6 小时后复习，一项遗漏为 24 小时，两项覆盖则不再排期。训练记录独立于知识库的自评卡片。请求失败释放额度，崩溃遗留的预占两分钟后失效。
5. 在 `/practice?tab=pilot` 测试报名、反馈、退出。退出会删除报名及反馈，训练记录仍属账号。下方文案在对应功能可用之后使用。本次只做站内招募，未外发。
6. 沙箱跑通之前保持真实收款关闭。上线后检查手机和桌面两端访问、登录和实际支付结果。

## 人工审核清单

逐题核对业务前提、技术版本和标准资料，验证示例能否复现。确认两项标准分别可判，兼容其他合理方案。至少试写一条正确答案和一条常见误答，核对是否会误判。遇到歧义点选退回，在 `lib/training-bank.ts` 修改并保留题号。修改题干或要点后必须重新审核。保持同一题号的考察目标稳定，换题请用新题号。

| 方向 | 题号前缀 | 候选数 |
| --- | --- | ---: |
| 集合与对象 | collections | 10 |
| 并发与线程池 | threads | 10 |
| JVM 与垃圾回收 | jvm | 10 |
| Spring 事务 | spring | 10 |
| MySQL 与索引 | mysql | 10 |
| Redis 缓存 | redis | 10 |
| Kafka 消息 | kafka | 10 |
| HTTP 与网络 | http | 10 |
| 分布式与容错 | reliability | 10 |
| 系统设计 | design | 10 |

## 停售期间的会员管理

按顺序执行 `202612190001_training.sql` 和 `202612190002_memberships.sql`，保持 ALIPAY_SALES_ENABLED=false。隔离测试库可运行 `supabase/tests/memberships.sql`。测试脚本在事务内模拟通知并回滚，勿在生产运行。

- 会员中心 `/practice?tab=pass` 支持兑换、订阅一次开售站内信、选择或撤回购买意愿。提醒与意愿独立保存。按账号的最新选择汇总，未表态者不计入分母。
- 管理员在 `/practice?tab=manage` 查看统计，按已验证邮箱赠送，或生成一次性激活码。原码仅生成时展示，妥善保存，30 天内兑换。直接赠送和兑换均按 30 天 300 次顺延，写入零元权益记录，不计入销售。内测权益使用 live 额度账本，支付宝沙箱使用独立账本。
- 发放前请先验证文字点评可用，激活后立即开始计时。审核、报名和会员操作依赖登录态，实际点评仍需服务端密钥和 AI 配置。
- 正式销售配置启用且训练题已开放后，管理员可在会员管理确认发送一次开售站内信。已取消和已通知账号不会重复接收。停购期间不能发送。
- 赠送及兑换可通过 training_orders 的 source、issued_by、user_id 与生效区间核对。激活码只保存摘要。

## 支付宝网站支付

试价 39 元，单次购买 30 天共 300 次文字点评，不自动续费，续购按期顺延。免费账户每日 3 次，北京时间零点重置，冲刺期内使用当期额度。此价格和额度可在首售前调整，修改时同步更新数据库、验签金额、订单、界面与测试。已有订单需保留原始价格和权益。

- 使用[支付宝开放平台 Node SDK](https://github.com/alipay/alipay-sdk-nodejs-all) 的 RSA2 公钥模式。分别确认电脑网站支付和手机网站支付已开通。配置 ALIPAY_APP_ID、ALIPAY_SELLER_ID、ALIPAY_PRIVATE_KEY（应用 PKCS8 私钥）、ALIPAY_PUBLIC_KEY（支付宝公钥）。可使用带转义换行的 PEM。只在服务端设置。
- 在独立测试站设置 ALIPAY_ENV=sandbox 和 ALIPAY_SALES_ENABLED=true，使用沙箱对应密钥。支付宝须能通过 HTTPS 访问 `/api/training/alipay`。同一部署一次只处理一个环境的通知，沙箱和正式账号、数据库与地址建议分开。
- 在 `/practice?tab=pass` 测试电脑和手机下单、取消、成功、重复通知、延迟通知、金额不符、续购、过期和整单退款。浏览器返回不授予权益，返回后可刷新订单。订单只接受与商户和金额匹配且通过验签的通知。TRADE_CLOSED 会关闭该订单，重复成功通知不会再次开通。
- 确认对账与退款处理人后，在正式站配置正式凭据并设置 ALIPAY_ENV=live、ALIPAY_SALES_ENABLED=true。紧急停购仅关闭 ALIPAY_SALES_ENABLED，保留通知配置与现有会员权益。
- 当前退款按钮登记人工申请，不自动退钱。每天核对支付宝账单、未确认付款的订单与退款申请。在商家后台核对后处理退款并检查通知。缺失通知时通过商家后台核实并补发，部分退款、后续已排期订单的调整及漏单补偿需人工处理。未实现自动对账。退款及数据处理规则需在正式销售前确定并公示。

## 站内招募文案

**准备 Java 面试？用 10 道题找找自己最容易卡住的地方。**

如果你正在准备校招或跳槽，欢迎参加 Interview Master 的第一轮体验。先做一组免费自测，再挑一道场景题，用自己的话讲讲你会怎么处理。AI 会对照两个要点给出反馈，漏掉的内容会进入复习列表。

你可以从熟悉的 Redis、MySQL 或并发问题开始。我们最想听到的是哪一条点评帮到了你，哪一条让你觉得判断有误。无需付费或上传简历，请避免提交公司代码和个人信息。登录后可报名、反馈和退出。

[开始自测](/#test) · [报名参加内测](/practice?tab=pilot)

## 验证付费意愿

在有权限的数据库控制台查看。报名和完成过点评分别统计，支付按正式环境去重用户计数，沙箱订单不计入。只能据此确认当前报名人群中的使用和成交情况，不代表全站访问转化率。首轮目标可设为 100 名有效体验者、10 名实际购买者，目标尚未达成或验证。

```sql
select count(*) as signups,
  count(*) filter (where feedback is not null) as submitted_feedback,
  count(*) filter (where exists (
    select 1 from public.training_attempts a
    where a.user_id=s.user_id and a.completed_at>=s.created_at
  )) as trained,
  count(*) filter (where exists (
    select 1 from public.training_orders o
    where o.source='alipay' and o.user_id=s.user_id and o.environment='live'
      and o.created_at>=s.created_at and o.starts_at is not null and o.revoked_at is null
  )) as paid
from public.pilot_signups s;

select experience,feedback from public.pilot_signups where feedback is not null;

select id,trade_no,created_at,refund_requested_at from public.training_orders
where source='alipay' and environment='live' and revoked_at is null
  and (refund_requested_at is not null or starts_at is null)
order by created_at;
```

若用户完成了自测却不练文字题，先访谈登录阻力和题目相关性。若反复使用免费额度仍不购买，核对点评是否具体、用户是否需要更多次数，再测试定价。
