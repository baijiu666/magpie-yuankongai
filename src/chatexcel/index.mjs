import { createPointsApi } from "../account.mjs"
import { configHookOf, modelsHookOf, pointsCheckinHookOf, pointsUsageHookOf } from "../hooks.mjs"
import { providerIcon, providerManifest } from "../manifest.mjs"
import { apiSpec, DAILY_REWARD, MODEL_BASE, PROVIDER, modelsTable } from "./context.mjs"
import { loaderHook } from "./loader.mjs"
import { methodsHook } from "./methods.mjs"

export function createChatExcelPlugin() {
  const meta = providerManifest(PROVIDER)
  const api = createPointsApi(apiSpec)
  return {
    config: configHookOf({ provider: meta, api: MODEL_BASE, models: modelsTable }),
    auth: {
      provider: PROVIDER,
      icon: providerIcon(PROVIDER),
      maxConcurrency: meta.maxConcurrency,
      methods: methodsHook({ api }),
      loader: loaderHook(),
      usage: pointsUsageHookOf({ providerName: meta.name, api }),
      checkin: pointsCheckinHookOf({ providerName: meta.name, api, reward: DAILY_REWARD }),
    },
    provider: { id: PROVIDER, models: modelsHookOf({ api: MODEL_BASE, models: modelsTable }) },
  }
}