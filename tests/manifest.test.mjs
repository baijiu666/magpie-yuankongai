import test from "node:test"
import assert from "node:assert/strict"
import { providerIcon, providerManifest } from "../src/manifest.mjs"

test("渠道元数据集中在 package.json", () => {
  for (const id of ["chatexcel", "e2sci"]) {
    const provider = providerManifest(id)
    assert.equal(provider.id, id)
    assert.equal(typeof provider.name, "string")
    assert.ok(provider.name.length > 0)
    assert.match(provider.website, /^https:\/\//)
    assert.ok(provider.maxConcurrency > 0)
    assert.ok(provider.dailyRewardCredits > 0)
    assert.match(providerIcon(id), /^data:image\//)
  }
})