import { readCredential } from "../account.mjs"
import { errorResponse, parseJsonText, readJsonBody, ssePayloadsOfText } from "../http.mjs"
import { noteCandidateQuota, noteCandidateSuccess, orderedCandidates } from "../credential-pool.mjs"
import { MODEL_BASE, PROVIDER, PROVIDER_NAME } from "./context.mjs"

function completionOfSse(text) {
  const content = []
  const reasoning = []
  let model = ""
  let finishReason = ""
  let usage = null
  for (const payload of ssePayloadsOfText(text)) {
    const parsed = parseJsonText(payload)
    if (!parsed) continue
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
    const current = readCredential(await getAuth())
    if (!current.accessToken) return {}

    return {
      baseURL: MODEL_BASE,
      apiKey: "placeholder",
      fetch: async (input, init) => {
        const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url
        if (!/\/chat\/completions\b/.test(url)) return fetch(input, init)

        const parsed = readJsonBody(init)
        if (!parsed) return errorResponse(400, "invalid_request", "请求体不是合法 JSON")
        const wantsStream = parsed.stream === true
        const body = JSON.stringify({ ...parsed, stream: true })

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

          const completion = completionOfSse(await upstream.text())
          if (completion.error) {
            const message = String(completion.error.message ?? completion.error)
            if (/quota|积分不足/i.test(message)) {
              lastQuotaText = message
              noteCandidateQuota(candidate.accessToken)
              continue
            }
            return errorResponse(502, "upstream_error", message)
          }
          noteCandidateSuccess(PROVIDER, candidate.accessToken)
          return new Response(JSON.stringify(completion), {
            status: 200,
            headers: { "content-type": "application/json" },
          })
        }
        return errorResponse(
          402,
          "quota_exceeded",
          `${PROVIDER_NAME} 积分不足，已尝试 ${candidates.length} 个账号。${lastQuotaText.slice(0, 120)}`,
        )
      },
    }
  }
}