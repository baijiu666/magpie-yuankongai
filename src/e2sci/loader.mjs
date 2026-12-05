import { randomUUID } from "node:crypto"
import { readCredential } from "../account.mjs"
import { errorResponse, jsonResponse, parseJsonText, readJsonBody, ssePayloads, ssePayloadsOfText } from "../http.mjs"
import { AGENT_BASE, API_BASE, MODEL_ID, PROVIDER_NAME, WEB_BASE } from "./context.mjs"

const EFFORTS = new Set(["low", "high", "max"])
const encoder = new TextEncoder()

function parseEvents(text) {
  let content = ""
  let reasoning = ""
  let snapshot = ""
  let error = null
  for (const payload of ssePayloadsOfText(text)) {
    const event = parseJsonText(payload)
    if (!event) continue
    if (event.type === "llm_message") {
      if (typeof event.content === "string") content = event.content
      if (typeof event.thinking_content === "string") reasoning = event.thinking_content
    }
    if (event.type === "turn_snapshot" && typeof event.content === "string") snapshot = event.content
    if (event.type === "error" || event.type === "failed") error = event
  }
  return { content: snapshot || content, reasoning, error }
}

function sseChunk(model, delta, finishReason = null) {
  return `data: ${JSON.stringify({ model, choices: [{ index: 0, delta, finish_reason: finishReason }] })}\n\n`
}

function sseFrames(model, result) {
  const frames = []
  if (result.reasoning) frames.push(sseChunk(model, { reasoning_content: result.reasoning }))
  frames.push(sseChunk(model, { content: result.content }, "stop"))
  frames.push("data: [DONE]\n\n")
  return frames.join("")
}

function openAiPayload(model, result) {
  const message = { role: "assistant", content: result.content }
  if (result.reasoning) message.reasoning_content = result.reasoning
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
    const fileId = parseJsonText(text)?.data?.files?.[0]?.file_id
    if (!fileId) throw new Error(`图片上传失败：${text.slice(0, 200)}`)
    return fileId
  })
  return (await Promise.all(uploads)).filter(Boolean)
}

function streamEvents(response, model, signal) {
  const abort = new AbortController()
  let contentSent = false
  let reasoningSent = false
  let finished = false
  return new Response(new ReadableStream({
    async start(controller) {
      const send = (delta, finishReason = null) => {
        if (finished) return
        try {
          controller.enqueue(encoder.encode(sseChunk(model, delta, finishReason)))
        } catch {
          finished = true
        }
      }
      const finish = () => {
        if (finished) return
        send({}, "stop")
        finished = true
        try {
          controller.enqueue(encoder.encode("data: [DONE]\n\n"))
          controller.close()
        } catch {}
      }
      try {
        for await (const payload of ssePayloads(response)) {
          if (abort.signal.aborted || signal?.aborted) return
          const event = parseJsonText(payload)
          if (!event) continue
          if (event.type === "llm_thinking_token" && typeof event.content === "string") {
            reasoningSent = true
            send({ reasoning_content: event.content })
          } else if (event.type === "llm_token" && typeof event.content === "string") {
            contentSent = true
            send({ content: event.content })
          } else if (event.type === "llm_message" || event.type === "turn_snapshot" || event.type === "final_response") {
            if (!reasoningSent && typeof event.thinking_content === "string" && event.thinking_content) {
              reasoningSent = true
              send({ reasoning_content: event.thinking_content })
            }
            if (!contentSent && typeof event.content === "string" && event.content) {
              contentSent = true
              send({ content: event.content })
            }
          } else if (event.type === "error" || event.type === "failed") {
            send({ content: `\n[${PROVIDER_NAME} 错误] ${String(event.message ?? event.msg ?? "任务失败")}` })
            finish()
            break
          } else if (event.type === "done") {
            finish()
            break
          }
        }
        finish()
      } catch (error) {
        if (abort.signal.aborted || signal?.aborted) return
        send({ content: `\n[${PROVIDER_NAME} 错误] ${String(error?.message ?? error)}` })
        finish()
      }
    },
    cancel() {
      abort.abort()
    },
  }), { status: 200, headers: { "content-type": "text/event-stream; charset=utf-8" } })
}

async function createSession({ credential, prompt, signal }) {
  const form = new URLSearchParams({
    uid: credential.userId,
    access_token: credential.accessToken,
    title: (prompt || "图片").slice(0, 30),
    selected_items: "[]",
  })
  const response = await fetch(`${AGENT_BASE}/sessions`, { method: "POST", body: form, signal })
  const text = await response.text().catch(() => "")
  const sessionId = parseJsonText(text)?.data?.session_id
  if (!response.ok || !sessionId) return { error: `${PROVIDER_NAME} 创建会话失败：${text.slice(0, 300)}` }
  return { sessionId }
}

async function createTurn({ credential, sessionId, prompt, fileIds, effort, signal }) {
  const form = new URLSearchParams({
    uid: credential.userId,
    access_token: credential.accessToken,
    message: prompt || "请分析这张图片",
    idempotency_key: randomUUID(),
    reasoning_effort: EFFORTS.has(effort) ? effort : "max",
  })
  if (fileIds.length > 0) form.set("input_file_ids", JSON.stringify(fileIds))
  const response = await fetch(`${AGENT_BASE}/v1/sessions/${encodeURIComponent(sessionId)}/turns`, {
    method: "POST",
    body: form,
    signal,
  })
  const text = await response.text().catch(() => "")
  const turn = parseJsonText(text)?.data
  if (!response.ok || !turn?.events_url) {
    return { status: response.status, error: `${PROVIDER_NAME} 创建任务失败：${text.slice(0, 300)}` }
  }
  const eventsUrl = String(turn.events_url).startsWith("http") ? turn.events_url : `${WEB_BASE}${turn.events_url}`
  return { eventsUrl }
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

        const body = readJsonBody(init)
        if (!body) return errorResponse(400, "invalid_request", "请求体不是合法 JSON")
        const messages = Array.isArray(body.messages) ? body.messages : []
        const { prompt, images } = extractPromptAndImages(messages)
        if (!prompt && images.length === 0) return errorResponse(400, "empty_message", "messages 里没有用户消息")

        const session = await createSession({ credential, prompt, signal: init?.signal })
        if (session.error) return errorResponse(502, "e2sci_session_failed", session.error)

        let fileIds = []
        if (images.length > 0) {
          try {
            fileIds = await uploadImages({ credential, sessionId: session.sessionId, images, signal: init?.signal })
          } catch (error) {
            return errorResponse(502, "image_upload_failed", String(error?.message ?? error))
          }
        }

        const turn = await createTurn({
          credential,
          sessionId: session.sessionId,
          prompt,
          fileIds,
          effort: body.reasoning_effort,
          signal: init?.signal,
        })
        if (turn.error) {
          return errorResponse(turn.status === 401 ? 401 : 502, "e2sci_failed", turn.error)
        }

        const query = `uid=${encodeURIComponent(credential.userId)}&access_token=${encodeURIComponent(credential.accessToken)}`
        const eventsResponse = await fetch(`${turn.eventsUrl}?${query}`, {
          headers: { accept: "text/event-stream" },
          signal: init?.signal,
        })
        if (!eventsResponse.ok) {
          const text = await eventsResponse.text().catch(() => "")
          return errorResponse(502, "e2sci_events_failed", `${PROVIDER_NAME} 事件流失败：HTTP ${eventsResponse.status}${text ? ` ${text.slice(0, 200)}` : ""}`)
        }

        const model = String(body.model || MODEL_ID)
        if (body.stream === true && eventsResponse.body) return streamEvents(eventsResponse, model, init?.signal)

        const result = parseEvents(await eventsResponse.text())
        if (result.error) {
          return errorResponse(502, "e2sci_error", String(result.error.message ?? result.error.msg ?? `${PROVIDER_NAME} 任务失败`))
        }
        if (body.stream === true) {
          return new Response(sseFrames(model, result), {
            status: 200,
            headers: { "content-type": "text/event-stream; charset=utf-8" },
          })
        }
        return jsonResponse(openAiPayload(model, result))
      },
    }
  }
}