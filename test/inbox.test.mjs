import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { describeInboundFile, detectInboundFileKind, downloadInboundFile, inboxDir, safeFileName } from '../lib/inbox.mjs'
import { renderMessage, segmentText } from '../index.js'

test('收到文件：[文件，类型，带后缀文件名，路径]', () => {
    assert.equal(safeFileName('../../示例文件.txt'), '示例文件.txt')
    assert.equal(safeFileName('C:\\Users\\x\\example.apk.1'), 'example.apk.1')
    assert.equal(safeFileName('a<b>c?.txt'), 'a_b_c_.txt')
    assert.equal(safeFileName('..'), 'file')
    assert.equal(safeFileName('CON.txt'), '_CON.txt')

    const seg = { type: 'file', data: { name: '示例文件.txt', file_size: 4286 } }
    assert.equal(segmentText(seg, 10002), '[文件，类型未知，示例文件.txt]')
    const paths = new Map([[seg, { path: '/data/qq-bridge/files/private-10001/示例文件.txt', name: '示例文件.txt', type: '文本' }]])
    assert.equal(segmentText(seg, 10002, null, null, paths), '[文件，文本，示例文件.txt，/data/qq-bridge/files/private-10001/示例文件.txt]')
    assert.equal(renderMessage([seg], 10002, [], null, null, paths), segmentText(seg, 10002, null, null, paths))
    const apk = { type: 'file', data: { name: 'example.apk.1', file_size: 22577519 } }
    const apkPaths = new Map([[apk, { path: '/data/qq-bridge/files/private-10001/example.apk.1', name: 'example.apk.1', type: 'APK 安装包（ZIP 容器）' }]])
    assert.equal(renderMessage([apk], 10002, [], null, null, apkPaths), '[文件，APK 安装包（ZIP 容器），example.apk.1，/data/qq-bridge/files/private-10001/example.apk.1]')
    const fake = { type: 'file', data: { name: '伪装成图.png' } }
    const fakePaths = new Map([[fake, { path: '/data/qq-bridge/files/private-10001/伪装成图.png', name: '伪装成图.png', type: 'ZIP 压缩包' }]])
    assert.equal(segmentText(fake, 10002, null, null, fakePaths), '[文件，ZIP 压缩包，伪装成图.png，/data/qq-bridge/files/private-10001/伪装成图.png]')
})

test('文件类型以文件头为准：后缀伪装会被识破', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-qq-kind-'))
    try {
        const zipAsPng = path.join(dir, '伪装成图.png')
        fs.writeFileSync(zipAsPng, Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.alloc(20)]))
        assert.equal(await detectInboundFileKind(zipAsPng), 'ZIP 压缩包')
        const pngAsTxt = path.join(dir, '其实是图.txt')
        fs.writeFileSync(pngAsTxt, Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(10)]))
        assert.equal(await detectInboundFileKind(pngAsTxt), 'PNG 图片')
        const textAsPng = path.join(dir, '其实是文本.png')
        fs.writeFileSync(textAsPng, '这是一段文字，不是图片。')
        assert.equal(await detectInboundFileKind(textAsPng), '文本')
        const binAsPng = path.join(dir, '其实是二进制.png')
        fs.writeFileSync(binAsPng, Buffer.from([1, 2, 0, 3, 4, 0, 5]))
        assert.equal(await detectInboundFileKind(binAsPng), '二进制文件')
        const empty = path.join(dir, 'empty.txt')
        fs.writeFileSync(empty, '')
        assert.equal(await detectInboundFileKind(empty), '空文件')
        assert.equal(await detectInboundFileKind(path.join(dir, 'nope')), '')
    }
    finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('私聊文件预览：文本给开头，二进制只报类型', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-qq-desc-'))
    try {
        const txt = path.join(dir, 'story.txt')
        fs.writeFileSync(txt, '在我很小的时候，太阳消失了。\n\n我不知道太阳为什么躲着。\r\n每天二十四小时都是夜晚。')
        const note = await describeInboundFile(txt, { maxChars: 30 })
        assert.match(note, /^文件类型：文本；预览（前 30 字）：在我很小的时候，太阳消失了。 我不知道太阳/)
        assert.match(note, /正文未完，完整内容看本地文件/)

        const small = await describeInboundFile(txt, { maxChars: 200 })
        assert.match(small, /^文件类型：文本；预览（前 \d+ 字）：/)
        assert.doesNotMatch(small, /正文未完/)
        assert.ok(!small.includes('\n'))

        const apk = path.join(dir, 'app.apk')
        fs.writeFileSync(apk, Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.alloc(20)]))
        assert.equal(await describeInboundFile(apk), '文件类型：APK 安装包（ZIP 容器）')

        const png = path.join(dir, 'pic.bin')
        fs.writeFileSync(png, Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(10)]))
        assert.equal(await describeInboundFile(png), '文件类型：PNG 图片')

        const bin = path.join(dir, 'blob.dat')
        fs.writeFileSync(bin, Buffer.from([1, 2, 0, 3, 4, 0, 5]))
        assert.match(await describeInboundFile(bin), /^文件类型：二进制文件/)

        const empty = path.join(dir, 'empty.txt')
        fs.writeFileSync(empty, '')
        assert.equal(await describeInboundFile(empty), '文件类型：空文件')
        assert.equal(await describeInboundFile(path.join(dir, 'nope.txt')), '')
    }
    finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('下载收到的文件到聊天收件目录，同名不覆盖', async () => {
    const payload = Buffer.from('在我很小的时候，太阳消失了。', 'utf8')
    const hits = []
    const server = http.createServer((req, res) => {
        hits.push(req.url)
        if (req.url === '/missing') { res.writeHead(404); res.end(); return }
        res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': String(payload.length) })
        res.end(payload)
    })
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
    const { port } = server.address()
    const stateDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-qq-inbox-'))
    const ref = { type: 'private', id: '10001' }
    try {
        const first = await downloadInboundFile({ stateDir, ref, url: `http://127.0.0.1:${port}/file`, name: '示例文件.txt', size: payload.length })
        assert.equal(first.size, payload.length)
        assert.equal(path.dirname(first.path), inboxDir(stateDir, ref))
        assert.equal(path.basename(first.path), '示例文件.txt')
        assert.deepEqual(fs.readFileSync(first.path), payload)

        const second = await downloadInboundFile({ stateDir, ref, url: `http://127.0.0.1:${port}/file?again`, name: '示例文件.txt' })
        assert.equal(path.basename(second.path), '示例文件 (2).txt')
        assert.deepEqual(fs.readFileSync(second.path), payload)

        await assert.rejects(() => downloadInboundFile({ stateDir, ref, url: `http://127.0.0.1:${port}/missing`, name: 'x.txt' }), /HTTP 404/)
        await assert.rejects(() => downloadInboundFile({ stateDir, ref, url: '', name: 'x.txt' }), /缺少下载链接/)
        await assert.rejects(() => downloadInboundFile({ stateDir, ref, url: `http://127.0.0.1:${port}/file`, name: 'big.bin', size: 999, maxBytes: 10 }), /文件太大/)
        assert.ok(hits.length >= 3)
    }
    finally {
        server.close()
        fs.rmSync(stateDir, { recursive: true, force: true })
    }
})
