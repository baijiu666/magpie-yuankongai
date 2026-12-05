import test from "node:test"
import assert from "node:assert/strict"
import { modelsTable as chatExcelModels } from "../src/chatexcel/context.mjs"
import { modelsTable as e2sciModels } from "../src/e2sci/context.mjs"
import { modelEntries } from "../src/models.mjs"

test("ChatExcel 模型声明文本、推理与工具", () => {
  const models = chatExcelModels()
  assert.deepEqual(Object.keys(models), ["deepseek-v4.1-flash"])
  const model = models["deepseek-v4.1-flash"]
  assert.deepEqual(model.limit, { context: 1_048_566, output: 65_536 })
  assert.deepEqual(model.modalities.input, ["text"])
  assert.equal(model.attachment, false)
  assert.equal(model.reasoning, true)
  assert.equal(model.tool_call, true)
})

test("E2Sci 模型声明图片输入且不带工具", () => {
  const models = e2sciModels()
  assert.deepEqual(Object.keys(models), ["deepseek-v4-flash-0731"])
  const model = models["deepseek-v4-flash-0731"]
  assert.deepEqual(model.limit, { context: 1_000_000, output: 65_536 })
  assert.deepEqual(model.modalities.input, ["text", "image"])
  assert.equal(model.attachment, true)
  assert.equal(model.tool_call, false)
})

test("modelEntries 从模型表生成宿主条目", () => {
  const entries = modelEntries(e2sciModels(), "https://www.e2sci.com/api")
  const entry = entries["deepseek-v4-flash-0731"]
  assert.equal(entry.api.url, "https://www.e2sci.com/api")
  assert.equal(entry.api.npm, "@ai-sdk/openai-compatible")
  assert.equal(entry.capabilities.input.image, true)
  assert.equal(entry.capabilities.toolcall, false)
  assert.equal(entry.capabilities.reasoning, true)
})