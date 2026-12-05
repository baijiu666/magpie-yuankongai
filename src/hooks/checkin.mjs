import { claimDailyReward, readCredential } from "../account.mjs"
import { PROVIDER_NAME } from "../context.mjs"

export function checkinHook() {
  return async (getAuth) => {
    const auth = await getAuth()
    const credential = readCredential(auth)
    if (!credential.accessToken) return { outcome: "failed", message: `${PROVIDER_NAME} 未登录`, signIn: "expired" }
    try {
      const result = await claimDailyReward(credential)
      if (!result.ok) return { outcome: "failed", message: result.error }
      if (result.already) {
        return { outcome: "done", credit: 0, creditKnown: true, message: "今天已签到" }
      }
      return { outcome: "claimed", credit: 1500, creditKnown: true, message: "每日签到成功，+1500 积分" }
    } catch (error) {
      return { outcome: "failed", message: String(error?.message ?? error) }
    }
  }
}