import test from 'node:test'
import assert from 'node:assert/strict'
import { RequestSizeMeter } from '../lib/chat/request_size.mjs'

function fakeCtx() {
    let handler = null
    return {
        on(name, callback) {
            if (name === 'llm/stream') handler = callback
        },
        stream(options, inner) {
            return handler(options, () => inner)
        },
    }
}

function withFetchStub(run) {
    return async () => {
        const original = globalThis.fetch
        const calls = []
        globalThis.fetch = async (input, init) => {
            calls.push([input, init])
            return { ok: true }
        }
        try { await run(calls) }
        finally { globalThis.fetch = original }
    }
}

test('按会话记录真正出站 fetch 请求体的 UTF-8 字节峰值', withFetchStub(async calls => {
    const meter = new RequestSizeMeter()
    const ctx = fakeCtx()
    try {
        meter.install(ctx)
        meter.begin('qq-fish-private-1')
        const inner = {
            async *[Symbol.asyncIterator]() {
                await fetch('https://example.test/chat', { method: 'POST', body: '{"a":"中"}' })
                await fetch('https://example.test/chat', { method: 'POST', body: Buffer.alloc(64, 1) })
                yield { type: 'finish' }
            },
        }
        const chunks = []
        for await (const chunk of ctx.stream({ sessionId: 'qq-fish-private-1' }, inner)) chunks.push(chunk)

        assert.equal(chunks.length, 1)
        const textBytes = Buffer.byteLength('{"a":"中"}', 'utf8')
        assert.equal(meter.peakBytes('qq-fish-private-1'), Math.max(textBytes, 64))
        assert.equal(calls.length, 2)

        // 没 begin 过的会话（其他 DSH 会话）不记录。
        const other = {
            async *[Symbol.asyncIterator]() {
                await fetch('https://example.test/other', { method: 'POST', body: 'x'.repeat(9999) })
                yield { type: 'finish' }
            },
        }
        for await (const _ of ctx.stream({ sessionId: 'other-session' }, other)) { /* drain */ }
        assert.equal(meter.peakBytes('other-session'), null)
        assert.equal(meter.peakBytes('qq-fish-private-1'), Math.max(textBytes, 64))
    }
    finally { meter.dispose() }
}))

test('begin 会清零上一回合峰值；没有请求时 peakBytes 为 null', withFetchStub(async () => {
    const meter = new RequestSizeMeter()
    const ctx = fakeCtx()
    try {
        meter.install(ctx)
        assert.equal(meter.peakBytes('qq-fish-private-1'), null)
        meter.begin('qq-fish-private-1')
        assert.equal(meter.peakBytes('qq-fish-private-1'), null)

        const run = async body => {
            const inner = {
                async *[Symbol.asyncIterator]() {
                    await fetch('https://example.test/chat', { method: 'POST', body })
                    yield { type: 'finish' }
                },
            }
            for await (const _ of ctx.stream({ sessionId: 'qq-fish-private-1' }, inner)) { /* drain */ }
        }
        await run('a'.repeat(100))
        assert.equal(meter.peakBytes('qq-fish-private-1'), 100)
        meter.begin('qq-fish-private-1')
        await run('b'.repeat(10))
        assert.equal(meter.peakBytes('qq-fish-private-1'), 10)
    }
    finally { meter.dispose() }
}))

test('dispose 恢复原来的 globalThis.fetch', withFetchStub(async () => {
    const before = globalThis.fetch
    const meter = new RequestSizeMeter()
    meter.install(fakeCtx())
    assert.notEqual(globalThis.fetch, before)
    meter.dispose()
    assert.equal(globalThis.fetch, before)
}))
