import { createPointsApi } from "../account.mjs"
import { configHookOf, modelsHookOf, pointsCheckinHookOf, pointsUsageHookOf } from "../hooks.mjs"
import { providerIcon, providerManifest } from "../manifest.mjs"
import { apiSpec, API_BASE, DAILY_REWARD, PROVIDER, modelsTable } from "./context.mjs"
import { loaderHook } from "./loader.mjs"
import { methodsHook } from "./methods.mjs"

export function createE2SciPlugin() {
  const meta = providerManifest(PROVIDER)
  const api = createPointsApi(apiSpec)
  return {
    config: configHookOf({ provider: meta, api: API_BASE, models: modelsTable }),
    auth: {
      provider: PROVIDER,
      icon: providerIcon(PROVIDER),
      maxConcurrency: meta.maxConcurrency,
      methods: methodsHook({ api }),
      loader: loaderHook(),
      usage: pointsUsageHookOf({ providerName: meta.name, api }),
      checkin: pointsCheckinHookOf({ providerName: meta.name, api, reward: DAILY_REWARD }),
    },
    provider: { id: PROVIDER, models: modelsHookOf({ api: API_BASE, models: modelsTable }) },
  }
}