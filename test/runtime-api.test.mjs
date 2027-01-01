import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Readable } from 'node:stream'
import { register_settings_api } from '../lib/config/settings-api.mjs'
import { Config_error, apply_onebot_connection, read_config, save_config } from '../lib/config/config.mjs'

function mount(state_dir, options) {
  let handler = null
  const ctx = {
    inject(_deps, callback) {
      callback({
        webServer: {
          register(spec) {
            handler = spec.handler
            return () => {}
          },
        },
        connection: { admit: () => null },
        effect(fn) { return fn() },
      })
    },
  }
  register_settings_api(ctx, state_dir, options)
  assert.equal(typeof handler, 'function')
  return handler
}

function invoke(handler, { method = 'GET', url = '/dsh-qq/api/config', headers = {}, body = null } = {}) {
  return new Promise(resolve => {
    const chunks = []
    const response_headers = {}
    let status = 0
    const req = Readable.from(body === null ? [] : [Buffer.from(body)])
    req.method = method
    req.url = url
    req.headers = headers
    const res = {
      headersSent: false,
      setHeader(name, value) { response_headers[name.toLowerCase()] = value },
      writeHead(code, extra = {}) {
        status = code
        for (const [name, value] of Object.entries(extra)) response_headers[name.toLowerCase()] = value
        res.headersSent = true
      },
      end(data) {
        if (data !== undefined) chunks.push(Buffer.isBuffer(data) ? data : Buffer.from(String(data)))
        resolve({ status, headers: response_headers, body: Buffer.concat(chunks) })
      },
    }
    handler(req, res)
  })
}

const csrf = { 'x-requested-with': 'dsh-web' }
const json_headers = { ...csrf, 'content-type': 'application/json; charset=utf-8' }
const parse = response => JSON.parse(response.body.toString('utf8'))

function setup(t) {
  const state_dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-qq-runtime-api-'))
  t.after(() => fs.rmSync(state_dir, { recursive: true, force: true }))
  save_config(state_dir, {
    onebot: { url: 'ws://127.0.0.1:3001/', token: 'old-token', botUin: '111111111' },
  })
  return state_dir
}

function runtime_stub(state_dir, calls) {
  let connected = false
  let qr = null
  const runtime = {
    async status({ connected: reported = false } = {}) {
      calls.push(['status', reported])
      return {
        supported: true,
        state: connected ? 'online' : 'stopped',
        connected: reported,
        qr: { available: qr !== null },
        logs: '',
      }
    },
    async start({ botUin, local_media_roots }) {
      calls.push(['start', { botUin, local_media_roots }])
      if (botUin === 'bad') throw new Config_error('机器人 QQ 号无效', 'onebot.botUin')
      connected = true
      apply_onebot_connection(state_dir, {
        url: 'ws://127.0.0.1:3210/', token: 'fresh-token', botUin,
      })
      return { reused: false, uin: botUin }
    },
    async stop() {
      calls.push(['stop'])
      connected = false
      return { stopped: true }
    },
    read_qr() { return qr },
    set_qr(value) { qr = value },
  }
  return runtime
}

test('旧配置接口在未挂运行时保持原样，挂载后附带运行时快照', async (t) => {
  const state_dir = setup(t)
  const bare = mount(state_dir)
  const plain = await invoke(bare)
  assert.equal(plain.status, 200)
  const payload = parse(plain)
  assert.equal('runtime' in payload, false)
  assert.ok(payload.plugin && Array.isArray(payload.event_options))

  const calls = []
  const runtime = runtime_stub(state_dir, calls)
  const handler = mount(state_dir, { runtime, get_connected: () => false })
  const with_runtime = await invoke(handler)
  assert.equal(with_runtime.status, 200)
  assert.equal(parse(with_runtime).runtime.state, 'stopped')
  assert.deepEqual(calls[0], ['status', false])
  assert.equal('runtime' in parse(await invoke(bare)), false)
})

test('运行时 API 支持状态、启动、二维码和停止，并写回连接配置', async (t) => {
  const state_dir = setup(t)
  const calls = []
  const runtime = runtime_stub(state_dir, calls)
  let connected = false
  const handler = mount(state_dir, { runtime, get_connected: () => connected })

  const no_csrf = await invoke(handler, { method: 'POST', url: '/dsh-qq/api/runtime/start', headers: { 'content-type': 'application/json' }, body: '{"botUin":"123456789"}' })
  assert.equal(no_csrf.status, 403)
  assert.deepEqual(calls, [])

  const wrong_type = await invoke(handler, { method: 'POST', url: '/dsh-qq/api/runtime/start', headers: { ...csrf, 'content-type': 'text/plain' }, body: '{}' })
  assert.equal(wrong_type.status, 415)

  const started = await invoke(handler, {
    method: 'POST', url: '/dsh-qq/api/runtime/start', headers: json_headers, body: JSON.stringify({ botUin: '123456789' }),
  })
  assert.equal(started.status, 200)
  connected = true
  const start_payload = parse(started)
  assert.equal(start_payload.values.onebot.url, 'ws://127.0.0.1:3210/')
  assert.equal(start_payload.values.onebot.botUin, '123456789')
  assert.equal(start_payload.meta.token_source, 'config')
  const start_call = calls.find(call => call[0] === 'start')
  assert.equal(start_call[1].botUin, '123456789')
  assert.ok(start_call[1].local_media_roots.includes(state_dir))

  const status = await invoke(handler, { url: '/dsh-qq/api/runtime' })
  assert.equal(status.status, 200)
  assert.equal(parse(status).runtime.state, 'online')
  assert.equal(parse(status).runtime.connected, true)
  connected = false
  runtime.set_qr({ data: Buffer.from([137, 80, 78, 71]), mtime_ms: 1, uin: '123456789' })
  const qr = await invoke(handler, { url: '/dsh-qq/api/runtime/qr' })
  assert.equal(qr.status, 200)
  assert.equal(qr.headers['content-type'], 'image/png')
  assert.deepEqual(qr.body, Buffer.from([137, 80, 78, 71]))

  const stopped = await invoke(handler, { method: 'POST', url: '/dsh-qq/api/runtime/stop', headers: { ...csrf, 'content-type': 'application/json' }, body: '{}' })
  assert.equal(stopped.status, 200)
  assert.ok(calls.some(call => call[0] === 'stop'))

  runtime.set_qr(null)
  const missing_qr = await invoke(handler, { url: '/dsh-qq/api/runtime/qr' })
  assert.equal(missing_qr.status, 404)
  const wrong_method = await invoke(handler, { method: 'GET', url: '/dsh-qq/api/runtime/stop' })
  assert.equal(wrong_method.status, 405)
  assert.equal(wrong_method.headers.allow, 'POST')

  const bad = await invoke(handler, {
    method: 'POST', url: '/dsh-qq/api/runtime/start', headers: json_headers, body: '{"botUin":"bad"}',
  })
  assert.equal(bad.status, 400)
  assert.equal(parse(bad).field, 'onebot.botUin')
})
