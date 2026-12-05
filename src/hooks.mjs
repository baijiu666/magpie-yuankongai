import { readCredential } from "./account.mjs"
import { browserLogin } from "./browser-login.mjs"
import { modelEntries, PROVIDER_SDK } from "./models.mjs"

function configureProvider(providerConfig, { id, name, website, api, models }) {
  providerConfig.provider ??= {}
  const existing = providerConfig.provider[id] && typeof providerConfig.provider[id] === "object"
    ? providerConfig.provider[id]
    : {}
  providerConfig.provider[id] = {
    ...existing,
    name: existing.name || name,
    website: existing.website || website,
    npm: existing.npm || PROVIDER_SDK,
    api: existing.api || api,
    models: { ...models, ...(existing.models ?? {}) },
  }
}

export function configHookOf({ provider, api, models }) {
  return async (providerConfig) => {
    configureProvider(providerConfig, {
      id: provider.id,
      name: provider.name,
      website: provider.website,
      api,
      models: models(),
    })
  }
}

export function modelsHookOf({ api, models }) {
  return async () => modelEntries(models(), api)
}

function pointsUsage(data) {
  const remaining = Number(data?.remaining_points ?? 0)
  const available = Number(data?.available_points ?? remaining)
  const total = Math.max(1, available)
  const usedAmount = Math.max(0, available - remaining)
  return {
    plan: data?.is_vip ? "VIP" : "免费",
    user: String(data?.email || data?.name || ""),
    windows: [{
      name: "积分",
      used: Math.min(100, Math.max(0, (usedAmount / total) * 100)),
      limit: total,
      amount: usedAmount,
      unit: "积分",
      display: `剩余 ${remaining} 积分`,
    }],
  }
}

export function pointsUsageHookOf({ providerName, api }) {
  return async (getAuth) => {
    const credential = readCredential(await getAuth())
    if (!credential.accessToken) return { error: `未登录 ${providerName}` }
    const result = await api.fetchUserInfo(credential)
    if (!result.ok) return { error: result.error }
    return pointsUsage(result.data)
  }
}

export function pointsCheckinHookOf({ providerName, api, reward }) {
  return async (getAuth) => {
    const credential = readCredential(await getAuth())
    if (!credential.accessToken) {
      return { outcome: "failed", message: `${providerName} 未登录`, signIn: "expired" }
    }
    try {
      const result = await api.claimDailyReward(credential)
      if (!result.ok) {
        return { outcome: "failed", message: result.error, ...(result.signIn ? { signIn: result.signIn } : {}) }
      }
      if (result.already) return { outcome: "done", credit: 0, creditKnown: true, message: "今天已签到" }
      return { outcome: "claimed", credit: reward, creditKnown: true, message: `每日签到成功，+${reward} 积分` }
    } catch (error) {
      return { outcome: "failed", message: String(error?.message ?? error) }
    }
  }
}

function loginSuccess(token, account, source, providerName) {
  const userId = String(account?.id ?? "")
  return {
    type: "success",
    access: token,
    accountId: account?.email || account?.name || String(userId || providerName),
    metadata: {
      userId,
      email: String(account?.email ?? ""),
      source,
    },
  }
}

export function browserLoginMethodOf({ providerName, profilePrefix, loginUrl, browserEnv, siteFragment, readExpression, verifyToken }) {
  return {
    type: "oauth",
    label: "浏览器登录",
    authorize: async () => ({
      url: loginUrl,
      method: "auto",
      opened: true,
      instructions: `在弹出的浏览器里登录 ${providerName}。登录成功后窗口会自动关闭。`,
      async callback(_value, { signal } = {}) {
        const result = await browserLogin({
          profilePrefix,
          browserEnv,
          loginUrl,
          providerName,
          siteFragment,
          readExpression,
          verifyToken,
          signal,
        })
        if (result.type !== "success") return { type: "failed", error: result.error }
        return loginSuccess(result.access, result.account, "browser", providerName)
      },
    }),
  }
}

export function localImportMethodOf({ providerName, importLocal, hint, verifyToken }) {
  return {
    type: "oauth",
    label: "从本机导入",
    authorize: async () => ({
      url: "",
      method: "auto",
      opened: true,
      instructions: `正在读取本机 ${providerName} 登录态…`,
      async callback(_value, { signal } = {}) {
        const imported = importLocal()
        if (!imported.ok && imported.credentials.length === 0) {
          return { type: "failed", error: imported.error || hint }
        }
        for (const credential of imported.credentials) {
          if (signal?.aborted) return { type: "failed", error: "已取消" }
          const verification = await verifyToken(credential.token, { signal, userId: credential.userId })
          if (verification.ok) {
            return loginSuccess(credential.token, verification.account, credential.source, providerName)
          }
        }
        return { type: "failed", error: `本机 ${providerName} 登录态已过期，请改用「浏览器登录」。` }
      },
    }),
  }
}