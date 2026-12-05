import { spawn } from "node:child_process"
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

const START_TIMEOUT_MS = 30_000
const LOGIN_TIMEOUT_MS = 5 * 60_000
const CDP_TIMEOUT_MS = 10_000

export function browserCandidates({ browserEnv, environment = process.env, platformName = process.platform } = {}) {
  const candidates = []
  if (browserEnv && environment?.[browserEnv]) candidates.push(environment[browserEnv])
  if (platformName === "win32") {
    const roots = [environment.LOCALAPPDATA, environment.PROGRAMFILES, environment["PROGRAMFILES(X86)"]].filter(Boolean)
    for (const root of roots) {
      candidates.push(join(root, "Google", "Chrome", "Application", "chrome.exe"))
      candidates.push(join(root, "Microsoft", "Edge", "Application", "msedge.exe"))
      candidates.push(join(root, "Chromium", "Application", "chrome.exe"))
    }
  } else if (platformName === "darwin") {
    for (const name of ["Google Chrome", "Microsoft Edge", "Chromium"]) {
      candidates.push(`/Applications/${name}.app/Contents/MacOS/${name}`)
    }
  } else {
    candidates.push("/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser", "/usr/bin/microsoft-edge")
  }
  return [...new Set(candidates)].filter((candidate) => existsSync(candidate))
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function readPageValue(port, siteFragment, expression) {
  const response = await fetch(`http://127.0.0.1:${port}/json`)
  if (!response.ok) throw new Error(`CDP /json 返回 HTTP ${response.status}`)
  const targets = await response.json()
  const page =
    targets.find((target) => target.type === "page" && String(target.url).includes(siteFragment)) ||
    targets.find((target) => target.type === "page")
  if (!page) return ""

  const socket = new WebSocket(page.webSocketDebuggerUrl)
  await new Promise((resolve, reject) => {
    socket.addEventListener("open", resolve, { once: true })
    socket.addEventListener("error", () => reject(new Error("CDP WebSocket 连接失败")), { once: true })
  })
  try {
    const message = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("CDP 读取超时")), CDP_TIMEOUT_MS)
      socket.addEventListener("message", (event) => {
        const parsed = JSON.parse(String(event.data))
        if (parsed.id !== 1) return
        clearTimeout(timer)
        resolve(parsed)
      })
      socket.send(JSON.stringify({ id: 1, method: "Runtime.evaluate", params: { expression, returnByValue: true } }))
    })
    return message?.result?.result?.value ?? ""
  } finally {
    socket.close()
  }
}

export async function browserLogin({
  profilePrefix,
  browserEnv,
  loginUrl,
  providerName,
  siteFragment = "",
  readExpression,
  verifyToken = async () => ({ ok: true }),
  signal,
  timeoutMs = LOGIN_TIMEOUT_MS,
  startTimeoutMs = START_TIMEOUT_MS,
  environment = process.env,
  platformName = process.platform,
  executablePath = "",
} = {}) {
  if (!profilePrefix || !loginUrl || !readExpression) throw new TypeError("缺少浏览器登录参数")
  const executable = executablePath || browserCandidates({ browserEnv, environment, platformName })[0]
  if (!executable) {
    const hint = browserEnv ? `装 Chrome / Edge，或设置 ${browserEnv}。` : "装 Chrome / Edge 再试。"
    return { type: "failed", error: `没有找到 Chromium 浏览器。${hint}` }
  }

  const profile = mkdtempSync(join(tmpdir(), profilePrefix))
  const child = spawn(
    executable,
    [
      "--remote-debugging-port=0",
      `--user-data-dir=${profile}`,
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-extensions",
      "--disable-background-networking",
      "--disable-sync",
      "--disable-blink-features=AutomationControlled",
      "--exclude-switches=enable-automation",
      "--no-proxy-server",
      "--lang=zh-CN",
      loginUrl,
    ],
    { stdio: "ignore", windowsHide: false },
  )

  const close = async () => {
    if (platformName === "win32" && child.pid) {
      try {
        spawn("taskkill", ["/pid", String(child.pid), "/t", "/f"], { stdio: "ignore", windowsHide: true })
      } catch {}
    }
    try {
      child.kill()
    } catch {}
    await sleep(300)
    try {
      rmSync(profile, { recursive: true, force: true })
    } catch {}
  }

  try {
    const portFile = join(profile, "DevToolsActivePort")
    const startDeadline = Date.now() + startTimeoutMs
    let port = 0
    while (Date.now() < startDeadline) {
      if (signal?.aborted) return { type: "failed", error: "登录已取消" }
      if (existsSync(portFile)) {
        const value = Number(readFileSync(portFile, "utf8").split(/\r?\n/)[0])
        if (Number.isFinite(value) && value > 0) {
          port = value
          break
        }
      }
      await sleep(200)
    }
    if (!port) return { type: "failed", error: "浏览器没有打开调试端口。换一个 Chromium 浏览器再试。" }

    const deadline = Date.now() + timeoutMs
    const rejected = new Set()
    let lastError = ""
    while (Date.now() < deadline) {
      if (signal?.aborted) return { type: "failed", error: "登录已取消" }
      try {
        const raw = await readPageValue(port, siteFragment, readExpression)
        if (raw) {
          const stored = JSON.parse(raw)
          const token = String(stored.token ?? "").trim()
          if (token && !rejected.has(token)) {
            const verification = await verifyToken(token, { signal, storage: stored })
            if (verification?.ok) {
              return { type: "success", access: token, account: verification.account, metadata: verification.metadata ?? {} }
            }
            if (verification?.retryable) lastError = String(verification.message ?? "校验暂时失败")
            else rejected.add(token)
          }
        }
      } catch (error) {
        lastError = String(error?.message ?? error)
      }
      await sleep(1000)
    }
    return { type: "failed", error: lastError || `等待登录超时，请在浏览器里完成 ${providerName} 登录。` }
  } finally {
    await close()
  }
}