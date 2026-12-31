import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { describe, log } from '../log.mjs'

/** 看文件头定格式：某些 QQ 图片的扩展名和内容对不上。 */
export function sniffExt(buffer) {
    if (buffer.length < 12) return 'png'
    const hex = buffer.subarray(0, 12).toString('hex')
    if (hex.startsWith('89504e47')) return 'png'
    if (hex.startsWith('ffd8ff')) return 'jpg'
    if (hex.startsWith('47494638')) return 'gif'
    if (hex.startsWith('52494646') && hex.slice(16, 24) === '57454250') return 'webp'
    if (hex.startsWith('424d')) return 'bmp'
    return 'png'
}
const IMAGE_EXTS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp'])

const STOPWORDS = new Set(['的', '了', '我', '你', '她', '他', '在', '是', '有', '和', '就', '都', '也', '吧', '啊', '吗', '呢', '个', '这', '那', '一个', '一张'])

/** 口语词扩成图上常见的说法，弥补文件名太短。 */
const SYNONYMS = new Map([
    ['开心', ['笑', '乐', '高兴', '可爱']],
    ['高兴', ['开心', '笑']],
    ['难受', ['哭', '委屈', '伤心']],
    ['难过', ['哭', '委屈']],
    ['生气', ['怒', '气', '瞪']],
    ['无语', ['问号', '汗', '沉默']],
    ['疑惑', ['问号', '疑惑']],
    ['惊讶', ['惊', '震', '呆']],
    ['撒娇', ['抱', '蹭', '亲']],
    ['害羞', ['脸红', '羞']],
    ['累', ['困', '疲惫', '睡']],
    ['睡', ['困', '闭眼']],
    ['吃', ['饭', '吃', '干饭']],
    ['钱', ['币', '金币', '红包']],
    ['鲸鱼', ['鲸', '小鲸鱼']],
])

function expandTokens(query) {
    const out = []
    const clean = String(query ?? '')
    for (const [word, extras] of SYNONYMS) {
        if (clean.includes(word)) out.push(...extras)
    }
    return out
}

/** 查询切成可比的碎片：中文按 2 字滑窗，英文/数字按词。 */
export function tokensOf(text) {
    const clean = String(text ?? '').toLowerCase().replace(/[\s\u3000]+/g, ' ').trim()
    if (clean === '') return []
    const out = new Set()
    for (const word of clean.split(/[^\p{Script=Han}a-z0-9]+/u)) {
        if (word === '') continue
        if (/^[a-z0-9]+$/.test(word)) {
            if (word.length >= 2 && !STOPWORDS.has(word)) out.add(word)
            continue
        }
        const chars = [...word]
        if (chars.length === 1) out.add(word)
        for (let i = 0; i + 1 < chars.length; i += 1) {
            const gram = chars[i] + chars[i + 1]
            if (!STOPWORDS.has(gram)) out.add(gram)
        }
    }
    return [...out]
}

/** 文件名里不能出现的字符，换成下划线。 */
function safeName(text) {
    const clean = String(text ?? '')
        .replace(/[\\/:*?"<>|\r\n\t]/g, '_')
        .replace(/\s+/g, ' ')
        .trim()
        .replace(/^\.+/, '')
        .slice(0, 40)
    return clean === '' ? '' : clean
}

/**
 * 表情库：目录即索引。
 * 每张图就是 `<标>.<ext>`，文件名本身是检索用的描述/标签；
 * 想加图必须先起好名字（= 打标），所以库里不存在搜不到的图。
 * 收到的（还没打标的）图片落 inbox/，不会被检索到。
 */
export class Stickers {
    constructor({ dir }) {
        this.dir = String(dir).replace(/\\/g, '/')
        this.emojis = path.join(this.dir, 'emojis')
        this.inbox = path.join(this.dir, 'inbox')
        this.vectorsPath = path.join(this.dir, 'stickers-vectors.json')
        fs.mkdirSync(this.emojis, { recursive: true })
        fs.mkdirSync(this.inbox, { recursive: true })
        this.cache = null
        this.cacheStamp = ''
    }

    stamp() {
        try {
            const stat = fs.statSync(this.emojis)
            return `${stat.mtimeMs}:${stat.size}`
        }
        catch { return '' }
    }

    /** 目录里每个文件就是一条记录，id 即文件名（不含扩展名）。 */
    load() {
        const stamp = this.stamp()
        if (this.cache !== null && stamp === this.cacheStamp) return this.cache
        const entries = []
        for (const name of fs.readdirSync(this.emojis)) {
            const ext = path.extname(name).slice(1).toLowerCase()
            if (!IMAGE_EXTS.has(ext)) continue
            const file = path.join(this.emojis, name)
            let bytes = 0
            try { bytes = fs.statSync(file).size }
            catch { continue }
            entries.push({ id: path.basename(name, path.extname(name)), fileName: name, ext, name: path.basename(name, path.extname(name)), file, bytes, tags: tokensOf(path.basename(name, path.extname(name))) })
        }
        entries.sort((a, b) => a.id.localeCompare(b.id))
        this.cache = { entries }
        this.cacheStamp = stamp
        return this.cache
    }

    count() {
        return this.load().entries.length
    }

    fileOf(entry) {
        return entry.file
    }

    byId(id) {
        const key = String(id ?? '').trim()
        if (key === '') return null
        return this.load().entries.find(entry => entry.id === key) ?? null
    }

    /** 关键词检索：文件名分词后算命中权重。 */
    search(query, limit = 8) {
        const { entries } = this.load()
        const tokens = [...new Set([...tokensOf(query), ...expandTokens(query)])]
        if (tokens.length === 0) {
            return entries.slice(0, limit).map(entry => ({ ...entry, score: 0, fallback: true }))
        }
        const scored = []
        for (const entry of entries) {
            const haystack = entry.id.toLowerCase()
            let score = 0
            for (const token of tokens) {
                if (haystack.includes(token)) score += token.length >= 2 ? 3 : 1
            }
            if (score > 0) scored.push({ ...entry, score })
        }
        if (scored.length === 0) {
            const start = tokens.join('').length % Math.max(1, entries.length)
            return Array.from({ length: Math.min(limit, entries.length) }, (_, i) => ({ ...entries[(start + i) % entries.length], score: 0, fallback: true }))
        }
        scored.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id))
        return scored.slice(0, limit)
    }

    /** 读图片向量表：{ 文件名: base64(Float32Array) } */
    loadVectors() {
        try {
            const raw = JSON.parse(fs.readFileSync(this.vectorsPath, 'utf8'))
            return raw !== null && typeof raw === 'object' && raw.items !== null && typeof raw.items === 'object' ? raw : { items: {} }
        }
        catch { return { items: {} } }
    }

    /** 只返回还没有向量的条目（增量补算用）。 */
    missingVectors(limit = Infinity) {
        const store = this.loadVectors()
        return this.load().entries
            .filter(entry => typeof store.items[entry.fileName] !== 'string')
            .slice(0, limit)
    }

    hasVector(name) {
        return Object.prototype.hasOwnProperty.call(this.loadVectors().items, name)
    }

    vectorCount() {
        return Object.keys(this.loadVectors().items).length
    }

    /** 存一张图的向量（base64），原子替换。 */
    saveVector(name, base64) {
        const store = this.loadVectors()
        store.items[name] = base64
        const tmp = `${this.vectorsPath}.tmp`
        fs.writeFileSync(tmp, JSON.stringify(store), 'utf8')
        fs.renameSync(tmp, this.vectorsPath)
    }

    dropVector(name) {
        const store = this.loadVectors()
        if (!Object.prototype.hasOwnProperty.call(store.items, name)) return false
        delete store.items[name]
        fs.writeFileSync(this.vectorsPath, JSON.stringify(store), 'utf8')
        return true
    }

    /** 用图片向量和查询向量算余弦（两边都已归一化，点积即可）。 */
    ragScores(queryVector) {
        const store = this.loadVectors()
        const query = new Float32Array(queryVector.buffer, queryVector.byteOffset, queryVector.byteLength / 4)
        const scored = []
        for (const entry of this.load().entries) {
            const base64 = store.items[entry.fileName]
            if (typeof base64 !== 'string') continue
            const buffer = Buffer.from(base64, 'base64')
            const vector = new Float32Array(buffer.buffer, buffer.byteOffset, buffer.byteLength / 4)
            if (vector.length !== query.length) continue
            let sum = 0
            for (let i = 0; i < query.length; i += 1) sum += query[i] * vector[i]
            scored.push({ ...entry, score: Number(sum.toFixed(4)) })
        }
        scored.sort((a, b) => b.score - a.score)
        return scored
    }
    /**
     * 文本向量检索：把「文件名」和「查询」分别做成 TF-IDF 词袋向量，算余弦相似度。
     * 纯 JS、不加载任何模型（机器扛不住神经网络），毫秒级返回。
     */
    textVectorSearch(query, limit = 8) {
        const { entries } = this.load()
        if (entries.length === 0) return []
        const queryTokens = [...new Set([...tokensOf(query), ...expandTokens(query)])]
        if (queryTokens.length === 0) return []

        const docs = entries.map(entry => tokensOf(entry.id))
        const df = new Map()
        for (const tokens of docs) {
            for (const token of new Set(tokens)) df.set(token, (df.get(token) ?? 0) + 1)
        }
        const total = docs.length
        const idf = token => Math.log((total + 1) / ((df.get(token) ?? 0) + 1)) + 1

        const weigh = tokens => {
            const tf = new Map()
            for (const token of tokens) tf.set(token, (tf.get(token) ?? 0) + 1)
            const vector = new Map()
            let norm = 0
            for (const [token, count] of tf) {
                const weight = count * idf(token)
                vector.set(token, weight)
                norm += weight * weight
            }
            norm = Math.sqrt(norm)
            if (norm > 0) for (const [token, weight] of vector) vector.set(token, weight / norm)
            return vector
        }

        const queryVector = weigh(queryTokens)
        const scored = []
        for (let i = 0; i < entries.length; i += 1) {
            const docVector = weigh(docs[i])
            let sum = 0
            for (const [token, weight] of queryVector) {
                const other = docVector.get(token)
                if (other !== undefined) sum += weight * other
            }
            if (sum > 0) scored.push({ ...entries[i], score: Number(sum.toFixed(4)) })
        }
        if (scored.length === 0) return []
        scored.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id))
        return scored.slice(0, limit)
    }
    /** 把新图「命名入库」：文件就叫 <caption>.<ext>，重名自动追加 -2、-3。 */
    add(buffer, { ext = 'png', caption = '', from = 'tool' } = {}) {
        const label = safeName(caption)
        if (label === '') throw new Error('caption 为空：图集里的图必须有名字（名字就是它的标）')
        const sniffed = sniffExt(buffer)
        const clean = IMAGE_EXTS.has(sniffed) ? sniffed : (IMAGE_EXTS.has(String(ext).toLowerCase()) ? String(ext).toLowerCase() : 'png')
        let base = label
        let file = path.join(this.emojis, `${base}.${clean}`)
        for (let n = 2; fs.existsSync(file) && n < 1000; n += 1) {
            base = `${label}-${n}`
            file = path.join(this.emojis, `${base}.${clean}`)
        }
        fs.writeFileSync(file, buffer)
        this.cache = null
        this.cacheStamp = ''
        log('stickers: 入库', `${base}.${clean}`, `from=${from}`)
        return { id: base, fileName: `${base}.${clean}`, ext: clean, name: base, file, bytes: buffer.length }
    }

    /**
     * 删一张图：先找收藏区（emojis，按 id），再找原图库（inbox，按文件名，带不带扩展名都行）。
     * 收藏区的图会同时清缓存、丢向量；inbox 的原图只删文件。
     * 返回 { where, id, fileName }，找不到返回 null。
     */
    remove(id) {
        const key = String(id ?? '').trim()
        if (key === '') return null
        // 1) 收藏区：id 就是文件名（不含扩展名）
        const entry = this.byId(key)
        if (entry !== null) {
            try { fs.unlinkSync(entry.file) }
            catch (error) { if (error?.code !== 'ENOENT') throw error }
            this.dropVector(entry.fileName)
            this.cache = null
            this.cacheStamp = ''
            log('stickers: 删除', `收藏区 ${entry.fileName}`)
            return { where: '收藏区', id: entry.id, fileName: entry.fileName }
        }
        // 2) 原图库 inbox：sticker_random 返回的 file 带扩展名，也可能只给 id
        let names = [key]
        if (!IMAGE_EXTS.has(path.extname(key).slice(1).toLowerCase())) {
            names = Array.from(IMAGE_EXTS, ext => `${key}.${ext}`)
        }
        for (const name of names) {
            const file = path.join(this.inbox, name)
            if (fs.existsSync(file)) {
                try { fs.unlinkSync(file) }
                catch (error) { if (error?.code !== 'ENOENT') throw error }
                log('stickers: 删除', `原图库 ${name}`)
                return { where: '原图库', id: path.basename(name, path.extname(name)), fileName: name }
            }
        }
        return null
    }

    /** 收到的图片先落 inbox，等模型给它起名字再用 add() 进图集。 */
    capture(buffer, { ext = 'png', from = '' } = {}) {
        const sniffed = sniffExt(buffer)
        const clean = IMAGE_EXTS.has(sniffed) ? sniffed : (IMAGE_EXTS.has(String(ext).toLowerCase()) ? String(ext).toLowerCase() : 'png')
        const id = createHash('sha1').update(buffer).digest('hex').slice(0, 12)
        const file = path.join(this.inbox, `${id}.${clean}`)
        if (!fs.existsSync(file)) fs.writeFileSync(file, buffer)
        log('stickers: 收图', file, `from=${from}`)
        return { id, ext: clean, file, bytes: buffer.length }
    }
}

export function toBase64File(file) {
    return `base64://${fs.readFileSync(file).toString('base64')}`
}

export { describe }
