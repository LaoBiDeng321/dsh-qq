import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'

const client = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8')
const manifest = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'))

test('bundled QQ config client uses the merged package id and API', () => {
  assert.match(client, /id: "dsh-qq"/)
  assert.match(client, /const API = "\/dsh-qq\/api\/config"/)
  assert.match(client, /"x-requested-with": "dsh-qq"/)
  assert.doesNotMatch(client, /dsh-qq-config/)
  assert.equal(manifest.dsh.client.platform, 'web')
  assert.equal(manifest.exports['./client'], './client.js')
  assert.equal(manifest.files.includes('client.js'), true)
})

test('QQ config page edits sleep wake and carries no legacy explanatory notes', () => {
  assert.match(client, /patch_sleep\("enabled"/)
  assert.match(client, /patch_sleep\("bedBeforeMinutes"/)
  assert.match(client, /patch_sleep\("wakeAfterMinutes"/)
  for (const phrase of ['没有实现', '不会生效', '不在此页提供', '当前版本不读取', '旧版鱼缸', '遗留的无效项', 'inactive_fields']) {
    assert.equal(client.includes(phrase), false, `unexpected explanatory phrase: ${phrase}`)
  }
})
