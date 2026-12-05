import { browserLogin } from "../browser-login.mjs"
import { fetchUserInfo } from "../account.mjs"
import { importLocalCredentials, LOCAL_IMPORT_HINT } from "../local-import.mjs"
import { LOGIN_URL, PROVIDER_NAME } from "../context.mjs"

function successResult(token, account, source, userInfoText) {
  let userId = account?.id ?? ""
  if (!userId && userInfoText) {
    try {
      userId = JSON.parse(userInfoText)?.id ?? ""
    } catch {}
  }
  return {
    type: "success",
    access: token,
    accountId: account?.email || account?.name || String(userId || PROVIDER_NAME),
    metadata: {
      userId: String(userId || ""),
      email: String(account?.email ?? ""),
      source,
    },
  }
}

async function verifyToken(token, { signal, userInfoText } = {}) {
  let userId = ""
  if (userInfoText) {
    try {
      userId = String(JSON.parse(userInfoText)?.id ?? "")
    } catch {}
  }
  const result = await fetchUserInfo({ accessToken: token, userId }, { signal })
  if (!result.ok) {
    return {
      ok: false,
      retryable: result.reason !== "auth",
      message: result.error,
    }
  }
  return { ok: true, account: result.data, metadata: { userId: String(result.data.id ?? "") } }
}

export function methodsHook() {
  return [
    {
      type: "oauth",
      label: "浏览器登录",
      authorize: async () => ({
        url: LOGIN_URL,
        method: "auto",
        opened: true,
        instructions: `在弹出的浏览器里登录 ${PROVIDER_NAME}。登录成功后窗口会自动关闭。`,
        async callback(_value, { signal } = {}) {
          const result = await browserLogin({ url: LOGIN_URL, verifyToken, signal })
          if (result.type !== "success") return { type: "failed", error: result.error }
          const verification = await verifyToken(result.access, { signal })
          if (!verification.ok) return { type: "failed", error: verification.message }
          return successResult(result.access, verification.account, "browser")
        },
      }),
    },
    {
      type: "oauth",
      label: "从本机导入",
      authorize: async () => ({
        url: "",
        method: "auto",
        opened: true,
        instructions: `正在读取本机 ${PROVIDER_NAME} 登录态…`,
        async callback(_value, { signal } = {}) {
          const imported = importLocalCredentials()
          if (!imported.ok && imported.credentials.length === 0) {
            return { type: "failed", error: imported.error || LOCAL_IMPORT_HINT }
          }
          for (const credential of imported.credentials) {
            if (signal?.aborted) return { type: "failed", error: "已取消" }
            const verification = await verifyToken(credential.token, { signal })
            if (verification.ok) {
              return successResult(credential.token, verification.account, credential.source)
            }
          }
          return { type: "failed", error: `本机 ${PROVIDER_NAME} 登录态已过期，请改用「浏览器登录」。` }
        },
      }),
    },
  ]
}