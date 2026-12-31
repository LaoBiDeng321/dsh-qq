import fs from 'node:fs'
import { Config_error, read_config, resolve_state_dir, save_config } from './config.mjs'
import { EVENT_FAMILY_LABELS, EVENT_LABELS } from '../wake/events.mjs'

export const API_PREFIX = '/dsh-qq/api'
const MAX_BODY = 256 * 1024
const PACKAGE = JSON.parse(fs.readFileSync(new URL('../../package.json', import.meta.url), 'utf8'))
const REPOSITORY = String(PACKAGE.repository?.url ?? '').replace(/\.git$/, '')

/** 事件选项由事件引擎的标签表生成，前端不再硬编码事件键。 */
export function event_options() {
  return [...Object.entries(EVENT_LABELS), ...Object.entries(EVENT_FAMILY_LABELS)]
    .map(([value, label]) => ({ value, label }))
}

export function with_event_options(payload) {
  return { ...payload, event_options: event_options() }
}

/** 设置页顶部展示的插件信息，直接读已安装包的清单，改版本号不用再改前端。 */
export function plugin_info() {
  return {
    name: PACKAGE.name,
    version: PACKAGE.version,
    description: PACKAGE.description,
    repository: REPOSITORY,
  }
}

export function with_plugin_info(payload) {
  return { ...payload, plugin: plugin_info() }
}

function send_json(res, status, payload) {
  if (res.headersSent) {
    try { res.end() } catch { /* already closed */ }
    return
  }
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  })
  res.end(JSON.stringify(payload))
}

/** Extra CSRF marker on writes; the Host/Origin fence is enforced by connection.admit. */
function csrf_marker_missing(req) {
  return (req.method ?? 'GET') !== 'GET' && String(req.headers['x-requested-with'] ?? '') === ''
}

function admit(connection, req, res) {
  if (!connection || typeof connection.admit !== 'function') {
    send_json(res, 503, { error: 'DSH 请求校验尚未就绪，请稍后重试' })
    return false
  }
  let verdict
  try {
    verdict = connection.admit(req)
  } catch {
    send_json(res, 503, { error: 'DSH 请求校验尚未就绪，请稍后重试' })
    return false
  }
  if (verdict !== null && typeof verdict === 'object' && 'rejection' in verdict) {
    const status = Number.isInteger(verdict.rejection) ? verdict.rejection : 403
    send_json(res, status, { error: '当前窗口未通过 DSH 请求校验，请在 DSH 窗口里打开本页' })
    return false
  }
  return true
}

function read_body(req) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    req.on('data', chunk => {
      size += chunk.length
      if (size > MAX_BODY) {
        reject(new Config_error('提交的数据过大'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    req.on('error', reject)
  })
}

function route_of(raw_url) {
  let pathname
  try { pathname = new URL(raw_url ?? '/', 'http://local').pathname } catch { pathname = '/' }
  if (pathname === API_PREFIX) return '/'
  if (pathname.startsWith(`${API_PREFIX}/`)) return pathname.slice(API_PREFIX.length)
  return pathname
}

async function handle(req, res, state_dir) {
  if (csrf_marker_missing(req)) {
    send_json(res, 403, { error: '拒绝缺少来源标记的写入请求' })
    return
  }
  const route = route_of(req.url)
  const method = req.method ?? 'GET'
  if (route !== '/config') {
    send_json(res, 404, { error: '接口不存在' })
    return
  }
  if (method === 'GET') {
    send_json(res, 200, with_plugin_info(with_event_options(read_config(state_dir))))
    return
  }
  if (method === 'POST') {
    const type = String(req.headers['content-type'] ?? '').toLowerCase()
    if (!type.startsWith('application/json')) {
      send_json(res, 415, { error: '请求必须是 application/json' })
      return
    }
    const text = await read_body(req)
    let body
    try { body = JSON.parse(text) } catch { throw new Config_error('请求内容不是有效的 JSON') }
    send_json(res, 200, with_plugin_info(with_event_options(save_config(state_dir, body))))
    return
  }
  res.setHeader('allow', 'GET, POST')
  send_json(res, 405, { error: '不支持的请求方法' })
}

/** 把配置页接口挂到 dsh-qq 宿主插件上，直接读写插件实际使用的状态目录。 */
export function register_settings_api(ctx, state_dir = resolve_state_dir(process.env)) {
  ctx.inject(['webServer', 'connection', 'connection:authentication'], web_ctx => {
    web_ctx.effect(() => web_ctx.webServer.register({
      kind: 'prefix',
      path: API_PREFIX,
      auth: 'anonymous',
      handler: (req, res) => {
        if (!admit(web_ctx.connection, req, res)) return
        handle(req, res, state_dir).catch(error => {
          if (error instanceof Config_error) {
            send_json(res, 400, { error: error.message, field: error.field })
            return
          }
          send_json(res, 500, { error: `操作失败：${error?.message ?? '未知错误'}` })
        })
      },
    }), 'dsh-qq: same-origin settings api')
  })
}
