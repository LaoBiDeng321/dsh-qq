import { execFile } from 'node:child_process'

/**
 * 用一次性子进程算向量：进程退出就把模型内存还回去（这台机器跑久了会关机，不能常驻）。
 * 串行由调用方保证——同一时刻只允许一个子进程。
 */
export function makeEmbedder({ node, script, timeoutMs = 30000 }) {
    return function embed(kind, value) {
        const flag = kind === 'image' ? '--image' : '--text'
        return new Promise((resolve, reject) => {
            execFile(
                node,
                [script, flag, String(value)],
                { timeout: timeoutMs, windowsHide: true, maxBuffer: 8 * 1024 * 1024 },
                (error, stdout, stderr) => {
                    if (error !== null) {
                        reject(new Error(`embed ${kind} 失败：${String(stderr ?? '').slice(-200) || error.message}`))
                        return
                    }
                    const line = String(stdout ?? '').trim().split('\n').filter(item => item.trim() !== '').pop() ?? ''
                    let payload
                    try {
                        payload = JSON.parse(line)
                    }
                    catch {
                        reject(new Error(`embed 输出不是 JSON：${line.slice(0, 160)}`))
                        return
                    }
                    if (payload.ok !== true) {
                        reject(new Error(`embed 失败：${payload.error ?? 'unknown'}`))
                        return
                    }
                    resolve({ vector: Buffer.from(String(payload.vector ?? ''), 'base64'), dim: Number(payload.dim ?? 0) })
                },
            )
        })
    }
}
