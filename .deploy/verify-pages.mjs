import pw from 'file:///C:/Users/xdguo/AppData/Roaming/npm/node_modules/playwright/index.js'
const { chromium } = pw

const base = process.env.BASE || 'https://119.3.216.103/appointment'
const browser = await chromium.launch({ channel: 'msedge', headless: true })
const ctx = await browser.newContext({ ignoreHTTPSErrors: true })
const page = await ctx.newPage()
const errors = []
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message))
const bad = []
page.on('response', (r) => { if (r.status() >= 400) bad.push(`${r.status()} ${r.url()}`) })

// 1) 设备字典页
await page.goto(base + '/device-dict', { waitUntil: 'networkidle' })
console.log('DICT types:', await page.locator('.dict-type').count())
await page.locator('.dict-type').first().click()
await page.waitForTimeout(400)
console.log('DICT positions rows:', await page.locator('table tbody tr').count())
await page.locator('.subtab', { hasText: '检查方法管理' }).click()
await page.waitForTimeout(300)
console.log('DICT methods rows:', await page.locator('table tbody tr').count())

// 2) 服务组维护
await page.goto(base + '/appt-groups', { waitUntil: 'networkidle' })
console.log('GROUP orgs:', await page.locator('.ag-org').count(), 'items:', await page.locator('.ag-item').count())
await page.locator('.ag-item').first().click()
await page.waitForTimeout(500)
console.log('GROUP tabs:', await page.locator('.subtab').allInnerTexts())
console.log('GROUP channel cards:', await page.locator('.ag-channel').count())
// 切到注意事项
await page.locator('.subtab', { hasText: '注意事项' }).click()
await page.waitForTimeout(300)
console.log('GROUP notice rows:', await page.locator('table tbody tr').count())
// 切到检查项目
await page.locator('.subtab', { hasText: '检查项目管理' }).click()
await page.waitForTimeout(300)
console.log('GROUP item rows:', await page.locator('table tbody tr').count())
// 登记人员
await page.locator('.subtab', { hasText: '登记人员' }).click()
await page.waitForTimeout(300)
console.log('GROUP staff tags:', await page.locator('.ag-staff-tags .tag').count())

// 3) 排班台
await page.goto(base + '/medtech-schedule', { waitUntil: 'networkidle' })
console.log('SCHED groups:', await page.locator('.ms-group-item').count())
console.log('SCHED week rows:', await page.locator('.ms-week-row').count())
console.log('SCHED blocks:', await page.locator('.ms-block').count())
console.log('SCHED stats:', await page.locator('.stat-card .stat-val').allInnerTexts())
// 切列表视图
await page.locator('.seg-btn', { hasText: '列表' }).click()
await page.waitForTimeout(300)
console.log('SCHED table rows:', await page.locator('.ms-body tbody tr').count())
// 打开模板抽屉
await page.locator('.seg-btn', { hasText: '时间轴' }).click()
await page.locator('button', { hasText: '编辑模板' }).click()
await page.waitForTimeout(400)
console.log('SCHED template periods:', await page.locator('.period-row').count())
await page.locator('.drawer-head .modal-x').click()
await page.waitForTimeout(200)
// 节假日抽屉
await page.locator('button', { hasText: '节假日 / 串休' }).click()
await page.waitForTimeout(500)
console.log('SCHED holiday drawer open:', await page.locator('.holiday-form').count())
await page.locator('.drawer-head .modal-x').click()

// 4) 原有页面回归
for (const route of ['/center', '/opd/medtech-appointment', '/medtech/triage', '/bed-reservation', '/companion-booking', '/nurse/medtech-modify']) {
  await page.goto(base + route, { waitUntil: 'networkidle' })
  const header = await page.locator('.page-title').first().innerText().catch(() => '')
  console.log(`REG ${route}: ${header.slice(0, 30)}`)
}

console.log('CONSOLE_ERRORS:', errors.length ? errors.slice(0, 5) : 'none')
console.log('BAD:', bad.length ? bad.slice(0, 5) : 'none')
await browser.close()
