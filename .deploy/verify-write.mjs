import pw from 'file:///C:/Users/xdguo/AppData/Roaming/npm/node_modules/playwright/index.js'
const { chromium } = pw
const base = 'https://119.3.216.103/appointment'
const browser = await chromium.launch({ channel: 'msedge', headless: true })
const ctx = await browser.newContext({ ignoreHTTPSErrors: true })
const page = await ctx.newPage()
const bad = []
page.on('response', r => { if (r.status() >= 400) bad.push(`${r.status()} ${r.url()}`) })

await page.goto(base + '/opd/medtech-appointment', { waitUntil: 'networkidle' })
const before = await page.locator('body').innerText()
// find the slot buttons and book flow
const bookBtns = page.locator('button:has-text("选择")')
console.log('select buttons:', await bookBtns.count())
const buttons = await page.locator('button').allInnerTexts()
console.log('buttons:', JSON.stringify(buttons.slice(0, 25)))
console.log('has 未预约:', before.includes('未预约'), '| has 已预约:', before.includes('已预约'))
console.log('BAD:', bad.length ? bad : 'none')
await browser.close()
