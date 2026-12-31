import os from 'node:os'
import path from 'node:path'
import { mkdir, writeFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { DEFAULT_FONT_SIZE, DEFAULT_MAX_PAGE_HEIGHT, PAGE_PADDING, buildMarkdownHtml, normalizeTheme, resolveTheme, normalizeWidth } from './render_theme.mjs'
import { paginateByHeadings } from './render_paginate.mjs'
import { CdpConnection, launchBrowser, pruneOldRenders, removeDirWithRetry, resolveBrowserPath } from './render_browser.mjs'
import { prepare_page_script, MEASURE_SCRIPT_V2 } from './render_scripts.mjs'
import { build_stage_html } from './render_stage.mjs'

export * from './render_theme.mjs'
export { paginateByHeadings, paginateBlocks } from './render_paginate.mjs'
export { resolveBrowserPath } from './render_browser.mjs'

/**
 * 渲染 Markdown 为若干张 PNG，返回文件路径数组。
 * options: { outputDir, width, maxPageHeight, theme, fontSize, baseHref, browserPath, env, timeoutMs }
 */
export async function renderMarkdownImages(markdown, options = {}) {
    const width = normalizeWidth(options.width)
    const maxPageHeight = Math.max(200, Math.floor(Number(options.maxPageHeight ?? DEFAULT_MAX_PAGE_HEIGHT) || DEFAULT_MAX_PAGE_HEIGHT))
    const maxContentHeight = Math.max(200, maxPageHeight - PAGE_PADDING * 2)
    const requestedTheme = normalizeTheme(options.theme)
    const fontSize = Math.max(16, Math.min(40, Math.floor(Number(options.fontSize ?? DEFAULT_FONT_SIZE) || DEFAULT_FONT_SIZE)))
    const timeoutMs = Math.max(5000, Number(options.timeoutMs ?? 30000) || 30000)
    const browser = String(options.browserPath ?? '').trim() || resolveBrowserPath(options.env ?? process.env)
    if (!browser) {
        throw new Error('没有找到 Chrome / Edge，无法把 Markdown 渲染成图片（可设置环境变量 DSH_QQ_BROWSER）')
    }
    const baseDir = options.outputDir || path.join(os.tmpdir(), 'dsh-qq-rendered')
    await mkdir(baseDir, { recursive: true })
    await pruneOldRenders(baseDir)
    const jobDir = path.join(baseDir, `md-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`)
    await mkdir(jobDir, { recursive: true })
    const htmlFile = path.join(jobDir, 'page.html')

    let session = null
    let conn = null
    let jobDirCleanup = false
    try {
        session = await launchBrowser(browser, Math.min(timeoutMs, 20000))
        conn = await CdpConnection.connect(session.wsUrl, Math.min(timeoutMs, 10000))
        const { targetId } = await conn.send('Target.createTarget', { url: 'about:blank' })
        const { sessionId } = await conn.send('Target.attachToTarget', { targetId, flatten: true })
        await conn.send('Page.enable', {}, sessionId)
        await conn.send('Emulation.setDeviceMetricsOverride', { width, height: 1200, deviceScaleFactor: 1, mobile: false }, sessionId)
        // system 主题在每次截图时实时询问系统深浅色偏好，不把解析结果写回配置。
        let theme = resolveTheme(requestedTheme)
        if (requestedTheme === 'system') {
            const scheme = await conn.send('Runtime.evaluate', {
                expression: "matchMedia('(prefers-color-scheme: dark)').matches",
                returnByValue: true,
            }, sessionId)
            theme = scheme?.result?.value === true ? 'dark' : 'light'
        }
        await writeFile(htmlFile, buildMarkdownHtml(markdown, { width, theme, fontSize, baseHref: options.baseHref }), 'utf8')
        const loaded = conn.waitFor('Page.loadEventFired', { sessionId, timeoutMs })
        await conn.send('Page.navigate', { url: pathToFileURL(htmlFile).href }, sessionId)
        await loaded
        const original = await conn.send('Runtime.evaluate', {
            expression: "document.querySelector('.md-page')?.innerHTML ?? ''",
            returnByValue: true,
        }, sessionId)
        const originalInnerHtml = String(original?.result?.value ?? '')
        await conn.send('Runtime.evaluate', {
            expression: prepare_page_script(maxContentHeight, theme, fontSize),
            returnByValue: true,
        }, sessionId)
        const evaluated = await conn.send('Runtime.evaluate', { expression: MEASURE_SCRIPT_V2, returnByValue: true }, sessionId)
        const metrics = evaluated?.result?.value
        if (!metrics || !Array.isArray(metrics.blocks)) throw new Error('测量页面高度失败')
        const totalHeight = Math.ceil(Number(metrics.height) || 0)
        // paginate === false：整篇不分张，直接截成一张长图（QQ 会压成缩略图，但排版不会被打断）。
        const pages = options.paginate === false
            ? (totalHeight > 0 ? [{ top: 0, height: totalHeight }] : [])
            : paginateByHeadings(metrics.blocks, totalHeight, maxContentHeight, options.paginateMode)
        if (pages.length === 0) throw new Error('页面没有内容')
        const stageFile = path.join(jobDir, 'stage.html')
        await writeFile(stageFile, build_stage_html(originalInnerHtml, pages, {
            width,
            theme,
            fontSize,
            maxPageHeight: maxContentHeight,
            baseHref: options.baseHref,
        }), 'utf8')
        const image_height_of = (page) => page.height + PAGE_PADDING * 2
        const stageHeight = pages.reduce((sum, page) => sum + image_height_of(page), 0)
        // 把所有分页竖着排进舞台，再把视口拉到舞台高度；每页只裁自己那一段。
        await conn.send('Emulation.setDeviceMetricsOverride', {
            width,
            height: Math.max(1200, stageHeight + 16),
            deviceScaleFactor: 1,
            mobile: false,
        }, sessionId)
        const stageLoaded = conn.waitFor('Page.loadEventFired', { sessionId, timeoutMs })
        await conn.send('Page.navigate', { url: pathToFileURL(stageFile).href }, sessionId)
        await stageLoaded
        const renderedCount = await conn.send('Runtime.evaluate', {
            expression: "document.querySelectorAll('.md-shot-page').length",
            returnByValue: true,
        }, sessionId)
        if (Number(renderedCount?.result?.value) !== pages.length) throw new Error('分页舞台构建失败')
        const files = []
        let offsetY = 0
        for (let index = 0; index < pages.length; index += 1) {
            const page = pages[index]
            const imageHeight = image_height_of(page)
            const shot = await conn.send('Page.captureScreenshot', {
                format: 'png',
                clip: { x: 0, y: offsetY, width, height: imageHeight, scale: 1 },
                fromSurface: true,
            }, sessionId)
            if (!shot?.data) throw new Error('截图返回为空')
            const file = path.join(jobDir, `markdown-${index + 1}.png`)
            await writeFile(file, Buffer.from(shot.data, 'base64'))
            files.push(file)
            offsetY += imageHeight
        }
        return files
    } catch (error) {
        jobDirCleanup = true
        throw error
    } finally {
        try { if (conn) conn.close() } catch { /* ignore */ }
        try { session?.child.kill() } catch { /* ignore */ }
        if (session !== null) await removeDirWithRetry(session.profileDir)
        if (jobDirCleanup) await removeDirWithRetry(jobDir)
    }
}
