import fs from 'node:fs'
import path from 'node:path'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'

/** 把 QQ 文件里带的文件名洗成能安全落盘的名字（去掉路径、非法字符、Windows 保留名）。 */
export function safeFileName(raw, fallback = 'file') {
    let name = String(raw ?? '').trim().replace(/\\/g, '/').split('/').pop() ?? ''
    name = name.replace(/[<>:"|?*\x00-\x1f]/g, '_').replace(/[. ]+$/g, '')
    if (name === '' || name === '.' || name === '..') name = fallback
    const ext = path.extname(name)
    const keepExt = ext.length > 0 && ext.length <= 20
    let stem = keepExt ? name.slice(0, -ext.length) : name
    if (stem.length > 120) stem = stem.slice(0, 120)
    if (stem === '') stem = fallback
    name = keepExt ? stem + ext : stem
    if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(stem)) name = '_' + name
    return name
}

/** 每个聊天一个收件目录：<stateDir>/files/private-<QQ>/ 或 group-<群号>/。 */
export function inboxDir(stateDir, ref) {
    const kind = ref?.type === 'group' ? 'group' : 'private'
    const id = String(ref?.id ?? 'unknown').replace(/[^0-9A-Za-z_-]/g, '_')
    return path.join(String(stateDir), 'files', `${kind}-${id}`)
}

/**
 * 按文件头 + 扩展名大概认一下这是什么文件；只读开头一小段，不真解析内容。
 * 返回可读的类型名（如「APK 安装包」「PNG 图片」），认不出返回空串。
 */
export function sniffFileKind(buf, fileName = '') {
    const b = Buffer.isBuffer(buf) ? buf : Buffer.from(buf ?? [])
    const ext = path.extname(String(fileName ?? '')).toLowerCase()
    const starts = (...bytes) => bytes.every((v, i) => b[i] === v)
    const ascii = (offset, text) => b.subarray(offset, offset + text.length).toString('latin1') === text
    if (b.length === 0) return '空文件'
    if (starts(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return 'PNG 图片'
    if (starts(0xff, 0xd8, 0xff)) return 'JPEG 图片'
    if (ascii(0, 'GIF87a') || ascii(0, 'GIF89a')) return 'GIF 图片'
    if (ascii(0, 'RIFF') && ascii(8, 'WEBP')) return 'WebP 图片'
    if (ascii(0, 'RIFF') && ascii(8, 'WAVE')) return 'WAV 音频'
    if (ascii(0, '%PDF-')) return 'PDF 文档'
    if (starts(0x50, 0x4b, 0x03, 0x04) || starts(0x50, 0x4b, 0x05, 0x06) || starts(0x50, 0x4b, 0x07, 0x08)) {
        if (ext === '.apk' || /\.(apk|apks|xapk)(\.\d+)?$/i.test(path.basename(String(fileName ?? '')))) return 'APK 安装包（ZIP 容器）'
        if (ext === '.docx') return 'Word 文档（DOCX）'
        if (ext === '.xlsx') return 'Excel 表格（XLSX）'
        if (ext === '.pptx') return 'PowerPoint 演示文稿（PPTX）'
        if (ext === '.epub') return 'EPUB 电子书'
        if (ext === '.jar') return 'Java JAR 包'
        return 'ZIP 压缩包'
    }
    if (ascii(0, 'Rar!')) return 'RAR 压缩包'
    if (starts(0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c)) return '7z 压缩包'
    if (starts(0x1f, 0x8b)) return 'gzip 压缩包'
    if (starts(0x7f, 0x45, 0x4c, 0x46)) return 'ELF 可执行文件/库'
    if (ascii(0, 'SQLite format 3')) return 'SQLite 数据库'
    if (ascii(0, 'ID3') || starts(0xff, 0xfb) || starts(0xff, 0xf3)) return 'MP3 音频'
    if (ascii(4, 'ftyp')) return 'MP4/ISO 媒体文件'
    if (ascii(0, 'OggS')) return 'Ogg 媒体文件'
    if (starts(0x4d, 0x5a)) return ext === '.exe' || ext === '.dll' ? `Windows 可执行文件（${ext.slice(1)}）` : 'Windows PE 文件'
    if (b.includes(0)) return ''
    return ''
}

function decodeTextSample(buf) {
    if (buf.length === 0) return { text: '', binary: false }
    if (buf.includes(0)) return { text: '', binary: true }
    const control = buf.filter(byte => byte < 7 || (byte > 13 && byte < 32)).length
    if (control / buf.length > 0.02) return { text: '', binary: true }
    let text = buf.toString('utf8')
    const bad = (text.match(/\uFFFD/g) ?? []).length
    if (bad > Math.max(2, text.length * 0.03)) {
        try {
            const alt = new TextDecoder('gb18030').decode(buf)
            if (!alt.includes('\uFFFD')) text = alt
        }
        catch { /* keep utf8 */ }
    }
    return { text, binary: false }
}

async function readFileHead(filePath, maxBytes = 16384) {
    const buf = Buffer.alloc(maxBytes)
    let fh
    try {
        fh = await fs.promises.open(filePath, 'r')
        const stat = await fh.stat()
        const result = await fh.read(buf, 0, buf.length, 0)
        return { head: buf.subarray(0, result.bytesRead), bytesRead: result.bytesRead, fileSize: Number(stat.size) }
    }
    catch { return null }
    finally { try { await fh?.close() } catch { /* ignore */ } }
}

/**
 * 只看文件头（再不行就按文本特征猜），返回给消息里用的类型名：
 * 比如「PNG 图片」「ZIP 压缩包」「文本」；扩展名只在 ZIP 容器细分时作参考，
 * 所以 .png 后缀里包着 ZIP 也会如实报「ZIP 压缩包」。读不了返回空串。
 */
export async function detectInboundFileKind(filePath) {
    const info = await readFileHead(filePath)
    if (info === null) return ''
    if (info.fileSize === 0) return '空文件'
    const kind = sniffFileKind(info.head, filePath)
    if (kind !== '') return kind
    const { text, binary } = decodeTextSample(info.head)
    if (binary) return '二进制文件'
    if (text.replace(/^\uFEFF/, '').trim() === '') return '空文件'
    return '文本'
}

/**
 * 给私聊文件生成一行「这是什么」的详细备注：
 * - 文本类：压成一行，附开头预览（默认前 800 字），正文太长会自动省略并提示看本地文件；
 * - 二进制类：只报类型（APK/ZIP/PDF/图片…），不硬解。
 * 读不了就返回空串（消息里仍保留路径，不影响后续自己读/解包）。
 */
export async function describeInboundFile(filePath, { maxChars = 800 } = {}) {
    const info = await readFileHead(filePath)
    if (info === null) return ''
    const { head, bytesRead, fileSize } = info
    if (fileSize === 0) return '文件类型：空文件'
    const kind = sniffFileKind(head, filePath)
    if (kind !== '') return `文件类型：${kind}`
    const { text, binary } = decodeTextSample(head)
    if (binary || text === '') return '文件类型：二进制文件（无法直接当文本预览，需要自己按路径解析）'
    const clean = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim()
    if (clean === '') return '文件类型：空文件'
    const flat = clean.replace(/\s*\n+\s*/g, ' ')
    const more = clean.length > maxChars || bytesRead < fileSize
    const shown = flat.slice(0, maxChars)
    return `文件类型：文本；预览（前 ${Math.min(maxChars, flat.length)} 字）：${shown}${more ? '…（正文未完，完整内容看本地文件）' : ''}`
}

function uniqueDestination(dir, name) {
    let dest = path.join(dir, name)
    if (!fs.existsSync(dest)) return dest
    const ext = path.extname(name)
    const stem = ext === '' ? name : name.slice(0, -ext.length)
    for (let i = 2; i < 1000; i += 1) {
        dest = path.join(dir, `${stem} (${i})${ext}`)
        if (!fs.existsSync(dest)) return dest
    }
    return path.join(dir, `${stem} (${Date.now()})${ext}`)
}

/**
 * 把收到的 QQ 文件下载到本地收件目录，返回 { path, name, size }。
 * 路径会传回去塞进 [文件 ...] 的消息文本里，模型拿得到就能直接读/解包。
 */
export async function downloadInboundFile({
    stateDir, ref, url, name, size = 0,
    timeoutMs = 120000, maxBytes = 200 * 1024 * 1024,
}) {
    const link = String(url ?? '').trim()
    if (link === '') throw new Error('缺少下载链接')
    const declared = Number(size)
    if (Number.isFinite(declared) && declared > maxBytes) {
        throw new Error(`文件太大（${Math.round(declared / 1024 / 1024)} MB > ${Math.round(maxBytes / 1024 / 1024)} MB）`)
    }
    const dir = inboxDir(stateDir, ref)
    fs.mkdirSync(dir, { recursive: true })
    const dest = uniqueDestination(dir, safeFileName(name))
    const response = await fetch(link, { signal: AbortSignal.timeout(timeoutMs) })
    if (!response.ok) throw new Error(`下载失败：HTTP ${response.status}`)
    if (response.body === null) throw new Error('下载失败：响应没有正文')
    const declaredHeader = Number(response.headers.get('content-length') ?? 0)
    if (Number.isFinite(declaredHeader) && declaredHeader > maxBytes) {
        throw new Error(`文件太大（${Math.round(declaredHeader / 1024 / 1024)} MB > ${Math.round(maxBytes / 1024 / 1024)} MB）`)
    }
    let total = 0
    const limiter = new Transform({
        transform(chunk, _encoding, callback) {
            total += chunk.length
            if (total > maxBytes) callback(new Error(`文件太大（超过 ${Math.round(maxBytes / 1024 / 1024)} MB）`))
            else callback(null, chunk)
        },
    })
    try {
        await pipeline(Readable.fromWeb(response.body), limiter, fs.createWriteStream(dest))
    }
    catch (error) {
        fs.rmSync(dest, { force: true })
        throw error
    }
    return { path: dest, name: path.basename(dest), size: total }
}
