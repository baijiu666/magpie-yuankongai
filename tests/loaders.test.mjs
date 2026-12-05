import test from "node:test"
import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

const configHome = mkdtempSync(join(tmpdir(), "yk-config-"))
mkdirSync(join(configHome, "magpie"), { recursive: true })
writeFileSync(join(configHome, "magpie", "plugin-auth.json"), JSON.stringify({
  chatexcel: { access: "token-backup-1" },
  "chatexcel#2": { access: "token-backup-2", metadata: { userId: "2" } },
}))
process.env.XDG_CONFIG_HOME = configHome

const { loaderHook: chatExcelLoader } = await import("../src/chatexcel/loader.mjs")
const { loaderHook: e2sciLoader } = await import("../src/e2sci/loader.mjs")

test.after(() => rmSync(configHome, { recursive: true, force: true }))

function sseResponse(frames) {
  const body = frames.map((frame) => (typeof frame === "string" ? frame : `data: ${JSON.stringify(frame)}`)).join("\n\n") + "\n\n"
  return new Response(body, { headers: { "content-type": "text/event-stream" } })
}

function jsonResponse(value) {
  return new Response(JSON.stringify(value), { headers: { "content-type": "application/json" } })
}

function stubFetch(impl) {
  const original = globalThis.fetch
  globalThis.fetch = impl
  return () => {
    globalThis.fetch = original
  }
}

const chatExcelAuth = async () => ({ access: "token-current", metadata: { userId: "1", email: "a@b.com" } })
const e2sciAuth = async () => ({ access: "e2-token", metadata: { userId: "9", email: "x@y.z" } })
const chatExcelUrl = "https://models.chatexcel.com/v1/chat/completions"
const e2sciUrl = "https://www.e2sci.com/api/chat/completions"

test("ChatExcel 非流式请求聚合上游 SSE", async () => {
  const loader = await chatExcelLoader()(chatExcelAuth)
  const restore = stubFetch(async (url, init) => {
    assert.equal(String(url), chatExcelUrl)
    assert.equal(JSON.parse(init.body).stream, true)
    return sseResponse([
      { model: "m", choices: [{ delta: { content: "你" } }] },
      { choices: [{ delta: { content: "好" } }] },
      { choices: [{ delta: {}, finish_reason: "stop" }] },
    ])
  })
  try {
    const response = await loader.fetch(chatExcelUrl, {
      method: "POST",
      headers: {},
      body: JSON.stringify({ model: "m", stream: false, messages: [{ role: "user", content: "hi" }] }),
    })
    const payload = await response.json()
    assert.equal(payload.model, "m")
    assert.equal(payload.choices[0].message.content, "你好")
    assert.equal(payload.choices[0].finish_reason, "stop")
  } finally {
    restore()
  }
})

test("ChatExcel 流式请求直接返回上游流", async () => {
  const loader = await chatExcelLoader()(chatExcelAuth)
  const restore = stubFetch(async () => sseResponse([{ choices: [{ delta: { content: "流" } }] }]))
  try {
    const response = await loader.fetch(chatExcelUrl, {
      method: "POST",
      headers: {},
      body: JSON.stringify({ model: "m", stream: true, messages: [{ role: "user", content: "hi" }] }),
    })
    assert.match(await response.text(), /"content":"流"/)
  } finally {
    restore()
  }
})

test("ChatExcel 非配额错误帧返回 502", async () => {
  const loader = await chatExcelLoader()(chatExcelAuth)
  const restore = stubFetch(async () => sseResponse([{ error: { message: "模型不可用" } }]))
  try {
    const response = await loader.fetch(chatExcelUrl, {
      method: "POST",
      headers: {},
      body: JSON.stringify({ model: "m", stream: false, messages: [{ role: "user", content: "hi" }] }),
    })
    assert.equal(response.status, 502)
    assert.equal((await response.json()).error.message, "模型不可用")
  } finally {
    restore()
  }
})

test("ChatExcel 积分不足时按账号顺序回退", async () => {
  const loader = await chatExcelLoader()(chatExcelAuth)
  const used = []
  const restore = stubFetch(async (_url, init) => {
    const token = init.headers.get("authorization").replace(/^Bearer /, "")
    used.push(token)
    if (token === "token-backup-2") return sseResponse([{ choices: [{ delta: { content: "回退" } }] }])
    return new Response("insufficient_quota", { status: 402 })
  })
  try {
    const response = await loader.fetch(chatExcelUrl, {
      method: "POST",
      headers: {},
      body: JSON.stringify({ model: "m", stream: false, messages: [{ role: "user", content: "hi" }] }),
    })
    assert.equal((await response.json()).choices[0].message.content, "回退")
    assert.deepEqual(used, ["token-current", "token-backup-1", "token-backup-2"])
  } finally {
    restore()
  }
})

function e2sciStub(events, requests) {
  return async (url, init = {}) => {
    requests.push({ url: String(url), init })
    if (String(url).endsWith("/agent/sessions")) return jsonResponse({ code: 0, data: { session_id: "s1" } })
    if (String(url).includes("/turns")) return jsonResponse({ code: 0, data: { events_url: "/agent/v1/generations/g1/events" } })
    if (String(url).includes("/files")) return jsonResponse({ code: 0, data: { files: [{ file_id: "f1" }] } })
    if (String(url).includes("/events")) return new Response(events, { headers: { "content-type": "text/event-stream" } })
    throw new Error(`unexpected ${url}`)
  }
}

test("E2Sci 非流式把 llm_message 转成 OpenAI completion", async () => {
  const loader = await e2sciLoader()(e2sciAuth)
  const requests = []
  const events = 'data: {"type":"llm_message","content":"完整","thinking_content":"推理"}\n\ndata: {"type":"done"}\n\n'
  const restore = stubFetch(e2sciStub(events, requests))
  try {
    const response = await loader.fetch(e2sciUrl, {
      method: "POST",
      body: JSON.stringify({ model: "m", messages: [{ role: "user", content: "你好" }] }),
    })
    const payload = await response.json()
    assert.equal(payload.choices[0].message.content, "完整")
    assert.equal(payload.choices[0].message.reasoning_content, "推理")
    const turn = requests.find((item) => item.url.includes("/turns"))
    assert.equal(turn.init.body.get("reasoning_effort"), "max")
  } finally {
    restore()
  }
})

test("E2Sci 流式逐帧转发思考与正文", async () => {
  const loader = await e2sciLoader()(e2sciAuth)
  const events = [
    'data: {"type":"llm_thinking_token","content":"想"}',
    'data: {"type":"llm_token","content":"答"}',
    'data: {"type":"done"}',
    "",
  ].join("\n\n")
  const restore = stubFetch(e2sciStub(events, []))
  try {
    const response = await loader.fetch(e2sciUrl, {
      method: "POST",
      body: JSON.stringify({ model: "m", stream: true, messages: [{ role: "user", content: "你好" }] }),
    })
    const text = await response.text()
    assert.match(text, /"reasoning_content":"想"/)
    assert.match(text, /"content":"答"/)
    assert.match(text, /\[DONE\]/)
  } finally {
    restore()
  }
})

test("E2Sci 流式在只有 turn_snapshot 时不丢正文", async () => {
  const loader = await e2sciLoader()(e2sciAuth)
  const events = 'data: {"type":"turn_snapshot","content":"快照"}\n\ndata: {"type":"done"}\n\n'
  const restore = stubFetch(e2sciStub(events, []))
  try {
    const response = await loader.fetch(e2sciUrl, {
      method: "POST",
      body: JSON.stringify({ model: "m", stream: true, messages: [{ role: "user", content: "你好" }] }),
    })
    assert.match(await response.text(), /"content":"快照"/)
  } finally {
    restore()
  }
})

test("E2Sci 图片先上传再随 turn 提交", async () => {
  const loader = await e2sciLoader()(e2sciAuth)
  const requests = []
  const events = 'data: {"type":"llm_token","content":"看见了"}\n\ndata: {"type":"done"}\n\n'
  const restore = stubFetch(e2sciStub(events, requests))
  try {
    const response = await loader.fetch(e2sciUrl, {
      method: "POST",
      body: JSON.stringify({
        model: "m",
        stream: true,
        messages: [{
          role: "user",
          content: [
            { type: "text", text: "看图" },
            { type: "image_url", image_url: { url: "data:image/png;base64,AAAA" } },
          ],
        }],
      }),
    })
    assert.match(await response.text(), /看见了/)
    const upload = requests.find((item) => item.url.includes("/files"))
    assert.ok(upload)
    const turn = requests.find((item) => item.url.includes("/turns"))
    assert.equal(turn.init.body.get("input_file_ids"), '["f1"]')
    assert.equal(turn.init.body.get("message"), "看图")
  } finally {
    restore()
  }
})