import test from "node:test"
import assert from "node:assert/strict"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { browserCandidates } from "../src/browser-login.mjs"

test("环境变量指定的浏览器排在最前", () => {
  const directory = mkdtempSync(join(tmpdir(), "yk-browser-"))
  try {
    const custom = join(directory, "custom-chrome.exe")
    const chrome = join(directory, "Google", "Chrome", "Application", "chrome.exe")
    writeFileSync(custom, "")
    const candidates = browserCandidates({
      browserEnv: "TEST_BROWSER",
      environment: { TEST_BROWSER: custom, LOCALAPPDATA: directory },
      platformName: "win32",
    })
    assert.equal(candidates[0], custom)
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})

test("不存在的候选会被过滤且结果不重复", () => {
  const candidates = browserCandidates({
    browserEnv: "TEST_BROWSER",
    environment: { TEST_BROWSER: "/nope/chrome", LOCALAPPDATA: "/nope", PROGRAMFILES: "/nope" },
    platformName: "win32",
  })
  assert.deepEqual(candidates, [])
})