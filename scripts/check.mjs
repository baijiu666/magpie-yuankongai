import { execFileSync } from "node:child_process"
import { readdirSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"
import { ChatExcelAuthPlugin, E2SciAuthPlugin } from "../index.mjs"

const ROOT = new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")
const REQUIRED = [
  "index.mjs",
  "package.json",
  "README.md",
  "CHANGELOG.md",
  "src/manifest.mjs",
  "src/http.mjs",
  "src/models.mjs",
  "src/account.mjs",
  "src/browser-login.mjs",
  "src/credential-pool.mjs",
  "src/hooks.mjs",
  "src/chatexcel/context.mjs",
  "src/chatexcel/index.mjs",
  "src/chatexcel/loader.mjs",
  "src/chatexcel/methods.mjs",
  "src/chatexcel/local-import.mjs",
  "src/e2sci/context.mjs",
  "src/e2sci/index.mjs",
  "src/e2sci/loader.mjs",
  "src/e2sci/methods.mjs",
]

const failures = []

for (const file of REQUIRED) {
  try {
    if (!statSync(join(ROOT, file)).isFile()) failures.push(`缺文件：${file}`)
  } catch {
    failures.push(`缺文件：${file}`)
  }
}

function walk(directory) {
  const files = []
  for (const name of readdirSync(directory)) {
    if (name === "node_modules" || name === ".git") continue
    const path = join(directory, name)
    if (statSync(path).isDirectory()) files.push(...walk(path))
    else if (name.endsWith(".mjs")) files.push(path)
  }
  return files
}

for (const file of walk(ROOT)) {
  try {
    execFileSync(process.execPath, ["--check", file], { stdio: "pipe" })
  } catch (error) {
    failures.push(`语法错误：${file}\n${error.stderr?.toString() || error.message}`)
  }
}

const manifest = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")).magpie
const chatexcel = await ChatExcelAuthPlugin()
const e2sci = await E2SciAuthPlugin()
if (chatexcel.auth.provider !== "chatexcel") failures.push("ChatExcel provider id 不符")
if (e2sci.auth.provider !== "e2sci") failures.push("E2Sci provider id 不符")
if (!chatexcel.auth.icon || !e2sci.auth.icon) failures.push("provider 图标缺失")
if (chatexcel.auth.maxConcurrency !== manifest.providers?.chatexcel?.maxConcurrency) failures.push("ChatExcel 并发与清单不一致")
if (e2sci.auth.maxConcurrency !== manifest.providers?.e2sci?.maxConcurrency) failures.push("E2Sci 并发与清单不一致")
if (Object.keys(await chatexcel.provider.models()).length !== 1) failures.push("ChatExcel 模型数量不是 1")
if (Object.keys(await e2sci.provider.models()).length !== 1) failures.push("E2Sci 模型数量不是 1")

for (const id of ["chatexcel", "e2sci"]) {
  const provider = manifest.providers?.[id]
  if (!provider) failures.push(`package.json 缺少 magpie.providers.${id}`)
  else if (!provider.icon) failures.push(`provider ${id} 缺 icon`)
  else if (!(Number(provider.dailyRewardCredits) > 0)) failures.push(`provider ${id} 缺 dailyRewardCredits`)
}

const secretPatterns = [/eyJhbGciOi[A-Za-z0-9_-]{20,}/, /access_token["'\s:=]+[A-Za-z0-9._~-]{32,}/]
for (const file of walk(ROOT)) {
  if (file.includes(`${join(ROOT, "tests")}`)) continue
  const text = readFileSync(file, "utf8")
  for (const pattern of secretPatterns) {
    if (pattern.test(text)) failures.push(`疑似凭据：${file}`)
  }
}

if (failures.length > 0) {
  for (const failure of failures) console.error(`✖ ${failure}`)
  process.exit(1)
}
console.log(`✓ ${REQUIRED.length} 个文件、${walk(ROOT).length} 个模块、2 个渠道`)