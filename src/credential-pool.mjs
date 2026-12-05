import { readFileSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"

const configHome = process.env.XDG_CONFIG_HOME || join(homedir(), ".config")
const STORE_PATH = join(configHome, "magpie", "plugin-auth.json")
const QUOTA_COOLDOWN_MS = 5 * 60_000
const STORE_CACHE_MS = 15_000
const MAX_COOLDOWN_KEYS = 64

let cachedStore = null
let cachedAt = 0

const lastGoodToken = new Map()
const quotaUntil = new Map()

function readStore() {
  const now = Date.now()
  if (cachedStore && now - cachedAt < STORE_CACHE_MS) return cachedStore
  try {
    cachedStore = JSON.parse(readFileSync(STORE_PATH, "utf8"))
  } catch {
    cachedStore = {}
  }
  cachedAt = now
  return cachedStore
}

function credentialCandidates(provider, current) {
  const result = []
  const seen = new Set()
  const add = (entry) => {
    const accessToken = String(entry?.accessToken ?? entry?.access ?? entry?.key ?? "").trim()
    if (!accessToken || seen.has(accessToken)) return
    seen.add(accessToken)
    result.push({
      accessToken,
      userId: String(entry?.userId ?? entry?.metadata?.userId ?? entry?.metadata?.id ?? entry?.uid ?? "").trim(),
      email: String(entry?.email ?? entry?.metadata?.email ?? "").trim(),
    })
  }
  add(current)
  for (const [key, entry] of Object.entries(readStore())) {
    if (key === provider || key.startsWith(`${provider}#`)) add(entry)
  }
  return result
}

export function orderedCandidates(provider, current) {
  const now = Date.now()
  const all = credentialCandidates(provider, current)
  const good = lastGoodToken.get(provider)
  const fresh = all.filter((candidate) => (quotaUntil.get(candidate.accessToken) ?? 0) <= now)
  const pool = fresh.length > 0 ? fresh : all
  if (!good) return pool
  const preferred = pool.find((candidate) => candidate.accessToken === good)
  return preferred ? [preferred, ...pool.filter((candidate) => candidate !== preferred)] : pool
}

export function noteCandidateSuccess(provider, accessToken) {
  lastGoodToken.set(provider, accessToken)
  quotaUntil.delete(accessToken)
}

export function noteCandidateQuota(accessToken) {
  const now = Date.now()
  for (const [token, until] of quotaUntil) if (until <= now) quotaUntil.delete(token)
  if (!quotaUntil.has(accessToken) && quotaUntil.size >= MAX_COOLDOWN_KEYS) {
    quotaUntil.delete(quotaUntil.keys().next().value)
  }
  quotaUntil.set(accessToken, now + QUOTA_COOLDOWN_MS)
}