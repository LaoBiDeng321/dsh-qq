import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { EVENT_FAMILY_LABELS, EVENT_LABELS } from '../lib/wake/events.mjs'
import { event_options, plugin_info, with_event_options, with_plugin_info } from '../lib/config/settings-api.mjs'

const manifest = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'))

test('settings API serves Chinese selectable event options from the event engine', () => {
  const options = event_options()
  const specific = Object.entries(EVENT_LABELS).map(([value, label]) => ({ value, label }))
  const families = Object.entries(EVENT_FAMILY_LABELS).map(([value, label]) => ({ value, label }))
  assert.deepEqual(options, [...specific, ...families])
  assert.equal(options.some(option => option.value === 'notify/poke' && option.label === '戳一戳'), true)
  assert.equal(options.some(option => option.value === 'request/group' && option.label === '入群申请/邀请'), true)
  const payload = with_event_options({ values: { wake: { on: [] } }, meta: {} })
  assert.deepEqual(payload.event_options, options)
  assert.deepEqual(payload.values, { wake: { on: [] } })
})

test('settings API serves plugin metadata from package manifest', () => {
  const info = plugin_info()
  assert.equal(info.name, manifest.name)
  assert.equal(info.version, manifest.version)
  assert.equal(info.description, manifest.description)
  assert.equal(info.repository, 'https://github.com/LaoBiDeng321/dsh-qq')
  const payload = with_plugin_info({ values: {} })
  assert.deepEqual(payload.plugin, info)
})
