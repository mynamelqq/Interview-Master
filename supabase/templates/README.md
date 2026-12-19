# Interview Master 邮箱验证码

在 Supabase 的 Authentication → Email Templates 中，分别替换主题和 HTML 正文。仅复制 HTML 文件内容，保留原样的 `{{ .Token }}`。不需要在代码里填写 SMTP 密钥。

| Supabase 模板 | 邮件主题 | 正文 |
| --- | --- | --- |
| Confirm signup | Interview Master｜验证注册邮箱 | [confirmation.html](confirmation.html) |
| Magic Link | Interview Master｜登录验证码 | [magic_link.html](magic_link.html) |
| Reset Password | Interview Master｜重置密码验证码 | [recovery.html](recovery.html) |

## 切换与验证

1. 在隔离项目先测试。正式切换时协调前端部署和模板更新，避免旧页面要求点击链接而新邮件只提供数字。旧邮件请重新发送。
2. 在 Authentication 的 Email 设置中开启 **Confirm email**，确认允许新用户注册并将 Email OTP Length 配置为 **6**。有效期由服务端控制，推荐 10 分钟。页面 60 秒倒计时仅控制重发，平台发送频率限制仍然生效。保留已验证的 SMTP 配置。
3. 发布新版工作台，验证 /workspace 可访问。未开启 Confirm email 时页面暂停注册。该检查不能代替 Supabase 认证设置，也不会重新验证过去自动确认的账户。
4. 使用新邮箱注册，输入错误码后再用正确码，确认显示名称和登录回跳。退出后用验证码登录，确认未注册邮箱不会被创建账号。测试连续发送、验证码过期、垃圾箱投递。
5. 用独立测试账号找回密码。输入验证码后应留在设置密码页，保存后使用新密码登录，检查旧密码失效。避免用管理员或真实用户账号测试改密。

[Supabase 邮件模板变量](https://supabase.com/docs/guides/auth/auth-email-templates)
