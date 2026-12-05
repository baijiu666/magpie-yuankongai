import { readCredential } from "../account.mjs"
import { MODEL_BASE, PROVIDER, PROVIDER_NAME } from "../context.mjs"
import { noteCandidateQuota, noteCandidateSuccess, orderedCandidates } from "../credential-pool.mjs"

function errorResponse(status, code, message) {
  return new Response(JSON.stringify({ error: { type: "upstream_error", code, message } }), {
    status,
    headers: { "content-type": "application/json" },
  })
}

function parseSseMessage(text) {
  const content = []
  const reasoning = []
  let model = ""
  let finishReason = ""
  let usage = null
  for (const line of text.split("\n")) {
    if (!line.startsWith("data:")) continue
    const payload = line.slice(5).trim()
    if (!payload || payload === "[DONE]") continue
    let parsed
    try {
      parsed = JSON.parse(payload)
    } catch {
      continue
    }
    if (parsed.error) return { error: parsed.error }
    model ||= parsed.model ?? ""
    const choice = parsed.choices?.[0]
    const delta = choice?.delta ?? {}
    if (typeof delta.content === "string") content.push(delta.content)
    if (typeof delta.reasoning_content === "string") reasoning.push(delta.reasoning_content)
    if (typeof delta.reasoning === "string") reasoning.push(delta.reasoning)
    if (choice?.finish_reason) finishReason = choice.finish_reason
    if (parsed.usage) usage = parsed.usage
  }
  const message = { role: "assistant", content: content.join("") }
  if (reasoning.length > 0) message.reasoning_content = reasoning.join("")
  return {
    model,
    choices: [{ index: 0, message, finish_reason: finishReason || "stop" }],
    ...(usage ? { usage } : {}),
  }
}

function quotaFailure(status, text) {
  return status === 402 || status === 429 || /insufficient_quota|Insufficient quota|积分不足/i.test(text)
}

export function loaderHook() {
  return async (getAuth) => {
    const auth = await getAuth()
    const current = readCredential(auth)
    if (!current.accessToken) return {}

    return {
      baseURL: MODEL_BASE,
      apiKey: "placeholder",
      fetch: async (input, init) => {
        const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url
        if (!/\/chat\/completions\b/.test(url)) return fetch(input, init)

        let wantsStream = false
        let body = init?.body
        if (typeof body === "string" || body instanceof Uint8Array) {
          const text = typeof body === "string" ? body : new TextDecoder().decode(body)
          try {
            const parsed = JSON.parse(text)
            wantsStream = parsed.stream === true
            if (parsed.stream !== true) parsed.stream = true
            body = JSON.stringify(parsed)
          } catch {}
        }

        const candidates = orderedCandidates(PROVIDER, current)
        let lastQuotaText = ""
        for (const candidate of candidates) {
          const headers = new Headers(init?.headers)
          headers.set("authorization", `Bearer ${candidate.accessToken}`)
          if (candidate.userId) headers.set("x-uid", candidate.userId)
          headers.set("content-type", "application/json")
          headers.delete("host")
          headers.delete("content-length")

          const upstream = await fetch(`${MODEL_BASE}/chat/completions`, {
            method: "POST",
            headers,
            body,
            signal: init?.signal,
          })

          if (!upstream.ok) {
            const text = await upstream.text()
            if (quotaFailure(upstream.status, text)) {
              lastQuotaText = text
              noteCandidateQuota(candidate.accessToken)
              continue
            }
            if (upstream.status === 401 || upstream.status === 403) continue
            return errorResponse(upstream.status, "upstream_error", text.slice(0, 400) || `上游 HTTP ${upstream.status}`)
          }

          if (wantsStream) {
            noteCandidateSuccess(PROVIDER, candidate.accessToken)
            return upstream
          }

          const text = await upstream.text()
          const message = parseSseMessage(text)
          if (message?.error && /quota|积分不足/i.test(String(message.error.message ?? ""))) {
            lastQuotaText = String(message.error.message ?? "")
            continue
          }
          noteCandidateSuccess(PROVIDER, candidate.accessToken)
          return new Response(JSON.stringify(message), {
            status: 200,
            headers: { "content-type": "application/json" },
          })
        }
        return errorResponse(402, "quota_exceeded", `${PROVIDER_NAME} 积分不足，已尝试 ${candidates.length} 个账号。${lastQuotaText.slice(0, 120)}`)
      },
    }
  }
}