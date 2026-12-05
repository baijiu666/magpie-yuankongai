import { providerManifest } from "../manifest.mjs"
import { singleModelTable } from "../models.mjs"

const provider = providerManifest("chatexcel")

export const PROVIDER = provider.id
export const PROVIDER_NAME = provider.name
export const DAILY_REWARD = Number(provider.dailyRewardCredits) || 0

const WEB_BASE = "https://www.chatexcel.com"
export const LOGIN_URL = `${WEB_BASE}/login`
export const MODEL_BASE = "https://models.chatexcel.com/v1"
const MODEL_ID = "deepseek-v4.1-flash"

export const APP_DATA_DIR = "chatexcel-toc"
export const TOKEN_STORAGE_KEYS = ["access_token"]
export const USER_INFO_STORAGE_KEY = "userInfo"
export const BROWSER_ENV = "CHATEXCEL_BROWSER"
export const SITE_FRAGMENT = "chatexcel.com"

export const apiSpec = {
  webBase: WEB_BASE,
  userInfoPath: "/api/v1/user/getUserInfo",
  claimPath: "/api/v1/user/claimYourDailyReward",
  multipart: true,
  fields: { language: "zh_CN", client_type: "pc_client" },
}

export function modelsTable() {
  return singleModelTable({
    id: MODEL_ID,
    context: 1_048_566,
    output: 65_536,
    reasoning: true,
    tools: true,
  })
}