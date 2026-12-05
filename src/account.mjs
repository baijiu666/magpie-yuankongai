export function readCredential(auth) {
  const metadata = auth?.metadata ?? {}
  return {
    accessToken: String(auth?.access ?? auth?.key ?? "").trim(),
    userId: String(metadata.userId ?? metadata.id ?? "").trim(),
    email: String(metadata.email ?? "").trim(),
  }
}

function formBodyOf(spec, credential) {
  if (spec.multipart) {
    const form = new FormData()
    form.append("access_token", credential.accessToken)
    if (credential.userId) form.append("uid", credential.userId)
    for (const [key, value] of Object.entries(spec.fields ?? {})) form.append(key, value)
    return form
  }
  const params = new URLSearchParams({ access_token: credential.accessToken })
  for (const [key, value] of Object.entries(spec.fields ?? {})) params.set(key, value)
  return params
}

function payloadOf(response, text, label) {
  const payload = (() => {
    try {
      return JSON.parse(text)
    } catch {
      return null
    }
  })()
  if (payload === null) return { error: `${label}接口返回的不是 JSON：${String(text).slice(0, 120)}` }
  return { response, payload }
}

function authFailure(response, payload) {
  if (response.status === 401 || response.status === 403 || payload?.code === 10005) {
    return { ok: false, reason: "auth", error: String(payload?.message ?? payload?.msg ?? "登录态无效") }
  }
  return null
}

export function createPointsApi({ webBase, userInfoPath, claimPath, multipart = false, fields = {} }) {
  const spec = { multipart, fields }

  return {
    async fetchUserInfo(credential, { fetchImpl = fetch, signal } = {}) {
      const response = await fetchImpl(`${webBase}${userInfoPath}`, {
        method: "POST",
        body: formBodyOf(spec, credential),
        signal,
      })
      if (response.status === 401 || response.status === 403) {
        return { ok: false, reason: "auth", error: "登录态无效" }
      }
      const parsed = payloadOf(response, await response.text(), "用户信息")
      if (parsed.error) return { ok: false, reason: "invalid", error: parsed.error }
      const { payload } = parsed
      const authError = authFailure(response, payload)
      if (authError) return authError
      if (!response.ok || payload?.code !== 0 || !payload?.data) {
        return { ok: false, reason: "http", error: String(payload?.message ?? payload?.msg ?? `HTTP ${response.status}`) }
      }
      return { ok: true, data: payload.data }
    },

    async claimDailyReward(credential, { fetchImpl = fetch, signal } = {}) {
      const response = await fetchImpl(`${webBase}${claimPath}`, {
        method: "POST",
        body: formBodyOf(spec, credential),
        signal,
      })
      if (response.status === 401 || response.status === 403) {
        return { ok: false, error: "登录态无效", signIn: "expired" }
      }
      const parsed = payloadOf(response, await response.text(), "签到")
      if (parsed.error) return { ok: false, error: parsed.error }
      const { payload } = parsed
      const authError = authFailure(response, payload)
      if (authError) return { ok: false, error: authError.error, signIn: "expired" }
      if (payload?.code === 0) return { ok: true, already: false, data: payload.data ?? null }
      if (payload?.code === 4000) return { ok: true, already: true, message: String(payload.msg ?? "今日奖励已领取") }
      return { ok: false, error: String(payload?.msg ?? payload?.message ?? `HTTP ${response.status}`) }
    },
  }
}