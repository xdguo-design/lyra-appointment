import pw from 'file:///C:/Users/xdguo/AppData/Roaming/npm/node_modules/playwright/index.js'
const { chromium } = pw
const base = 'https://119.3.216.103/appointment'
const browser = await chromium.launch({ channel: 'msedge', headless: true })
const ctx = await browser.newContext({ ignoreHTTPSErrors: true })
const page = await ctx.newPage()
const bad = []
page.on('response', r => { if (r.status() >= 400) bad.push(`${r.status()} ${r.url()}`) })

// 1. 先取一次当前中心台账行数
const api = async (p) => {
  const j = await page.evaluate(async (u) => (await fetch(u)).json(), p)
  return j
}
await page.goto(base + '/center', { waitUntil: 'networkidle' })
const rowsBefore = (await api('/appointment/api/v1/appointment-center/rows')).data.length

// 2. OPD 预约：选一个号源 → 确认
await page.goto(base + '/opd/medtech-appointment', { waitUntil: 'networkidle' })
await page.locator('button', { hasText: '胸部CT平扫' }).first().click()
await page.locator('button:has-text("08:30-09:00")').click()
const confirm = page.locator('button:has-text("确认诊间预约")')
console.log('confirm enabled:', await confirm.isEnabled())
await confirm.click()
await page.waitForTimeout(1500)
const bodyAfter = await page.locator('body').innerText()
const booked = bodyAfter.includes('APPT-') || bodyAfter.includes('已预约')
console.log('after book, page mentions appointment:', booked)

// 3. 中心台账行数应增加 1（或含新记录）
const rowsAfter = (await api('/appointment/api/v1/appointment-center/rows')).data.length
console.log(`center rows: ${rowsBefore} -> ${rowsAfter}`)

// 4. 分诊台：报到一次
await page.goto(base + '/medtech/triage', { waitUntil: 'networkidle' })
const checkin = page.locator('button:has-text("报到")').first()
if (await checkin.count()) { await checkin.click(); await page.waitForTimeout(800); console.log('triage checkin clicked') }
const triageText = await page.locator('body').innerText()
console.log('triage mentions 排队/候检:', triageText.includes('排队') || triageText.includes('候检'))

console.log('BAD:', bad.length ? bad : 'none')
await browser.close()
