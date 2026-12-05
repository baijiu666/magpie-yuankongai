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
export const MODEL_ID = "deepseek-v4-flash-0731"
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