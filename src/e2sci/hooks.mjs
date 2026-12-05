import { randomUUID } from "node:crypto"
import { browserLogin } from "./browser-login.mjs"
import { fetchUserInfo, readCredential } from "./account.mjs"
import { configureProvider } from "../hooks/config.mjs"
import { API_BASE, AGENT_BASE, LOGIN_URL, MODEL_ID, modelsTable, PROVIDER, PROVIDER_NAME, PROVIDER_WEBSITE, WEB_BASE } from "./context.mjs"

function errorResponse(status, code, message) {
  return new Response(JSON.stringify({ error: { type: "upstream_error", code, message } }), {
    status,
    headers: { "content-type": "application/json" },
  })
}

export function configHook() {
  return async (providerConfig) => {
    configureProvider(providerConfig, {
      id: PROVIDER,
      name: PROVIDER_NAME,
      website: PROVIDER_WEBSITE,
      api: API_BASE,
      models: modelsTable(),
    })
  }
}

export function modelsHook() {
  return async () => {
    const entries = {}
    for (const [id, model] of Object.entries(modelsTable())) {
      entries[id] = {
        id,
        name: model.name,
        apiId: id,
        api: { id, url: API_BASE, npm: "@ai-sdk/openai-compatible" },
        status: "active",
        capabilities: {
          reasoning: model.reasoning,
          attachment: model.attachment,
          toolcall: model.tool_call,
          input: { text: true, image: true, audio: false, video: false, pdf: false },
          output: { text: true },
        },
        limit: model.limit,
      }
    }
    return entries
  }
}

async function verifyToken(token, { signal } = {}) {
  const result = await fetchUserInfo({ accessToken: token }, { signal })
  if (!result.ok) return { ok: false, retryable: result.reason !== "auth", message: result.error }
  return { ok: true, account: result.data, metadata: { userId: String(result.data.id ?? ""), email: String(result.data.email ?? "") } }
}

export function methodsHook() {
  return [
    {
      type: "oauth",
      label: "浏览器登录",
      authorize: async () => ({
        url: LOGIN_URL,
        method: "auto",
        opened: true,
        instructions: `在弹出的浏览器里登录 ${PROVIDER_NAME}。登录成功后窗口会自动关闭。`,
        async callback(_value, { signal } = {}) {
          const result = await browserLogin({ url: LOGIN_URL, verifyToken, signal })
          if (result.type !== "success") return { type: "failed", error: result.error }
          return {
            type: "success",
            access: result.access,
            accountId: String(result.metadata?.email || result.metadata?.userId || PROVIDER_NAME),
            metadata: result.metadata,
          }
        },
      }),
    },
  ]
}

export function usageHook() {
  return async (getAuth) => {
    const credential = readCredential(await getAuth())
    if (!credential.accessToken) return { error: `未登录 ${PROVIDER_NAME}` }
    const result = await fetchUserInfo(credential)
    if (!result.ok) return { error: result.error }
    const data = result.data
    const remaining = Number(data.remaining_points ?? 0)
    const total = Math.max(1, Number(data.available_points ?? remaining))
    const used = Math.min(100, Math.max(0, ((total - remaining) / total) * 100))
    return {
      plan: data.is_vip ? "VIP" : "免费",
      user: String(data.email || data.name || ""),
      windows: [{ name: "积分", used, limit: total, amount: Math.max(0, total - remaining), unit: "积分", display: `剩余 ${remaining} 积分` }],
    }
  }
}

function parseEvents(text) {
  let content = ""
  let reasoning = ""
  let snapshot = ""
  let error = null
  for (const line of text.split("\n")) {
    if (!line.startsWith("data:")) continue
    const payload = line.slice(5).trim()
    if (!payload || payload === "[DONE]") continue
    let event
    try {
      event = JSON.parse(payload)
    } catch {
      continue
    }
    if (event.type === "llm_message") {
      if (typeof event.content === "string") content = event.content
      if (typeof event.thinking_content === "string") reasoning = event.thinking_content
    }
    if (event.type === "turn_snapshot" && typeof event.content === "string") snapshot = event.content
    if (event.type === "error" || event.type === "failed") error = event
  }
  return { content: snapshot || content, reasoning, error }
}

function openAiPayload(model, content, reasoning) {
  const message = { role: "assistant", content }
  if (reasoning) message.reasoning_content = reasoning
  return { model, choices: [{ index: 0, message, finish_reason: "stop" }] }
}

function extractPromptAndImages(messages) {
  const texts = []
  const images = []
  for (const message of messages) {
    if (message?.role !== "user") continue
    if (typeof message.content === "string") {
      texts.push(message.content)
      continue
    }
    if (!Array.isArray(message.content)) continue
    for (const part of message.content) {
      if (part?.type === "text" && typeof part.text === "string") texts.push(part.text)
      if (part?.type === "image_url") {
        const url = typeof part.image_url === "string" ? part.image_url : part.image_url?.url
        if (url) images.push(String(url))
      }
    }
  }
  return { prompt: texts.join("\n").trim(), images }
}

function imageBuffer(url) {
  if (url.startsWith("data:")) {
    const match = /^data:([^;,]+)?(;base64)?,(.*)$/s.exec(url)
    if (!match) return null
    return match[2] ? Buffer.from(match[3] ?? "", "base64") : Buffer.from(decodeURIComponent(match[3] ?? ""), "utf8")
  }
  return null
}

async function uploadImages({ credential, sessionId, images, signal }) {
  const uploads = images.map(async (url, index) => {
    const buffer = imageBuffer(url)
    if (!buffer) return null
    const form = new FormData()
    form.append("uid", credential.userId)
    form.append("access_token", credential.accessToken)
    form.append("files", new Blob([buffer], { type: "image/png" }), `image-${index}.png`)
    const response = await fetch(`${AGENT_BASE}/sessions/${encodeURIComponent(sessionId)}/files`, {
      method: "POST",
      body: form,
      signal,
    })
    const text = await response.text()
    let payload = null
    try {
      payload = JSON.parse(text)
    } catch {}
    const fileId = payload?.data?.files?.[0]?.file_id
    if (!fileId) throw new Error(`图片上传失败：${text.slice(0, 200)}`)
    return fileId
  })
  return (await Promise.all(uploads)).filter(Boolean)
}

const encoder = new TextEncoder()

function sseChunk(model, delta, finishReason = null) {
  return `data: ${JSON.stringify({ model, choices: [{ index: 0, delta, finish_reason: finishReason }] })}\n\n`
}

function streamEvents(eventsResponse, model, signal) {
  const reader = eventsResponse.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ""
  let contentSent = false
  let reasoningSent = false
  let finished = false
  return new Response(new ReadableStream({
    async start(controller) {
      const send = (delta, finishReason = null) => {
        if (finished) return
        controller.enqueue(encoder.encode(sseChunk(model, delta, finishReason)))
      }
      const finish = () => {
        if (finished) return
        send({}, "stop")
        finished = true
        controller.enqueue(encoder.encode("data: [DONE]\n\n"))
        controller.close()
      }
      try {
        for (;;) {
          const { value, done } = await reader.read()
          if (done) break
          buffer += decoder.decode(value, { stream: true })
          let index
          while ((index = buffer.indexOf("\n")) >= 0) {
            const line = buffer.slice(0, index).replace(/\r$/, "")
            buffer = buffer.slice(index + 1)
            if (!line.startsWith("data:")) continue
            const payload = line.slice(5).trim()
            if (!payload || payload === "[DONE]") continue
            let event
            try { event = JSON.parse(payload) } catch { continue }
            if (event.type === "llm_thinking_token" && typeof event.content === "string") {
              reasoningSent = true
              send({ reasoning_content: event.content })
            } else if (event.type === "llm_token" && typeof event.content === "string") {
              contentSent = true
              send({ content: event.content })
            } else if (event.type === "llm_message") {
              if (!reasoningSent && typeof event.thinking_content === "string" && event.thinking_content) {
                reasoningSent = true
                send({ reasoning_content: event.thinking_content })
              }
              if (!contentSent && typeof event.content === "string" && event.content) {
                contentSent = true
                send({ content: event.content })
              }
            } else if (event.type === "final_response" && !contentSent && typeof event.content === "string") {
              contentSent = true
              send({ content: event.content })
            } else if (event.type === "error" || event.type === "failed") {
              send({ content: `\n[${PROVIDER_NAME} 错误] ${String(event.message ?? event.msg ?? "任务失败")}` })
              finish()
            } else if (event.type === "done") {
              finish()
            }
          }
        }
        finish()
      } catch (error) {
        if (signal?.aborted) {
          try { controller.error(error) } catch {}
          return
        }
        try {
          send({ content: `\n[${PROVIDER_NAME} 错误] ${String(error?.message ?? error)}` })
          finish()
        } catch {}
      } finally {
        try { reader.releaseLock() } catch {}
      }
    },
    cancel() { reader.cancel().catch(() => {}) },
  }), { status: 200, headers: { "content-type": "text/event-stream; charset=utf-8" } })
}

export function loaderHook() {
  return async (getAuth) => {
    const credential = readCredential(await getAuth())
    if (!credential.accessToken || !credential.userId) return {}
    return {
      baseURL: API_BASE,
      apiKey: "placeholder",
      fetch: async (input, init) => {
        const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url
        if (!/\/chat\/completions\b/.test(url)) return fetch(input, init)
        let body = null
        try {
          body = JSON.parse(typeof init?.body === "string" ? init.body : new TextDecoder().decode(init?.body))
        } catch {
          return errorResponse(400, "invalid_request", "请求体不是合法 JSON")
        }
        const messages = Array.isArray(body?.messages) ? body.messages : []
        const { prompt, images } = extractPromptAndImages(messages)
        if (!prompt && images.length === 0) return errorResponse(400, "empty_message", "messages 里没有用户消息")

        const sessionForm = new URLSearchParams({
          uid: credential.userId,
          access_token: credential.accessToken,
          title: (prompt || "图片").slice(0, 30),
          selected_items: "[]",
        })
        const sessionResponse = await fetch(`${AGENT_BASE}/sessions`, {
          method: "POST",
          body: sessionForm,
          signal: init?.signal,
        })
        const sessionText = await sessionResponse.text()
        let sessionPayload = null
        try {
          sessionPayload = JSON.parse(sessionText)
        } catch {}
        const sessionId = sessionPayload?.data?.session_id
        if (!sessionResponse.ok || !sessionId) {
          return errorResponse(502, "e2sci_session_failed", `${PROVIDER_NAME} 创建会话失败：${sessionText.slice(0, 300)}`)
        }

        let fileIds = []
        if (images.length > 0) {
          try {
            fileIds = await uploadImages({ credential, sessionId, images, signal: init?.signal })
          } catch (error) {
            return errorResponse(502, "image_upload_failed", String(error?.message ?? error))
          }
        }

        const turnForm = new URLSearchParams({
          uid: credential.userId,
          access_token: credential.accessToken,
          message: prompt || "请分析这张图片",
          idempotency_key: randomUUID(),
          reasoning_effort: ["low", "high", "max"].includes(body.reasoning_effort) ? body.reasoning_effort : "max",
        })
        if (fileIds.length > 0) turnForm.set("input_file_ids", JSON.stringify(fileIds))
        const turnResponse = await fetch(`${AGENT_BASE}/v1/sessions/${encodeURIComponent(sessionId)}/turns`, {
          method: "POST",
          body: turnForm,
          signal: init?.signal,
        })
        const turnText = await turnResponse.text()
        let turnPayload = null
        try {
          turnPayload = JSON.parse(turnText)
        } catch {}
        const turn = turnPayload?.data
        if (!turnResponse.ok || !turn?.events_url) {
          return errorResponse(turnResponse.status === 401 ? 401 : 502, "e2sci_failed", `${PROVIDER_NAME} 创建任务失败：${turnText.slice(0, 300)}`)
        }
        const eventsUrl = String(turn.events_url).startsWith("http") ? turn.events_url : `${WEB_BASE}${turn.events_url}`
        const eventsResponse = await fetch(`${eventsUrl}?uid=${encodeURIComponent(credential.userId)}&access_token=${encodeURIComponent(credential.accessToken)}`, {
          headers: { accept: "text/event-stream" },
          signal: init?.signal,
        })
        if (!eventsResponse.ok) {
          const text = await eventsResponse.text().catch(() => "")
          return errorResponse(502, "e2sci_events_failed", `${PROVIDER_NAME} 事件流失败：HTTP ${eventsResponse.status}${text ? ` ${text.slice(0, 200)}` : ""}`)
        }
        const model = String(body.model || MODEL_ID)
        if (body.stream === true && eventsResponse.body) return streamEvents(eventsResponse, model, init?.signal)
        const eventsText = await eventsResponse.text()
        const result = parseEvents(eventsText)
        if (result.error) {
          return errorResponse(502, "e2sci_error", String(result.error.message ?? result.error.msg ?? `${PROVIDER_NAME} 任务失败`))
        }
        if (body.stream === true) {
          const frames = []
          if (result.reasoning) frames.push(`data: ${JSON.stringify({ model, choices: [{ index: 0, delta: { reasoning_content: result.reasoning } }] })}\n\n`)
          frames.push(`data: ${JSON.stringify({ model, choices: [{ index: 0, delta: { content: result.content }, finish_reason: "stop" }] })}\n\n`)
          frames.push("data: [DONE]\n\n")
          return new Response(frames.join(""), { status: 200, headers: { "content-type": "text/event-stream; charset=utf-8" } })
        }
        return new Response(JSON.stringify(openAiPayload(model, result.content, result.reasoning)), {
          status: 200,
          headers: { "content-type": "application/json" },
        })
      },
    }
  }
}