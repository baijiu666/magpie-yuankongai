# 更新记录

## 0.2.8 — 2026-12-06

- 合并重复实现：浏览器 CDP 登录、积分账号接口、模型表、配置/模型/额度/签到/登录方法都收进共享模块；删除 `e2sci/account.mjs`、`e2sci/browser-login.mjs`、`e2sci/hooks.mjs`、`hooks/*` 等重复文件。
- 修复账号回退漏掉当前登录账号：`readCredential` 给的是 `accessToken`，候选池只认 `access/key`，导致当前账号从未参与回退。
- 修复 E2Sci 流式只收到 `turn_snapshot` 时正文丢失；`llm_message`、`turn_snapshot`、`final_response` 统一按兜底处理。
- ChatExcel 非配额错误帧不再以 200 返回 `{error}`，改为 502。
- 浏览器登录成功后不再重复校验一次 token，少一次账号接口请求。
- 图标与每日签到额度移入 `package.json` 的 `magpie.providers.<id>`；渠道元数据仍只在一处。
- 删除未使用的 `readDailyReward`、`accountFromUserInfo`、`_internal` 与多余导出。
- 新增 22 个回归测试与 `npm run check`。

## 0.2.7 — 2026-12-05

- 账号回退的额度冷却 Map 增加过期清理与 64 键上限，避免长期运行后按 token 累积
- 正常行为不变；仍保留最近成功账号与 5 分钟冷却


## 0.2.6 — 2026-12-05

- 渠道元数据集中到 `package.json` 的 `magpie.providers`：渠道 ID、显示名、官网、并发都在一处；代码只读这份清单，改名字不再搜全仓
- ChatExcel 与 E2Sci 的登录提示、错误文案、账号回退名都使用清单里的渠道名，不再写死
- 两个渠道的 provider 配置合并为同一个 `configureProvider`，`name/website/api/models` 只传一次；E2Sci 积分百分比计算去掉恒真条件
- E2Sci 流式请求改为边读上游 SSE 边转发 OpenAI SSE，不再等整段回答结束才返回；首包时间从整段完成时间降到首个 `llm_token`
- E2Sci 多图上传改为并行；仍按原顺序提交 `input_file_ids`

## 0.2.5 — 2026-12-04

- ChatExcel 账号自动回退：首选账号积分不足时，按 `plugin-auth.json` 里同 provider 的其它账号依次重试，不再直接报 402。实测首选 0 积分、次选 1264 积分，返回 200。

## 0.2.4 — 2026-12-04

- ChatExcel 推理等级实测：`low` / `high` / `max` 都可用；`low` 仍有 thinking，`max` 最长。
- ChatExcel 并发：5 路 2.9 秒、10 路 4.1 秒、20 路 6.8 秒，全部 200。`maxConcurrency` 设为 20。

## 0.2.3 — 2026-12-04

- 推理等级：`low` / `high` / `max`，默认 `max`。实测 `low` 无 thinking，`high` 与 `max` 有 thinking。
- 并发：5 路 6.1 秒、10 路 30.5 秒、20 路 106.6 秒，全部 200。`maxConcurrency` 设为 10。

## 0.2.2 — 2026-12-04

- E2Sci 视觉：图片先上传到会话 `/agent/sessions/{id}/files`，再以 `input_file_ids` 随 turn 发送。实测 200，能读出截图文字。
- E2Sci 每日签到：`/api/v1/points/getClaimDailyRewardState` 与 `/api/v1/points/claimYourDailyReward`，每天 100,000 积分。
- 模型改为真实 ID `deepseek-v4-flash-0731`，上下文 1,000,000，输出 65,536。

## 0.2.1 — 2026-12-04

- E2Sci 改为真实模型 ID `deepseek-v4-flash-0731`。
- 实测上下文：1,000,000 返回 200；1,040,000 失败。上限设为 1,000,000。
- 对话链路已打通：创建会话 `/agent/sessions` → 创建 turn → 读取 `/agent/v1/generations/{id}/events`。
- E2Sci 自带内部工具（搜索、文件、Python 等）；客户端传入的 `tools` 会被忽略。

## 0.2.0 — 2026-12-04

- 插件改名为 `magpie-yuankongai`，显示名「元空 AI」。
- 一个包提供两个供应商：`chatexcel`（酷表 ChatExcel）与 `e2sci`（E2Sci）。
- `chatexcel`：保留浏览器登录、从本机导入、签到、积分与 `X-Uid`。
- `e2sci`：新增浏览器登录；模型 `e2sci-default`；走 `/api/v1/sessions/{id}/turns` 与 SSE 事件。
- 两个供应商使用各自的图标。

## 0.1.4 — 2026-12-04