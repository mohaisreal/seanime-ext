import { chromium } from 'playwright'

// One navigation at a time: browser cookies stay on the VPS and a challenge
// cannot race another request using the same browser context.
export class BrowserTransport {
  constructor() { this.context = null; this.browser = null }
  async request(profile) {
    if (!this.browser || !this.browser.isConnected()) {
      this.browser = await chromium.launch({ headless: true })
      const version = this.browser.version()
      this.context = await this.browser.newContext({ serviceWorkers: 'block', userAgent: `Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${version} Safari/537.36` })
      await this.context.addInitScript(() => {
        Object.defineProperty(navigator, 'hardwareConcurrency', { get: () => 4 })
        Object.defineProperty(navigator, 'webdriver', { get: () => undefined })
      })
    }
    const page = await this.context.newPage()
    let status = 200
    page.on('response', response => {
      if (response.request().isNavigationRequest() && response.frame() === page.mainFrame()) status = response.status()
    })
    try {
      await page.route('**/*', route => {
        let url
        try { url = new URL(route.request().url()) } catch { return route.abort() }
        // MangaDex serves its proof-of-work challenge from a separate fixed host.
        const challenge = profile.mangaDexChallenge && url.origin === 'https://mangadex.org' &&
          (url.pathname === '/edge/challenge' || url.pathname.startsWith('/edge/challenge-assets/'))
        return url.origin === profile.origin || challenge ? route.continue() : route.abort()
      })
      const response = await page.goto(profile.url, { waitUntil: 'domcontentloaded', timeout: 30000 })
      if (!response) throw new Error('No response from upstream')
      const deadline = Date.now() + 45000
      while (Date.now() < deadline) {
        if (profile.format === 'html') {
          const html = await page.content()
          if (!/cf-chl-|challenges\.cloudflare\.com|Just a moment\.\.\.|Browser verification|POWBlock/i.test(html)) {
            if (Buffer.byteLength(html) > 2_000_000) throw new Error('Upstream response too large')
            return { status: 200, body: { content: html, upstreamStatus: status } }
          }
        }
        const body = await page.locator('body').innerText({ timeout: 5000 }).catch(() => '')
        let parsed
        try { parsed = JSON.parse(body) } catch { /* A challenge page may still be running. */ }
        if (parsed && typeof parsed === 'object') {
          if (Buffer.byteLength(body) > 2_000_000) throw new Error('Upstream response too large')
          return { status: status >= 400 ? status : 200, body: parsed }
        }
        if (status === 429) return { status: 429, body: { error: 'Upstream rate limit' } }
        await page.waitForTimeout(500)
      }
      throw new Error('Upstream returned a challenge or non-JSON response')
    } finally { await page.close() }
  }
  async close() { await this.browser?.close() }
}
