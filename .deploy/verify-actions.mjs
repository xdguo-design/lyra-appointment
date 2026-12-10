import pw from 'file:///C:/Users/xdguo/AppData/Roaming/npm/node_modules/playwright/index.js'
const { chromium } = pw

const base = process.env.BASE || 'https://119.3.216.103/appointment'
const browser = await chromium.launch({ channel: 'msedge', headless: true })
const ctx = await browser.newContext({ ignoreHTTPSErrors: true })
const page = await ctx.newPage()
const bad = []
page.on('response', (r) => { if (r.status() >= 400 && !r.url().includes('favicon')) bad.push(`${r.status()} ${r.url()}`) })

const apiGet = async (p) => page.evaluate(async (u) => (await fetch(u)).json(), base + p)

// ---- 1. 设备字典：新增设备类型 ----
await page.goto(base + '/device-dict', { waitUntil: 'networkidle' })
const beforeTypes = (await apiGet('/api/v1/medtech-dict/device-types')).data.rows.length
await page.locator('.pane-head button', { hasText: '+ 添加' }).click()
await page.waitForTimeout(300)
await page.locator('.modal-body input[type=number]').fill('128')
await page.locator('.modal-body input[placeholder*="螺旋CT"]').fill('介入设备')
await page.locator('.modal-foot button.btn-primary').click()
await page.waitForTimeout(900)
const afterTypes = (await apiGet('/api/v1/medtech-dict/device-types')).data.rows.length
console.log(`DICT add type: ${beforeTypes} -> ${afterTypes}`)
console.log('DICT new type visible:', (await page.locator('.dict-type').allInnerTexts()).some((t) => t.includes('介入设备')))

// 新增部位
await page.locator('.dict-type', { hasText: '介入设备' }).click()
await page.waitForTimeout(400)
await page.locator('.dict-toolbar button', { hasText: '+ 添加部位' }).click()
await page.waitForTimeout(300)
await page.locator('.modal-body input[placeholder*="POS-CHEST"]').fill('POS-ANEURYSM')
await page.locator('.modal-body .field').nth(1).locator('input').fill('动脉瘤')
await page.locator('.modal-foot button.btn-primary').click()
await page.waitForTimeout(900)
console.log('DICT new position visible:', (await page.locator('table tbody').innerText()).includes('动脉瘤'))

// ---- 2. 服务组：修改预约控制 ----
await page.goto(base + '/appt-groups', { waitUntil: 'networkidle' })
await page.locator('.ag-item').first().click()
await page.waitForTimeout(600)
const delayInput = page.locator('.ag-ch-metrics .input').nth(1)
await delayInput.fill('45')
await page.locator('button', { hasText: '保存预约控制' }).click()
await page.waitForTimeout(1000)
const ct = (await apiGet('/api/v1/medtech-appt-groups/CT-1')).data.group
console.log('GROUP opdDelayMinutes saved:', ct.opdDelayMinutes)
console.log('GROUP banner msg:', await page.locator('.banner-info').innerText().catch(() => '(none)'))

// ---- 3. 排班：改容量 + 停诊 + 恢复 ----
await page.goto(base + '/medtech-schedule', { waitUntil: 'networkidle' })
const ws = (await apiGet('/api/v1/medtech-schedule/workspace')).data
const today = ws.today
const cal = (await apiGet(`/api/v1/medtech-schedule/calendar?groupCode=CT-1&from=${today}&to=${today}`)).data
const firstSlot = cal.days[0].slots[5]
console.log('SCHED before capacity:', firstSlot.canNum, firstSlot.startTime)
// 点时间轴色块 -> 改容量弹窗
await page.locator('.ms-block').nth(5).click()
await page.waitForTimeout(500)
const capInput = page.locator('.modal-body input[type=number]')
await capInput.fill('5')
await page.locator('.modal-foot button.btn-primary').click()
await page.waitForTimeout(1200)
const after = (await apiGet(`/api/v1/medtech-schedule/slots?groupCode=CT-1&date=${today}`)).data.rows
console.log('SCHED after capacity:', after[5]?.canNum, 'slot', after[5]?.startTime)

// 停诊 -> 恢复
await page.locator('button', { hasText: '停诊' }).first().click()
await page.waitForTimeout(300)
await page.locator('.modal-body input[placeholder*="设备检修"]').fill('E2E 测试停诊')
await page.locator('.modal-foot button.btn-danger').click()
await page.waitForTimeout(1200)
const closed = (await apiGet(`/api/v1/medtech-schedule/slots?groupCode=CT-1&date=${today}`)).data.rows
console.log('SCHED closed day slots:', closed.length)
await page.locator('button', { hasText: '恢复出诊' }).click()
await page.waitForTimeout(1200)
const reopened = (await apiGet(`/api/v1/medtech-schedule/slots?groupCode=CT-1&date=${today}`)).data.rows
console.log('SCHED reopened slots:', reopened.length)

// 切服务组
await page.locator('.ms-group-item', { hasText: '超声' }).first().click()
await page.waitForTimeout(1000)
console.log('SCHED switched group blocks:', await page.locator('.ms-block').count())

console.log('BAD:', bad.length ? bad.slice(0, 5) : 'none')
await browser.close()
