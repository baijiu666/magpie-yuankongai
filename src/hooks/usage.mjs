import { fetchUserInfo, readCredential } from "../account.mjs"
import { PROVIDER_NAME } from "../context.mjs"

export function usageHook() {
  return async (getAuth) => {
    const auth = await getAuth()
    const credential = readCredential(auth)
    if (!credential.accessToken) return { error: `未登录 ${PROVIDER_NAME}` }
    const result = await fetchUserInfo(credential)
    if (!result.ok) return { error: result.error }
    const data = result.data
    const remaining = Number(data.remaining_points ?? 0)
    const available = Number(data.available_points ?? remaining)
    const total = Math.max(1, available)
    const usedAmount = Math.max(0, available - remaining)
    const usedPercent = Math.min(100, Math.max(0, (usedAmount / total) * 100))
    return {
      plan: data.is_vip ? "VIP" : "免费",
      user: String(data.email || data.name || ""),
      windows: [
        {
          name: "积分",
          used: usedPercent,
          limit: total,
          amount: usedAmount,
          unit: "积分",
          display: `剩余 ${remaining} 积分`,
        },
      ],
    }
  }
}