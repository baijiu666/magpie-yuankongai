import { providerManifest } from "../manifest.mjs"
import { singleModelTable } from "../models.mjs"

const provider = providerManifest("e2sci")

export const PROVIDER = provider.id
export const PROVIDER_NAME = provider.name
export const DAILY_REWARD = Number(provider.dailyRewardCredits) || 0

export const WEB_BASE = "https://www.e2sci.com"
export const API_BASE = `${WEB_BASE}/api`
export const AGENT_BASE = `${WEB_BASE}/agent`
export const LOGIN_URL = `${WEB_BASE}/app`
// 2026-12-07 probe: E2Sci turn events report model=deepseek-v4.1-flash-261017
// for both an omitted and a deliberately fake model parameter, so this only fixes the exposed label.
export const MODEL_ID = "deepseek-v4.1-flash-261017"
export const BROWSER_ENV = "E2SCI_BROWSER"
export const SITE_FRAGMENT = "e2sci.com"

export const apiSpec = {
  webBase: WEB_BASE,
  userInfoPath: "/api/v1/user/getUserInfo",
  claimPath: "/api/v1/points/claimYourDailyReward",
}

export function modelsTable() {
  return singleModelTable({
    id: MODEL_ID,
    context: 1_000_000,
    output: 65_536,
    image: true,
    reasoning: true,
  })
}