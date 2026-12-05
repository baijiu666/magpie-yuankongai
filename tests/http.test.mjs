import test from "node:test"
import assert from "node:assert/strict"
import { readJsonBody, ssePayloads, ssePayloadsOfText } from "../src/http.mjs"

test("ssePayloadsOfText 只保留 data 正文并跳过 [DONE]", () => {
  const text = [
    ": comment",
    'data: {"a":1}',
    "",
    "data: [DONE]",
    "",
    "data:",
    "",
    'data: {"b":2}',
  ].join("\n")
  assert.deepEqual([...ssePayloadsOfText(text)], ['{"a":1}', '{"b":2}'])
})

test("ssePayloads 跨 chunk 拼回一行数据", async () => {
  const encoder = new TextEncoder()
  const response = new Response(new ReadableStream({
    start(controller) {
      controller.enqueue(encoder.encode('data: {"a":'))
      controller.enqueue(encoder.encode("1}\n\ndata: [DONE]\n\n"))
      controller.close()
    },
  }), { headers: { "content-type": "text/event-stream" } })
  const payloads = []
  for await (const payload of ssePayloads(response)) payloads.push(payload)
  assert.deepEqual(payloads, ['{"a":1}'])
})

test("readJsonBody 接受字符串与字节", () => {
  assert.deepEqual(readJsonBody({ body: '{"a":1}' }), { a: 1 })
  assert.deepEqual(readJsonBody({ body: new TextEncoder().encode('{"b":2}') }), { b: 2 })
  assert.equal(readJsonBody({ body: new Blob(["x"]) }), null)
  assert.equal(readJsonBody({ body: "not json" }), null)
})