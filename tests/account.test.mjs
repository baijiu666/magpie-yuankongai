import test from "node:test"
import assert from "node:assert/strict"
import { createPointsApi } from "../src/account.mjs"

const credential = { accessToken: "token-1", userId: "42", email: "a@b.com" }

test("multipart 渠道表单带 uid、语言与客户端类型", async () => {
  let seen = null
  const api = createPointsApi({
    webBase: "https://x.test",
    userInfoPath: "/u",
    claimPath: "/c",
    multipart: true,
    fields: { language: "zh_CN", client_type: "pc_client" },
  })
  const result = await api.fetchUserInfo(credential, {
    fetchImpl: async (url, init) => {
      seen = { url, body: init.body }
      return new Response(JSON.stringify({ code: 0, data: { id: 42, email: "a@b.com" } }))
    },
  })
  assert.equal(result.ok, true)
  assert.equal(seen.url, "https://x.test/u")
  assert.ok(seen.body instanceof FormData)
  assert.equal(seen.body.get("access_token"), "token-1")
  assert.equal(seen.body.get("uid"), "42")
  assert.equal(seen.body.get("language"), "zh_CN")
  assert.equal(seen.body.get("client_type"), "pc_client")
})

test("urlencoded 渠道只带 access_token", async () => {
  let seen = null
  const api = createPointsApi({ webBase: "https://x.test", userInfoPath: "/u", claimPath: "/c" })
  await api.fetchUserInfo(credential, {
    fetchImpl: async (url, init) => {
      seen = { url, body: init.body }
      return new Response(JSON.stringify({ code: 0, data: { id: 42 } }))
    },
  })
  assert.ok(seen.body instanceof URLSearchParams)
  assert.equal(seen.body.get("access_token"), "token-1")
  assert.equal(seen.body.has("uid"), false)
})

test("10005 与 401 都归为登录失效", async () => {
  const api = createPointsApi({ webBase: "https://x.test", userInfoPath: "/u", claimPath: "/c" })
  const codeResult = await api.fetchUserInfo(credential, {
    fetchImpl: async () => new Response(JSON.stringify({ code: 10005, message: "登录态无效" })),
  })
  assert.deepEqual([codeResult.ok, codeResult.reason], [false, "auth"])
  const httpResult = await api.fetchUserInfo(credential, {
    fetchImpl: async () => new Response("no", { status: 401 }),
  })
  assert.equal(httpResult.reason, "auth")
})

test("非 JSON 与业务错误都返回原因", async () => {
  const api = createPointsApi({ webBase: "https://x.test", userInfoPath: "/u", claimPath: "/c" })
  const invalid = await api.fetchUserInfo(credential, {
    fetchImpl: async () => new Response("<html>bad</html>"),
  })
  assert.equal(invalid.ok, false)
  assert.equal(invalid.reason, "invalid")
  const failed = await api.fetchUserInfo(credential, {
    fetchImpl: async () => new Response(JSON.stringify({ code: 500, message: "服务异常" })),
  })
  assert.deepEqual([failed.ok, failed.reason, failed.error], [false, "http", "服务异常"])
})

test("签到区分成功、已领取与登录失效", async () => {
  const api = createPointsApi({ webBase: "https://x.test", userInfoPath: "/u", claimPath: "/c" })
  const claimed = await api.claimDailyReward(credential, {
    fetchImpl: async () => new Response(JSON.stringify({ code: 0 })),
  })
  assert.deepEqual(claimed, { ok: true, already: false, data: null })
  const already = await api.claimDailyReward(credential, {
    fetchImpl: async () => new Response(JSON.stringify({ code: 4000, msg: "今日已领取" })),
  })
  assert.deepEqual(already, { ok: true, already: true, message: "今日已领取" })
  const expired = await api.claimDailyReward(credential, {
    fetchImpl: async () => new Response("expired", { status: 401 }),
  })
  assert.equal(expired.ok, false)
  assert.equal(expired.signIn, "expired")
})