import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import {
  NAPUKETTO_VERSION,
  NapukettoRuntime,
  check_uin,
  find_free_port,
  node_version_ok,
  render_napuketto_toml,
  runtime_paths,
} from '../lib/runtime/napuketto.mjs'
import { apply_onebot_connection, read_config, read_raw, save_config } from '../lib/config/config.mjs'

function temp_dir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-qq-napuketto-test-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  return dir
}

function fake_runtime(state_dir, extra = {}) {
  return new NapukettoRuntime({
    state_dir,
    env: { DSH_QQ_WORKSPACE_ROOT: path.join(state_dir, 'workspace') },
    node_info: { ok: true, path: process.execPath, version: '24.22.3', error: '' },
    pnpm_info: { ok: true, path: 'pnpm.cjs', kind: 'node', error: '' },
    spawn_fn() { throw new Error('start should reuse a live runtime instead of spawning') },
    ...extra,
  })
}

function write_fake_install(layout) {
  fs.mkdirSync(path.dirname(layout.cli), { recursive: true })
  fs.writeFileSync(layout.cli, '// fake cli\n')
  fs.mkdirSync(path.dirname(layout.package_json), { recursive: true })
  fs.writeFileSync(layout.package_json, JSON.stringify({ version: NAPUKETTO_VERSION }))
}

test('Napuketto 版本约束与 QQ 号校验', () => {
  assert.equal(node_version_ok('24.22.1'), true)
  assert.equal(node_version_ok('v24.22.3'), true)
  assert.equal(node_version_ok('24.22.0'), false)
  assert.equal(node_version_ok('25.0.0'), false)
  assert.equal(node_version_ok('26.12.1'), true)
  assert.equal(node_version_ok('26.12.0'), false)
  assert.equal(node_version_ok('27.0.0'), true)
  assert.equal(node_version_ok('not-a-version'), false)
  assert.deepEqual(check_uin('123456789'), { ok: true, value: '123456789' })
  assert.equal(check_uin('123456').ok, false)
  assert.equal(check_uin('1234').ok, false)
  assert.equal(check_uin('123456789012').ok, false)
})

test('生成的 Napuketto TOML 只含本机回环正向 WS，路径与令牌正确转义', (t) => {
  const dir = temp_dir(t)
  const toml = render_napuketto_toml({
    uin: '123456789',
    token: 'token_with_quote"',
    port: 3210,
    data_dir: path.join(dir, 'data'),
    log_file: path.join(dir, 'data', 'logs', 'napuketto.log'),
    local_media_roots: [dir, 'D:\\workspace'],
  })
  assert.match(toml, /^dataDir = /m)
  assert.match(toml, /\[log\.file\]\npath = /)
  assert.match(toml, /\[\[accounts\]\]\nqq = "123456789"\nenabled = true/)
  assert.match(toml, /\[accounts\.onebot11\]\n/)
  assert.match(toml, /localMediaRoots = \[/)
  assert.match(toml, /outboundPolicy = "compat"/)
  assert.match(toml, /\[\[accounts\.onebot11\.wsServers\]\]\nenabled = true\nhost = "127\.0\.0\.1"\nport = 3210\ntoken = "token_with_quote\\""/)
  assert.doesNotMatch(toml, /accessToken/)
  assert.doesNotMatch(toml, /httpServers/)
  assert.doesNotMatch(toml, /reportSelfMessage = true/)
})

test('热应用连接配置只更新 OneBot 地址、令牌和 QQ 号，其他配置保留', (t) => {
  const state_dir = temp_dir(t)
  save_config(state_dir, {
    onebot: { url: 'ws://127.0.0.1:3001/', token: 'old-token', botUin: '111111111' },
    options: { quiet_hours: { enabled: true, start: '23:00', end: '07:00' } },
  })
  const { onebot: _before, ...rest_before } = read_raw(state_dir)
  apply_onebot_connection(state_dir, {
    url: 'ws://127.0.0.1:3210/',
    token: 'new-token',
    botUin: '123456789',
  })
  const config = read_config(state_dir)
  assert.equal(config.values.onebot.url, 'ws://127.0.0.1:3210/')
  assert.equal(config.values.onebot.botUin, '123456789')
  assert.equal(config.meta.token_source, 'config')
  assert.equal(read_raw(state_dir).onebot.token, 'new-token')
  const { onebot: _after, ...rest_after } = read_raw(state_dir)
  assert.deepEqual(rest_after, rest_before)
})

test('运行时状态区分未安装、缺少 Node/pnpm、等待扫码和在线', async (t) => {
  const state_dir = temp_dir(t)
  const empty = fake_runtime(state_dir)
  assert.equal((await empty.status()).state, 'not_installed')

  const no_node = new NapukettoRuntime({
    state_dir,
    node_info: { ok: false, path: '', version: '', error: '找不到 Node' },
    pnpm_info: { ok: false, path: '', kind: '', error: '找不到 pnpm' },
  })
  assert.equal((await no_node.status()).state, 'missing_node')
  const no_pnpm = new NapukettoRuntime({
    state_dir,
    node_info: { ok: true, path: process.execPath, version: '24.22.3', error: '' },
    pnpm_info: { ok: false, path: '', kind: '', error: '找不到 pnpm' },
  })
  assert.equal((await no_pnpm.status()).state, 'missing_pnpm')

  const layout = runtime_paths(state_dir)
  write_fake_install(layout)
  fs.mkdirSync(path.join(layout.data, '123456789'), { recursive: true })
  fs.writeFileSync(layout.endpoint, JSON.stringify({
    uin: '123456789', url: 'ws://127.0.0.1:3210/', token: 'secret-token', port: 3210,
  }))
  fs.writeFileSync(path.join(layout.data, 'supervisor.json'), JSON.stringify({ pid: process.pid }))
  fs.writeFileSync(path.join(layout.data, '123456789', 'runtime.json'), JSON.stringify({ pid: process.pid }))
  fs.writeFileSync(layout.config, render_napuketto_toml({
    uin: '123456789', token: 'secret-token', port: 3210, data_dir: layout.data, log_file: layout.log_file,
  }))
  const qr_file = path.join(layout.data, '123456789', 'cache', 'qr', 'qrcode.png')
  fs.mkdirSync(path.dirname(qr_file), { recursive: true })
  fs.writeFileSync(qr_file, Buffer.from([137, 80, 78, 71]))
  fs.mkdirSync(path.dirname(layout.log_file), { recursive: true })
  fs.appendFileSync(layout.log_file, 'starting\n')

  const runtime = fake_runtime(state_dir)
  const waiting = await runtime.status()
  assert.equal(waiting.installed, true)
  assert.equal(waiting.state, 'waiting_scan')
  assert.equal(waiting.uin, '123456789')
  assert.deepEqual(waiting.qr.available, true)
  assert.equal(typeof waiting.qr.updated_ms, 'number')
  assert.match(waiting.logs, /starting/)
  assert.equal((await runtime.status({ connected: true })).state, 'online')
  assert.deepEqual(runtime.read_qr().data, Buffer.from([137, 80, 78, 71]))
})

test('已有同账号运行时直接复用连接配置，不重复启动进程', async (t) => {
  const state_dir = temp_dir(t)
  const layout = runtime_paths(state_dir)
  write_fake_install(layout)
  fs.mkdirSync(layout.data, { recursive: true })
  fs.writeFileSync(layout.endpoint, JSON.stringify({
    uin: '123456789', url: 'ws://127.0.0.1:3210/', token: 'existing-token', port: 3210,
  }))
  fs.writeFileSync(layout.config, render_napuketto_toml({
    uin: '123456789', token: 'existing-token', port: 3210, data_dir: layout.data, log_file: layout.log_file,
  }))
  fs.writeFileSync(path.join(layout.data, 'supervisor.json'), JSON.stringify({ pid: process.pid }))
  fs.mkdirSync(path.join(layout.data, '123456789'), { recursive: true })
  fs.writeFileSync(path.join(layout.data, '123456789', 'runtime.json'), JSON.stringify({ pid: process.pid }))
  const connections = []
  const runtime = fake_runtime(state_dir, { on_connection: async connection => connections.push(connection) })
  const result = await runtime.start({ botUin: '123456789', local_media_roots: [state_dir] })
  assert.deepEqual(result, { reused: true, uin: '123456789' })
  assert.deepEqual(connections, [{
    url: 'ws://127.0.0.1:3210/', token: 'existing-token', botUin: '123456789',
  }])
  assert.equal(read_config(state_dir).values.onebot.url, 'ws://127.0.0.1:3210/')
  await assert.rejects(() => runtime.start({ botUin: '1234' }), /5–11 位/)
})

test('端口探测跳过被占用端口', async (t) => {
  const blocker = net.createServer()
  await new Promise((resolve, reject) => {
    blocker.once('error', reject)
    blocker.listen(0, '127.0.0.1', resolve)
  })
  t.after(() => blocker.close())
  const occupied = blocker.address().port
  const found = await find_free_port(occupied, '127.0.0.1', 20)
  assert.ok(found > occupied && found <= occupied + 20)
})
