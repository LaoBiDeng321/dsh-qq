import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import net from 'node:net'
import { spawn, spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { Config_error, apply_onebot_connection } from '../config/config.mjs'

export const NAPUKETTO_PACKAGE = '@napuketto/cli'
export const NAPUKETTO_VERSION = '1.0.1'
export const NAPUKETTO_REGISTRY = 'https://registry.npmjs.org/'
export const NAPUKETTO_PORT = 3001

const NODE_BIN = process.platform === 'win32' ? 'node.exe' : 'node'
const OFFICIAL_REASON = '内置运行时从 npm 官方源安装依赖'

function version_parts(version) {
    const match = /^v?(\d+)\.(\d+)\.(\d+)/.exec(String(version ?? '').trim())
    if (!match) return null
    return [Number(match[1]), Number(match[2]), Number(match[3])]
}

/** Napuketto 要求 Node ^24.22.1 || >=26.12.1。 */
export function node_version_ok(version) {
    const parts = version_parts(version)
    if (parts === null) return false
    const [major, minor, patch] = parts
    if (major === 24) return minor > 22 || (minor === 22 && patch >= 1)
    if (major === 26) return minor > 12 || (minor === 12 && patch >= 1)
    return major > 26
}

function node_candidates(env) {
    const list = []
    const add = value => {
        if (typeof value !== 'string' || value.trim() === '') return
        if (!list.includes(value)) list.push(value)
    }
    add(env.DSH_QQ_NODE)
    if (!process.versions.electron) add(process.execPath)
    const roots = []
    if (process.resourcesPath) roots.push(process.resourcesPath)
    roots.push(path.join(path.dirname(process.execPath), 'resources'))
    roots.push(path.dirname(process.execPath))
    if (env.DSH_NODE_EXECUTABLE) {
        const dir = path.dirname(env.DSH_NODE_EXECUTABLE)
        roots.push(dir, path.join(dir, 'resources'))
    }
    for (const root of roots) {
        for (const relative of [
            ['runtime', 'primary-runtime', 'dependencies', 'node', 'bin', NODE_BIN],
            ['runtime', 'primary-runtime', 'dependencies', 'node', NODE_BIN],
            ['node', 'bin', NODE_BIN],
            ['node', NODE_BIN],
        ]) add(path.join(root, ...relative))
    }
    return list
}

/**
 * DSH 自己带着 Node 和 pnpm。优先用这两个，用户不需要先装 Node 才能用 QQ 运行时。
 * 返回的 path 绝不传给浏览器；设置页只拿 ok/version/error。
 */
export function inspect_node(env = process.env) {
    let fallback = null
    for (const candidate of node_candidates(env)) {
        let stat
        try { stat = fs.statSync(candidate) } catch { continue }
        if (!stat.isFile()) continue
        let result
        try {
            result = spawnSync(candidate, ['--version'], {
                encoding: 'utf8',
                timeout: 5000,
                windowsHide: true,
                env: { ...env, ELECTRON_RUN_AS_NODE: '1' },
            })
        } catch { continue }
        const text = String(result.stdout ?? '').trim()
        const match = /^v?(\d+\.\d+\.\d+)/.exec(text)
        if (result.status !== 0 || match === null) continue
        const version = match[1]
        if (node_version_ok(version)) return { ok: true, path: candidate, version, error: '' }
        if (fallback === null) fallback = { path: candidate, version }
    }
    if (fallback !== null) {
        return {
            ok: false,
            path: '',
            version: '',
            error: `DSH 自带的 Node ${fallback.version} 不满足 Napuketto 要求（需要 24.22.1+ 或 26.12.1+）`,
        }
    }
    return {
        ok: false,
        path: '',
        version: '',
        error: '找不到可用于 Napuketto 的 Node（需要 24.22.1+ 或 26.12.1+）',
    }
}

export function inspect_pnpm(node_info, env = process.env) {
    const candidates = []
    const add = (value, kind) => {
        if (typeof value !== 'string' || value.trim() === '') return
        if (!candidates.some(item => item.path === value)) candidates.push({ path: value, kind })
    }
    if (env.DSH_QQ_PNPM) {
        const ext = path.extname(env.DSH_QQ_PNPM).toLowerCase()
        add(env.DSH_QQ_PNPM, ext === '.cjs' || ext === '.mjs' || ext === '.js' ? 'node' : 'bin')
    }
    if (node_info.ok) {
        const dir = path.dirname(node_info.path)
        for (const relative of [
            ['..', '..', 'pnpm', 'bin', 'pnpm.cjs'],
            ['..', 'pnpm', 'bin', 'pnpm.cjs'],
            ['..', '..', 'pnpm', 'bin', 'pnpm.mjs'],
        ]) add(path.resolve(dir, ...relative), 'node')
    }
    for (const candidate of candidates) {
        try { if (fs.statSync(candidate.path).isFile()) return { ok: true, ...candidate, error: '' } } catch { /* try next */ }
    }
    return { ok: false, path: '', kind: '', error: '找不到随 DSH 提供的 pnpm（需要它来下载 Napuketto）' }
}

export function runtime_paths(state_dir) {
    const root = path.join(path.resolve(state_dir), 'napuketto')
    const app = path.join(root, 'app')
    return {
        state_dir: path.resolve(state_dir),
        root,
        app,
        data: path.join(root, 'data'),
        config: path.join(root, 'napuketto.toml'),
        endpoint: path.join(root, 'endpoint.json'),
        manifest: path.join(app, 'package.json'),
        package_json: path.join(app, 'node_modules', '@napuketto', 'cli', 'package.json'),
        cli: path.join(app, 'node_modules', '@napuketto', 'cli', 'dist', 'index.mjs'),
        log_file: path.join(root, 'data', 'logs', 'napuketto.log'),
    }
}

export function check_uin(value) {
    const uin = String(value ?? '').trim()
    if (!/^\d{5,11}$/.test(uin)) return { ok: false, error: '机器人 QQ 号应为 5–11 位数字' }
    if (uin === '123456' || uin === '654321') return { ok: false, error: '不能使用模板占位 QQ 号' }
    return { ok: true, value: uin }
}

function can_listen(port, host) {
    return new Promise(resolve => {
        const server = net.createServer()
        server.once('error', () => resolve(false))
        server.listen({ port, host, exclusive: true }, () => {
            server.close(() => resolve(true))
        })
    })
}

/** 3001 可能已被 SnowLuma/NapCat 占用；从 3001 起挑第一个能绑定的回环端口。 */
export async function find_free_port(preferred = NAPUKETTO_PORT, host = '127.0.0.1', attempts = 50) {
    for (let port = preferred; port < preferred + attempts; port++) {
        if (await can_listen(port, host)) return port
    }
    throw new Config_error(`找不到可用的本机端口（已尝试 ${preferred}–${preferred + attempts - 1}）`)
}

function toml_string(value) {
    return JSON.stringify(String(value))
}

/** 生成 dsh-qq 专属的 Napuketto 配置：单账号、仅正向 WS、只监听本机回环。 */
export function render_napuketto_toml({ uin, token, port = NAPUKETTO_PORT, data_dir, log_file, local_media_roots = [] }) {
    const checked = check_uin(uin)
    if (!checked.ok) throw new Config_error(checked.error, 'onebot.botUin')
    if (typeof token !== 'string' || token.length < 8 || /[\u0000-\u001f]/.test(token)) {
        throw new Config_error('Napuketto 访问令牌无效')
    }
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Config_error('Napuketto 端口无效')
    if (typeof data_dir !== 'string' || data_dir === '' || typeof log_file !== 'string' || log_file === '') {
        throw new Config_error('Napuketto 数据目录无效')
    }
    const roots = [...new Set((Array.isArray(local_media_roots) ? local_media_roots : [])
        .filter(item => typeof item === 'string' && item.trim() !== '')
        .map(item => path.resolve(item)))]
    return [
        `dataDir = ${toml_string(path.resolve(data_dir))}`,
        'autoRestart = true',
        'restartDelayMs = 2000',
        'nativeMediaPatch = false',
        '',
        '[log]',
        'level = "info"',
        'format = "single-line"',
        'banner = false',
        '',
        '[log.file]',
        `path = ${toml_string(path.resolve(log_file))}`,
        'level = "info"',
        '',
        '[[accounts]]',
        `qq = ${toml_string(checked.value)}`,
        'enabled = true',
        '',
        '[accounts.onebot11]',
        'heartbeatInterval = 3000',
        'reportSelfMessage = false',
        'messagePostFormat = "array"',
        'groupUploadAsNotice = false',
        '',
        '[accounts.onebot11.media]',
        `localMediaRoots = [${roots.map(toml_string).join(', ')}]`,
        'outboundPolicy = "compat"',
        '',
        '[[accounts.onebot11.wsServers]]',
        'enabled = true',
        'host = "127.0.0.1"',
        `port = ${port}`,
        `token = ${toml_string(token)}`,
        'heartbeatInterval = 30000',
        '',
    ].join('\n')
}

/**
 * 兼容旧版 dsh-qq：工作区、表情和宿主工具可能把任意本地路径交给 send_file。
 * Windows 放开存在的盘符根；其他系统放开状态目录、用户目录、临时目录和工作目录。
 */
export function default_local_media_roots({ state_dir, env = process.env } = {}) {
    const list = []
    const add = value => {
        if (typeof value !== 'string' || value.trim() === '') return
        let resolved
        try { resolved = path.resolve(value) } catch { return }
        const key = process.platform === 'win32' ? resolved.toLowerCase() : resolved
        if (!list.some(item => item.key === key)) list.push({ key, value: resolved })
    }
    add(state_dir)
    add(env.DSH_QQ_WORKSPACE_ROOT)
    add(env.DSH_QQ_STICKER_DIR)
    if (env.DSH_HOME) {
        add(path.join(env.DSH_HOME, 'qq-hosts'))
        add(path.join(env.DSH_HOME, 'qq-stickers'))
    }
    add(os.homedir())
    add(os.tmpdir())
    add(process.cwd())
    if (process.platform === 'win32') {
        for (let i = 65; i <= 90; i++) {
            const drive = `${String.fromCharCode(i)}:\\`
            try { if (fs.statSync(drive).isDirectory()) add(drive) } catch { /* no such drive */ }
        }
    }
    return list.map(item => item.value)
}

function strip_ansi(text) {
    return String(text ?? '').replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '')
}

function tail_text(text, limit) {
    const value = String(text ?? '').replace(/\r/g, '')
    return value.length <= limit ? value : value.slice(-limit)
}

function read_json(file) {
    try { return JSON.parse(fs.readFileSync(file, 'utf8')) } catch { return null }
}

function write_private_file(file, text) {
    fs.mkdirSync(path.dirname(file), { recursive: true })
    const temp = `${file}.${process.pid}.${Date.now()}.tmp`
    fs.writeFileSync(temp, text, { encoding: 'utf8', mode: 0o600 })
    try { fs.renameSync(temp, file) } catch (error) {
        try { fs.unlinkSync(temp) } catch { /* ignore */ }
        throw error
    }
}

function pid_alive(pid) {
    const value = Number(pid)
    if (!Number.isInteger(value) || value <= 1) return false
    try { process.kill(value, 0); return true } catch (error) { return error?.code === 'EPERM' }
}

function wait(ms) { return new Promise(resolve => setTimeout(resolve, ms)) }

export class NapukettoRuntime {
    constructor(options = {}) {
        if (typeof options.state_dir !== 'string' || options.state_dir.trim() === '') {
            throw new Error('NapukettoRuntime requires state_dir')
        }
        this.state_dir = path.resolve(options.state_dir)
        this.env = { ...process.env, ...(options.env ?? {}) }
        this.paths = runtime_paths(this.state_dir)
        this.options = options
        this.on_connection = typeof options.on_connection === 'function' ? options.on_connection : null
        this.node_info = options.node_info ?? inspect_node(this.env)
        this.pnpm_info = options.pnpm_info ?? inspect_pnpm(this.node_info, this.env)
        this._spawn = options.spawn_fn ?? spawn
        this._spawn_sync = options.spawn_sync_fn ?? spawnSync
        this.busy = ''
        this.last_error = ''
        this.supported = process.platform === 'win32' || process.platform === 'linux'
    }

    _process_env(extra = {}) {
        const env = { ...this.env, ...extra, NO_COLOR: '1', NAPUKETTO_CONFIG: this.paths.config }
        delete env.NAPUKETTO_CONFIG_JSON
        return env
    }

    _installed_version() {
        const pkg = read_json(this.paths.package_json)
        return typeof pkg?.version === 'string' ? pkg.version : ''
    }

    _is_installed() {
        return fs.existsSync(this.paths.cli) && this._installed_version() === NAPUKETTO_VERSION
    }

    _managed_uin() {
        try {
            const text = fs.readFileSync(this.paths.config, 'utf8')
            const match = /\[\[accounts\]\][\s\S]*?^qq\s*=\s*"(\d{5,11})"/m.exec(text)
            return match ? match[1] : ''
        } catch { return '' }
    }

    _endpoint() {
        const value = read_json(this.paths.endpoint)
        if (value === null || typeof value !== 'object') return null
        if (typeof value.url !== 'string' || typeof value.token !== 'string' || typeof value.uin !== 'string') return null
        return value
    }

    _process_state() {
        const layout = this.paths
        const supervisor = read_json(path.join(layout.data, 'supervisor.json'))
        const supervisor_pid = Number(supervisor?.pid ?? 0)
        const accounts = []
        const seen = new Set()
        const add_account = (uin, pid, source) => {
            const id = String(uin ?? '')
            if (!/^\d{5,11}$/.test(id) || seen.has(id)) return
            seen.add(id)
            const numeric = Number(pid ?? 0)
            accounts.push({ uin: id, pid: numeric, alive: pid_alive(numeric), source })
        }
        if (Array.isArray(supervisor?.accounts)) {
            for (const item of supervisor.accounts) add_account(item?.uin ?? item?.qq, item?.pid, 'supervisor')
        }
        try {
            for (const entry of fs.readdirSync(layout.data, { withFileTypes: true })) {
                if (!entry.isDirectory() || !/^\d{5,11}$/.test(entry.name)) continue
                const raw = read_json(path.join(layout.data, entry.name, 'runtime.json'))
                if (raw !== null) add_account(entry.name, raw.pid ?? raw.process?.pid, 'runtime')
            }
        } catch { /* data dir not created yet */ }
        return {
            supervisor_alive: pid_alive(supervisor_pid),
            supervisor_pid,
            accounts,
        }
    }

    _qr_path(process_state) {
        const uin = this._endpoint()?.uin
            || process_state.accounts.find(item => item.alive)?.uin
            || process_state.accounts[0]?.uin
            || this._managed_uin()
        if (uin === '') return null
        const file = path.join(this.paths.data, uin, 'cache', 'qr', 'qrcode.png')
        try {
            const stat = fs.statSync(file)
            if (!stat.isFile() || stat.size <= 0) return null
            return { path: file, mtime_ms: Math.round(stat.mtimeMs), uin }
        } catch { return null }
    }

    _tail_logs(limit = 2400) {
        const candidates = [
            this.paths.log_file,
            path.join(this.paths.data, 'napuketto.log'),
        ]
        try {
            for (const entry of fs.readdirSync(this.paths.data, { withFileTypes: true })) {
                if (entry.isDirectory() && /^\d{5,11}$/.test(entry.name)) {
                    candidates.push(path.join(this.paths.data, entry.name, 'logs', 'napuketto.log'))
                }
            }
        } catch { /* no data dir */ }
        let newest = null
        for (const file of candidates) {
            try {
                const stat = fs.statSync(file)
                if (stat.isFile() && (newest === null || stat.mtimeMs > newest.mtimeMs)) newest = { file, mtimeMs: stat.mtimeMs, size: stat.size }
            } catch { /* not present */ }
        }
        if (newest === null) return ''
        let fd = null
        try {
            fd = fs.openSync(newest.file, 'r')
            const length = Math.min(newest.size, 8192)
            const buffer = Buffer.alloc(length)
            fs.readSync(fd, buffer, 0, length, newest.size - length)
            return tail_text(strip_ansi(buffer.toString('utf8')), limit).trim()
        } catch { return '' }
        finally { if (fd !== null) { try { fs.closeSync(fd) } catch { /* ignore */ } } }
    }

    async status({ connected = false } = {}) {
        const process_state = this._process_state()
        const installed = this._is_installed()
        const qr = this._qr_path(process_state)
        const account = process_state.accounts.find(item => item.alive) ?? process_state.accounts[0] ?? null
        const any_alive = process_state.supervisor_alive || process_state.accounts.some(item => item.alive)
        let state = 'stopped'
        if (this.busy === 'install') state = 'installing'
        else if (this.busy === 'start') state = 'starting'
        else if (this.busy === 'stop') state = 'stopping'
        else if (!this.supported) state = 'unsupported'
        else if (!this.node_info.ok) state = 'missing_node'
        else if (!installed) state = this.pnpm_info.ok ? 'not_installed' : 'missing_pnpm'
        else if (any_alive) {
            if (connected) state = 'online'
            else if (account?.alive && qr !== null) state = 'waiting_scan'
            else if (account?.alive) state = 'starting'
            else state = 'restarting'
        }
        return {
            supported: this.supported,
            platform: process.platform,
            node: { ok: this.node_info.ok, version: this.node_info.version, error: this.node_info.error },
            pnpm: { ok: this.pnpm_info.ok, error: this.pnpm_info.error },
            installed,
            target_version: NAPUKETTO_VERSION,
            installed_version: this._installed_version(),
            uin: account?.uin || this._endpoint()?.uin || this._managed_uin(),
            supervisor: { alive: process_state.supervisor_alive, pid: process_state.supervisor_pid },
            account: account === null ? null : { alive: account.alive, pid: account.pid },
            connected: Boolean(connected),
            state,
            busy: this.busy,
            qr: qr === null ? { available: false } : { available: true, updated_ms: qr.mtime_ms },
            error: this.last_error,
            logs: this._tail_logs(),
        }
    }

    read_qr() {
        const qr = this._qr_path(this._process_state())
        if (qr === null) return null
        try { return { ...qr, data: fs.readFileSync(qr.path) } } catch { return null }
    }

    _run_command(command, args, { timeoutMs = 300000, env = this._process_env(), cwd } = {}) {
        return new Promise(resolve => {
            let child
            let stdout = ''
            let stderr = ''
            let settled = false
            let timed_out = false
            const finish = result => {
                if (settled) return
                settled = true
                clearTimeout(timer)
                resolve({ stdout, stderr, timed_out, ...result })
            }
            try {
                child = this._spawn(command, args, {
                    cwd,
                    env,
                    windowsHide: true,
                    stdio: ['ignore', 'pipe', 'pipe'],
                })
            } catch (error) {
                resolve({ code: -1, stdout: '', stderr: String(error?.message ?? error), timed_out: false })
                return
            }
            const timer = setTimeout(() => {
                timed_out = true
                try { child.kill() } catch { /* ignore */ }
                finish({ code: -1, signal: 'timeout' })
            }, timeoutMs)
            child.stdout?.on('data', chunk => { stdout = tail_text(stdout + chunk.toString('utf8'), 20000) })
            child.stderr?.on('data', chunk => { stderr = tail_text(stderr + chunk.toString('utf8'), 20000) })
            child.once('error', error => finish({ code: -1, signal: null, stderr: stderr + String(error?.message ?? error) }))
            child.once('close', (code, signal) => finish({ code: code ?? -1, signal }))
        })
    }

    _failed(prefix, result) {
        const detail = tail_text(strip_ansi(`${result.stderr}\n${result.stdout}`).trim(), 700)
        const suffix = result.timed_out ? '（操作超时）' : detail === '' ? '' : `：${detail}`
        return new Config_error(`${prefix}${suffix}`)
    }

    async _install_internal() {
        if (!this.supported) throw new Config_error('内置运行时目前只支持 Windows 和 Linux')
        if (!this.node_info.ok) throw new Config_error(this.node_info.error)
        if (!this.pnpm_info.ok) throw new Config_error(this.pnpm_info.error)
        const layout = this.paths
        fs.mkdirSync(layout.app, { recursive: true })
        write_private_file(layout.manifest, `${JSON.stringify({
            name: 'dsh-qq-napuketto-runtime',
            private: true,
            description: 'Managed by dsh-qq; not a workspace package.',
            dependencies: { [NAPUKETTO_PACKAGE]: NAPUKETTO_VERSION },
        }, null, 2)}\n`)
        const add_args = [
            'add',
            `${NAPUKETTO_PACKAGE}@${NAPUKETTO_VERSION}`,
            '--registry',
            NAPUKETTO_REGISTRY,
            '--reporter=append-only',
        ]
        const command = this.pnpm_info.kind === 'node' ? this.node_info.path : this.pnpm_info.path
        const args = this.pnpm_info.kind === 'node' ? [this.pnpm_info.path, ...add_args] : add_args
        const result = await this._run_command(command, args, {
            cwd: layout.app,
            env: this._process_env({ npm_config_registry: NAPUKETTO_REGISTRY }),
            timeoutMs: 300000,
        })
        if (result.code !== 0) throw this._failed('Napuketto 下载失败', result)
        if (!this._is_installed()) throw new Config_error('Napuketto 下载完成，但没有找到可用的 CLI 入口；请查看日志')
        return { installed: true, version: NAPUKETTO_VERSION }
    }

    _run_exclusive(kind, task) {
        if (this.busy !== '') throw new Config_error('Napuketto 正在处理上一个操作，请稍候')
        this.busy = kind
        this.last_error = ''
        return Promise.resolve()
            .then(task)
            .catch(error => {
                this.last_error = error?.message ?? String(error)
                throw error
            })
            .finally(() => { this.busy = '' })
    }

    install() {
        return this._run_exclusive('install', async () => {
            if (this._is_installed()) return { installed: true, version: NAPUKETTO_VERSION }
            return this._install_internal()
        })
    }

    async _stop_internal() {
        const layout = this.paths
        const alive_ids = state => state.supervisor_alive || state.accounts.some(item => item.alive)
        let state = this._process_state()
        if (!alive_ids(state)) return { stopped: true, already: true }
        if (this.node_info.ok && fs.existsSync(layout.cli)) {
            await this._run_command(this.node_info.path, [
                layout.cli, '--data-dir', layout.data, '--no-interactive', 'stop',
            ], { cwd: layout.root, env: this._process_env(), timeoutMs: 20000 })
            for (let i = 0; i < 25; i++) {
                if (!alive_ids(this._process_state())) return { stopped: true }
                await wait(200)
            }
        }
        state = this._process_state()
        for (const account of state.accounts) {
            if (account.alive) { try { process.kill(account.pid, 'SIGTERM') } catch { /* already gone */ } }
        }
        if (state.supervisor_alive) { try { process.kill(state.supervisor_pid, 'SIGTERM') } catch { /* already gone */ } }
        for (let i = 0; i < 10; i++) {
            if (!alive_ids(this._process_state())) return { stopped: true }
            await wait(200)
        }
        throw new Config_error('Napuketto 没有在预期时间内停止，请查看日志后重试')
    }

    stop() {
        return this._run_exclusive('stop', async () => this._stop_internal())
    }

    start({ botUin, local_media_roots } = {}) {
        return this._run_exclusive('start', async () => {
            const checked = check_uin(botUin)
            if (!checked.ok) throw new Config_error(checked.error, 'onebot.botUin')
            const uin = checked.value
            if (!this.supported) throw new Config_error('内置运行时目前只支持 Windows 和 Linux')
            if (!this.node_info.ok) throw new Config_error(this.node_info.error)
            if (!this._is_installed()) await this._install_internal()
            const layout = this.paths
            const process_state = this._process_state()
            const running = process_state.supervisor_alive || process_state.accounts.some(item => item.alive)
            if (running) {
                const endpoint = this._endpoint()
                const active_uin = process_state.accounts.find(item => item.alive)?.uin || endpoint?.uin || this._managed_uin()
                if (active_uin === uin && endpoint !== null && endpoint.uin === uin) {
                    const connection = { url: endpoint.url, token: endpoint.token, botUin: uin }
                    apply_onebot_connection(this.state_dir, connection, this.env)
                    await this.on_connection?.(connection)
                    return { reused: true, uin }
                }
                await this._stop_internal()
            }
            const token = randomBytes(24).toString('hex')
            const port = await find_free_port(NAPUKETTO_PORT)
            const url = `ws://127.0.0.1:${port}/`
            const roots = Array.isArray(local_media_roots)
                ? local_media_roots
                : default_local_media_roots({ state_dir: this.state_dir, env: this.env })
            const toml = render_napuketto_toml({
                uin,
                token,
                port,
                data_dir: layout.data,
                log_file: layout.log_file,
                local_media_roots: roots,
            })
            fs.mkdirSync(layout.root, { recursive: true })
            write_private_file(layout.config, toml)
            write_private_file(layout.endpoint, `${JSON.stringify({ uin, url, token, port }, null, 2)}\n`)
            const connection = { url, token, botUin: uin }
            apply_onebot_connection(this.state_dir, connection, this.env)

            let child
            let exit_code = null
            try {
                child = this._spawn(this.node_info.path, [
                    layout.cli, '--data-dir', layout.data, '--no-interactive',
                ], {
                    cwd: layout.root,
                    env: this._process_env(),
                    detached: true,
                    stdio: 'ignore',
                    windowsHide: true,
                })
                child.once('exit', code => { exit_code = code ?? -1 })
                child.once('error', () => { exit_code = -1 })
                child.unref()
            } catch (error) {
                throw new Config_error(`Napuketto 启动失败：${error?.message ?? error}`)
            }
            for (let i = 0; i < 40; i++) {
                await wait(250)
                const next = this._process_state()
                if (next.supervisor_alive || next.accounts.some(item => item.alive)) {
                    await this.on_connection?.(connection)
                    return { reused: false, uin }
                }
                if (exit_code !== null) break
            }
            const detail = this._tail_logs(500)
            throw new Config_error(`Napuketto 启动失败${detail === '' ? '' : `：${detail}`}`)
        })
    }

    /** 插件卸载/DSH 退出时同步停掉本实例启动的 Napuketto，避免留下后台 QQ 登录。 */
    shutdown_sync() {
        try {
            const state = this._process_state()
            if (!state.supervisor_alive && !state.accounts.some(item => item.alive)) return
            if (!this.node_info.ok || !fs.existsSync(this.paths.cli)) return
            this._spawn_sync(this.node_info.path, [
                this.paths.cli, '--data-dir', this.paths.data, '--no-interactive', 'stop',
            ], {
                cwd: this.paths.root,
                env: this._process_env(),
                timeout: 12000,
                windowsHide: true,
                stdio: 'ignore',
            })
        } catch { /* best effort while the host is shutting down */ }
    }
}
