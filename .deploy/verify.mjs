// 远程验证：远程 9 条路由渲染 + console error/4xx 巡检
// 用法：node verify.mjs
import pw from 'file:///C:/Users/xdguo/AppData/Roaming/npm/node_modules/playwright/index.js'
const { chromium } = pw

const base = 'https://119.3.216.103/appointment'
const browser = await chromium.launch({ channel: 'msedge', headless: true })
const ctx = await browser.newContext({ ignoreHTTPSErrors: true })
const page = await ctx.newPage()
const errors = []
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()) })
page.on('pageerror', e => errors.push('pageerror: ' + e.message))
const bad = []
page.on('response', r => { if (r.status() >= 400) bad.push(`${r.status()} ${r.url()}`) })

const routes = ['/center', '/opd/medtech-appointment', '/ipd/medtech-appointment', '/nurse/medtech-modify', '/medtech/triage', '/bed-reservation', '/companion-booking']
for (const r of routes) {
  await page.goto(base + r, { waitUntil: 'networkidle' })
  const h = await page.locator('h1, .page-header h1, .page-header').first().innerText().catch(() => '')
  const rows = await page.locator('table tbody tr').count()
  console.log(`ROUTE ${r}: "${h.split('\n')[0].slice(0, 40)}" rows=${rows}`)
}

for (const r of ['/embed/opd-medtech-appointment?patientId=P008912', '/embed/ipd-medtech-appointment?patientId=ZY2026120105']) {
  await page.goto(base + r, { waitUntil: 'networkidle' })
  const sidebar = await page.locator('.sidebar').count()
  const text = (await page.locator('body').innerText()).slice(0, 80).replace(/\n/g, ' ')
  console.log(`EMBED ${r}: sidebar=${sidebar} "${text}"`)
}

console.log('CONSOLE_ERRORS:', errors.length ? errors : 'none')
console.log('BAD_RESPONSES:', bad.length ? bad : 'none')
await browser.close()
