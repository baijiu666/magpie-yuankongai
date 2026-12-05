import { readFileSync } from "node:fs"

const packageManifest = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"))
const pluginManifest = packageManifest.magpie ?? {}

export function providerManifest(id) {
  const provider = pluginManifest.providers?.[id]
  if (!provider) throw new Error(`package.json 缺少 magpie.providers.${id}`)
  return provider
}

export function providerIcon(id) {
  const icon = providerManifest(id).icon
  if (!icon) throw new Error(`package.json 缺少 magpie.providers.${id}.icon`)
  return icon
}