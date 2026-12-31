import test from 'node:test'
import assert from 'node:assert/strict'
import { EVENT_FAMILY_LABELS, EVENT_LABELS } from '../lib/wake/events.mjs'
import { event_options, with_event_options } from '../lib/config/settings-api.mjs'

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
