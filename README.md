# 元空AI · magpie 插件（已停止维护）

> 本仓库已停止更新与维护，不再接受 issue、PR 或功能请求。
> 最后更新：2026-12-06。以下内容为停止维护前的说明，可能已过时。

# 元空AI · magpie 插件（已停止维护）

把元空AI 的两条产品线接进 [magpie](https://usemagpie.ai)。

## 渠道

| 渠道 | provider | 登录方式 | 模型 |
|---|---|---|---|
| 酷表 ChatExcel | `chatexcel` | 浏览器登录、从本机导入 | `deepseek-v4.1-flash` |
| E2Sci | `e2sci` | 浏览器登录 | `deepseek-v4-flash-0731` |

## 酷表 ChatExcel

- 上下文 1,048,566，输出 65,536，支持推理
- 每天签到 1500 积分
- 积分不足返回 `402 quota_exceeded`

## E2Sci

- 只支持浏览器登录
- 支持图片输入
- 每天签到 100,000 积分
- 使用 E2SCI 会话 / turn 接口，不是 OpenAI 兼容网关

## 安装

```bash
magpie plugin add D:\AI\magpie\magpie-yuankongai
```

## 开发

```bash
npm test   # node:test，全部使用 mock，不需要网络
npm run check
```

渠道元数据（名称、官网、并发、图标、签到额度）都在 `package.json` 的 `magpie.providers`。

## 许可

MIT