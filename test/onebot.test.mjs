import test from 'node:test'
import assert from 'node:assert/strict'
import { OneBot } from '../lib/qq/onebot.mjs'

class FakeSocket {
  static instances = []

  constructor(url) {
    this.url = url
    this.listeners = {}
    this.sent = []
    this.closed = false
    FakeSocket.instances.push(this)
  }

  addEventListener(type, fn) {
    (this.listeners[type] ??= []).push(fn)
  }

  emit(type, event = {}) {
    for (const fn of [...(this.listeners[type] ?? [])]) fn(event)
  }

  send(text) {
    this.sent.push(JSON.parse(text))
  }

  close() {
    if (this.closed) return
    this.closed = true
    this.emit('close', {})
  }
}

function open_socket(bot) {
  bot.stopped = false
  bot.WebSocketImpl = FakeSocket
  bot.connect()
  return FakeSocket.instances.at(-1)
}

test('热重配关闭旧 socket、拒绝旧请求，旧事件不会污染新连接', async () => {
  FakeSocket.instances = []
  const events = []
  const messages = []
  const selfs = []
  const bot = new OneBot(
    { url: 'ws://127.0.0.1:3001/', token: 'old-token', botUin: '111111111' },
    {
      onStatus: status => events.push(status),
      onMessage: message => messages.push(message),
      onSelf: uin => selfs.push(uin),
    },
  )
  const old_socket = open_socket(bot)
  assert.match(old_socket.url, /access_token=old-token/)
  old_socket.emit('open')
  assert.equal(bot.connected, true)

  const stale_pending = bot.call('send_group_msg', { group_id: 1, message: 'x' })
  const stale_rejected = assert.rejects(stale_pending, /onebot reconfigured/)
  assert.equal(await bot.reconfigure({
    url: 'ws://127.0.0.1:3210/',
    token: 'new token',
    botUin: '222222222',
  }), true)
  await stale_rejected
  assert.equal(old_socket.closed, true)
  assert.equal(bot.connected, false)

  const new_socket = FakeSocket.instances.at(-1)
  assert.notEqual(new_socket, old_socket)
  assert.match(new_socket.url, /^ws:\/\/127\.0\.0\.1:3210\/\?access_token=new%20token$/)
  old_socket.emit('open')
  old_socket.emit('message', {
    data: JSON.stringify({
      post_type: 'message',
      message_type: 'group',
      group_id: 1,
      user_id: 2,
      raw_message: 'stale',
      message: [{ type: 'text', data: { text: 'stale' } }],
    }),
  })
  old_socket.emit('close')
  assert.equal(bot.connected, false)
  assert.equal(messages.length, 0)
  assert.deepEqual(events, ['connected'])

  new_socket.emit('open')
  assert.equal(bot.connected, true)
  await new Promise(resolve => setTimeout(resolve, 5))
  for (const request of new_socket.sent) {
    new_socket.emit('message', {
      data: JSON.stringify({
        status: 'ok',
        retcode: 0,
        echo: request.echo,
        data: request.action === 'get_login_info'
          ? { user_id: 222222222, nickname: 'bot' }
          : { app_name: 'Napuketto', app_version: '1.0.1' },
      }),
    })
  }
  await new Promise(resolve => setTimeout(resolve, 5))
  assert.deepEqual(selfs, [222222222])
  assert.equal(bot.botUin, 222222222)
  assert.equal(bot.backend, 'napuketto')
  await assert.rejects(bot.call('send_poke', { user_id: 1 }), /暂不支持发送戳一戳/)
  bot.stop()
  assert.equal(bot.connected, false)
})

test('未连接、停止与 message_sent 分发', async () => {
  FakeSocket.instances = []
  const messages = []
  const bot = new OneBot(
    { url: 'ws://127.0.0.1:3001/', token: '', botUin: 0 },
    { onMessage: message => messages.push(message) },
  )
  await assert.rejects(bot.call('get_status', {}), /not connected/)
  const socket = open_socket(bot)
  assert.equal(socket.url, 'ws://127.0.0.1:3001/')
  socket.emit('open')
  const pending = bot.call('get_status', {})
  const rejected = assert.rejects(pending, /onebot stopped/)
  bot.stop()
  await rejected
  assert.equal(bot.connected, false)
  bot.dispatch({ post_type: 'message_sent', message_type: 'private', user_id: 3, raw_message: 'self' })
  assert.equal(messages.length, 1)
  assert.equal(messages[0].raw_message, 'self')
})
