<script setup lang="ts">
import { computed, nextTick, onMounted, onBeforeUnmount, reactive, ref, watch } from 'vue'
import PageTipButton from '../components/PageTipButton.vue'
import { medtechDictApi, type MedtechDeviceTypeRow, type MedtechDeviceDetail, type MedtechDictEntryRow } from '../api/medtechDict'
import { attachLiquidGlass, lensSupported, type LiquidGlassHandle } from '../utils/liquidGlass'

const deviceDictTips = [
  '左侧维护设备类型，右侧维护该设备类型下的检查部位与检查方法。',
  '服务组按「部位」或「方法」占号时，将从此处维护的值域中匹配可选项目。',
]

const types = ref<MedtechDeviceTypeRow[]>([])
const selectedCode = ref('')
const detail = ref<MedtechDeviceDetail | null>(null)
const loading = ref(false)
const busy = ref(false)
const activeTab = ref<'positions' | 'methods'>('positions')
const error = ref('')
const message = ref('')

const selected = computed(() => types.value.find((t) => t.typeCode === selectedCode.value) ?? null)

function flash(text: string) {
  message.value = text
  error.value = ''
  window.setTimeout(() => { if (message.value === text) message.value = '' }, 2600)
}

async function run(action: () => Promise<void>) {
  error.value = ''
  try {
    await action()
  } catch (e: unknown) {
    error.value = e instanceof Error ? e.message : '操作失败'
  }
}

async function loadTypes() {
  loading.value = true
  try {
    types.value = (await medtechDictApi.listTypes()).rows
    if (selectedCode.value && !types.value.some((t) => t.typeCode === selectedCode.value)) {
      selectedCode.value = ''
      detail.value = null
    }
  } finally {
    loading.value = false
  }
}

async function loadDetail(code: string) {
  detail.value = await medtechDictApi.detail(code)
}

function selectType(item: MedtechDeviceTypeRow) {
  selectedCode.value = item.typeCode
  void run(() => loadDetail(item.typeCode))
}

async function reload() {
  await run(async () => {
    await loadTypes()
    if (selectedCode.value) await loadDetail(selectedCode.value)
  })
}

// ---- 设备类型 ----

const typeModalOpen = ref(false)
const typeEditing = ref(false)
const typeForm = reactive({ typeCode: '', codeNum: 1, typeName: '', enabled: true })

function openTypeModal(item: MedtechDeviceTypeRow | null) {
  typeEditing.value = item != null
  typeForm.typeCode = item?.typeCode ?? ''
  typeForm.codeNum = item ? (Number(item.typeCode) || 1) : nextFreeCode()
  typeForm.typeName = item?.typeName ?? ''
  typeForm.enabled = item?.enabled ?? true
  typeModalOpen.value = true
}

function nextFreeCode(): number {
  const used = new Set(types.value.map((t) => Number(t.typeCode)).filter((n) => !Number.isNaN(n)))
  let n = 1
  while (used.has(n)) n++
  return n
}

async function submitType() {
  const code = typeEditing.value ? typeForm.typeCode : String(typeForm.codeNum)
  if (!typeForm.typeName.trim()) { error.value = '请填写设备类型名称'; return }
  busy.value = true
  await run(async () => {
    await medtechDictApi.saveType({ typeCode: code, typeName: typeForm.typeName.trim(), enabled: typeForm.enabled })
    flash(typeEditing.value ? '设备类型已更新' : '设备类型已添加')
    typeModalOpen.value = false
    await loadTypes()
    selectedCode.value = code
    await loadDetail(code)
  }).finally(() => { busy.value = false })
}

async function toggleType(enabled: boolean) {
  if (!selected.value) return
  await run(async () => {
    await medtechDictApi.saveType({ typeCode: selected.value!.typeCode, typeName: selected.value!.typeName, enabled })
    await loadTypes()
    flash(enabled ? '已设为有效' : '已设为无效')
  })
}

// ---- 部位 / 方法 ----

type EntryKind = 'positions' | 'methods'

const entryModalOpen = ref(false)
const entryKind = ref<EntryKind>('positions')
const entryEditing = ref(false)
const entryForm = reactive({ code: '', name: '', enabled: true })

const entryTitle = computed(() => {
  const kind = entryKind.value === 'positions' ? '部位' : '方法'
  return entryEditing.value ? `编辑${kind}` : `添加${kind}`
})

function openEntryModal(kind: EntryKind, item: MedtechDictEntryRow | null) {
  entryKind.value = kind
  entryEditing.value = item != null
  entryForm.code = item ? String(item.positionCode ?? item.methodCode ?? '') : ''
  entryForm.name = item ? String(item.positionName ?? item.methodName ?? '') : ''
  entryForm.enabled = item ? item.enabled : true
  entryModalOpen.value = true
}

async function saveEntry(kind: EntryKind, code: string, name: string, enabled: boolean) {
  if (!selectedCode.value) return
  const call = kind === 'positions' ? medtechDictApi.savePosition : medtechDictApi.saveMethod
  await call(selectedCode.value, { entryCode: code, entryName: name, enabled })
  await loadDetail(selectedCode.value)
}

async function submitEntry() {
  if (!selectedCode.value) return
  if (!entryForm.code.trim() || !entryForm.name.trim()) { error.value = '请填写编码与名称'; return }
  busy.value = true
  await run(async () => {
    await saveEntry(entryKind.value, entryForm.code.trim(), entryForm.name.trim(), entryForm.enabled)
    flash(entryEditing.value ? '已保存' : '已添加')
    entryModalOpen.value = false
  }).finally(() => { busy.value = false })
}

async function toggleEntry(kind: EntryKind, code: string, name: string, enabled: boolean) {
  await run(async () => {
    await saveEntry(kind, code, name, enabled)
    flash('已保存')
  })
}

async function removeEntry(kind: EntryKind, code: string) {
  if (!selectedCode.value) return
  await run(async () => {
    const call = kind === 'positions' ? medtechDictApi.deletePosition : medtechDictApi.deleteMethod
    await call(selectedCode.value, code)
    await loadDetail(selectedCode.value)
    flash('已删除')
  })
}

// =========================================================
// 左侧设备类型列表：鼠标滑动玻璃滑块 + 选中项平滑滑动
// =========================================================
const typeListEl = ref<HTMLElement | null>(null)
const typeItemEls = new Map<string, HTMLElement>()

const hoverPill = reactive({
  visible: false,
  canSlide: false,
  top: 0,
  height: 0,
  hx: 50,
  hy: 50,
})

const activePill = reactive({
  visible: false,
  canSlide: false,
  top: 0,
  height: 0,
})

function setTypeItemRef(code: string, el: unknown) {
  if (el instanceof HTMLElement) {
    typeItemEls.set(code, el)
  } else {
    typeItemEls.delete(code)
  }
}

function syncActivePill() {
  const el = selectedCode.value ? typeItemEls.get(selectedCode.value) : undefined
  if (!el) {
    activePill.visible = false
    activePill.canSlide = false
    return
  }
  const wasVisible = activePill.visible
  activePill.top = el.offsetTop
  activePill.height = el.offsetHeight
  activePill.visible = true
  if (!wasVisible) {
    activePill.canSlide = false
    requestAnimationFrame(() => {
      activePill.canSlide = true
    })
  }
}

function onTypeEnter(code: string, e: MouseEvent) {
  const el = typeItemEls.get(code)
  if (!el) return
  const wasVisible = hoverPill.visible
  hoverPill.top = el.offsetTop
  hoverPill.height = el.offsetHeight
  updateHoverGlow(el, e)
  hoverPill.visible = true
  if (!wasVisible) {
    hoverPill.canSlide = false
    requestAnimationFrame(() => {
      hoverPill.canSlide = true
    })
  }
}

function onTypeMove(code: string, e: MouseEvent) {
  const el = typeItemEls.get(code)
  if (!el) return
  if (!hoverPill.visible || hoverPill.top !== el.offsetTop) {
    hoverPill.top = el.offsetTop
    hoverPill.height = el.offsetHeight
    hoverPill.visible = true
  }
  updateHoverGlow(el, e)
}

function updateHoverGlow(el: HTMLElement, e: MouseEvent) {
  const rect = el.getBoundingClientRect()
  if (rect.width <= 0 || rect.height <= 0) return
  hoverPill.hx = Math.round(((e.clientX - rect.left) / rect.width) * 100)
  hoverPill.hy = Math.round(((e.clientY - rect.top) / rect.height) * 100)
}

function onTypeListLeave() {
  hoverPill.visible = false
  hoverPill.canSlide = false
}

watch([selectedCode, types], () => {
  void nextTick(syncActivePill)
})

onMounted(() => {
  void run(loadTypes)
  setupGlass()
})

// =========================================================
// 液态玻璃：三个静态表面挂边缘透镜（Chromium），并按场景采样
// 动态着色（tint 6–22%、饱和保留 ≥0.45，随极光漂移低频复算）
// =========================================================
const MATERIAL_LIGHT = 'blur(2px) saturate(180%) brightness(1.06)'

const pageWrapEl = ref<HTMLElement | null>(null)
let glassHandles: LiquidGlassHandle[] = []
let adaptiveTimer = 0

/** 场景色斑模型：与 CSS 极光层同源（供解析采样；CSS 层无暗角，模型同样不加） */
const BLOBS = [
  { x: 12, y: 18, rx: 42, ry: 46, color: [22, 119, 255], alpha: 0.16 },
  { x: 85, y: 12, rx: 36, ry: 40, color: [8, 145, 178], alpha: 0.13 },
  { x: 70, y: 88, rx: 40, ry: 42, color: [22, 119, 255], alpha: 0.1 },
  { x: 25, y: 92, rx: 30, ry: 34, color: [22, 163, 74], alpha: 0.07 },
] as const
const SCENE_BASE = [244, 246, 249] // --ehr-bg #f4f6f9

interface GlassSample { lum: number; texture: number; chroma: number }

function sampleRect(left: number, top: number, width: number, height: number): GlassSample {
  const vw = window.innerWidth
  const vh = window.innerHeight
  const lums: number[] = []
  const chromas: number[] = []
  for (let gy = 0; gy < 3; gy++) {
    for (let gx = 0; gx < 5; gx++) {
      const u = (left + width * (gx + 0.5) / 5) / 100
      const v = (top + height * (gy + 0.5) / 3) / 100
      let r = SCENE_BASE[0]
      let g = SCENE_BASE[1]
      let b = SCENE_BASE[2]
      for (const bl of BLOBS) {
        const dx = (u * 100 - bl.x) / bl.rx
        const dy = (v * 100 - bl.y) / bl.ry
        const d2 = dx * dx + dy * dy
        if (d2 < 1) {
          const fall = (1 - d2) * (1 - d2)
          r += (bl.color[0] - r) * fall * bl.alpha * 2.2
          g += (bl.color[1] - g) * fall * bl.alpha * 2.2
          b += (bl.color[2] - b) * fall * bl.alpha * 2.2
        }
      }
      const pr = r
      const pg = g
      const pb = b
      lums.push((0.299 * pr + 0.587 * pg + 0.114 * pb) / 255)
      const mx = Math.max(pr, pg, pb)
      const mn = Math.min(pr, pg, pb)
      chromas.push(mx > 0 ? (mx - mn) / mx : 0)
    }
  }
  const sorted = [...lums].sort((a, b) => a - b)
  const kept = sorted.slice(2, sorted.length - 2) // 丢两个最暗/最亮点
  const lum = kept.reduce((s, v) => s + v, 0) / Math.max(1, kept.length)
  const texture = (sorted[sorted.length - 1] - sorted[0]) * (kept.length ? 1 : 0)
  const chroma = chromas.reduce((s, v) => s + v, 0) / chromas.length
  return { lum, texture, chroma }
}

function applyAdaptive() {
  const root = pageWrapEl.value
  if (!root || !glassHandles.length) return
  // 布局壳为浅色场景（ConsoleLayout 浅色极光）→ 浅色玻璃：
  // tint 白 6–22% · sat180%×keep · bright1.06 · 墨色黑 86% multiply
  const region = { left: 14, top: 16, width: 80, height: 66 }
  const s = sampleRect(region.left, region.top, region.width, region.height)
  const chroma = s.chroma
  const density = Math.min(1, Math.max(0, 0.55 * s.texture + 0.3 * chroma))
  const tint = Math.min(0.22, Math.max(0.06, 0.12 + density * 0.1))
  const satKeep = Math.max(0.45, 1 - 0.75 * chroma)
  root.style.setProperty('--lg-tint-color', '255 255 255')
  root.style.setProperty('--lg-tint-a', tint.toFixed(3))
  root.style.setProperty('--lg-sat-keep', satKeep.toFixed(3))
  root.style.setProperty('--lg-ink', 'rgba(0,0,0,0.86)')
  root.style.setProperty('--lg-ink-2', 'rgba(60,60,67,0.7)')
  root.style.setProperty('--lg-ink-blend', 'multiply')
  const material = `blur(2px) saturate(${Math.round(180 * satKeep)}%) brightness(1.06)`
  for (const h of glassHandles) h.setMaterial(material)
}

function setupGlass() {
  if (!lensSupported()) return
  const targets: Array<{ el: Element | null; radius: number }> = [
    { el: pageWrapEl.value?.querySelector(':scope > .page-header') ?? null, radius: 16 },
    { el: pageWrapEl.value?.querySelectorAll(':scope > .dict-grid > .pane')[0] ?? null, radius: 16 },
    { el: pageWrapEl.value?.querySelectorAll(':scope > .dict-grid > .pane')[1] ?? null, radius: 16 },
  ]
  for (const t of targets) {
    if (t.el instanceof HTMLElement) {
      glassHandles.push(attachLiquidGlass(t.el, {
        radius: t.radius,
        offsetFactor: 1.1,
        exponent: 2.6,
        chromaSplit: 0.15,
        materialFilter: MATERIAL_LIGHT,
      }))
    }
  }
  applyAdaptive()
  adaptiveTimer = window.setInterval(applyAdaptive, 4000)
}

onBeforeUnmount(() => {
  window.clearInterval(adaptiveTimer)
  for (const h of glassHandles) h.destroy()
  glassHandles = []
})
</script>

<template>
  <div class="page-wrap" ref="pageWrapEl">
  <section class="page-header">
    <div>
      <div class="page-kicker">独立预约平台 · 医技基础数据</div>
      <h1 class="page-title">预约功能维护 <span class="tag tag-blue">设备类型 → 检查部位 / 检查方法</span></h1>
    </div>
    <div class="header-meta">
      <PageTipButton storage-key="device-dict" :tips="deviceDictTips" />
      <button class="btn" :disabled="loading" @click="reload">{{ loading ? '刷新中…' : '刷新' }}</button>
    </div>
  </section>

  <div v-if="error" class="banner banner-danger"><span>{{ error }}</span></div>
  <div v-if="message" class="banner banner-info"><span>{{ message }}</span></div>

  <div class="split-grid dict-grid">
    <section class="pane">
      <header class="pane-head">
        <b>设备类型列表</b>
        <button class="btn btn-primary btn-sm" @click="openTypeModal(null)">+ 添加</button>
      </header>
      <div class="dict-type-list" ref="typeListEl" @mouseleave="onTypeListLeave">
        <div
          class="dict-pill dict-active-pill"
          :class="{ visible: activePill.visible, sliding: activePill.canSlide }"
          :style="{ transform: `translate3d(0, ${activePill.top}px, 0)`, height: `${activePill.height}px` }"
          aria-hidden="true"
        />
        <div
          class="dict-pill dict-hover-pill"
          :class="{ visible: hoverPill.visible, sliding: hoverPill.canSlide }"
          :style="{
            transform: `translate3d(0, ${hoverPill.top}px, 0)`,
            height: `${hoverPill.height}px`,
            '--hx': `${hoverPill.hx}%`,
            '--hy': `${hoverPill.hy}%`,
          }"
          aria-hidden="true"
        />
        <div v-if="!types.length" class="dict-empty">暂无设备类型，点右上「+ 添加」登记。</div>
        <button
          v-for="item in types"
          :key="item.typeCode"
          :ref="(el) => setTypeItemRef(item.typeCode, el)"
          type="button"
          class="dict-type"
          :class="{ active: item.typeCode === selectedCode }"
          @mouseenter="onTypeEnter(item.typeCode, $event)"
          @mousemove="onTypeMove(item.typeCode, $event)"
          @click="selectType(item)"
        >
          <span class="dict-type-main">
            <span class="dict-type-name">{{ item.typeName }}</span>
            <span class="dict-type-code">CODE: {{ item.typeCode }}</span>
          </span>
          <span class="tag" :class="item.enabled ? 'tag-green' : 'tag-red'">{{ item.enabled ? '有效' : '无效' }}</span>
        </button>
      </div>
    </section>

    <section class="pane">
      <header class="pane-head">
        <span v-if="selected">
          部位 / 方法维护 — {{ selected.typeName }}（{{ selected.typeCode }}）
        </span>
        <span v-else>请在左侧选择设备类型</span>
        <label v-if="selected" class="switch-inline">
          <input type="checkbox" :checked="selected.enabled" @change="toggleType(($event.target as HTMLInputElement).checked)" />
          <span>{{ selected.enabled ? '有效' : '无效' }}</span>
        </label>
      </header>

      <div v-if="!selected" class="dict-empty big">左侧选择设备类型后维护检查部位与检查方法。</div>

      <template v-else>
        <div class="subtabs">
          <button type="button" class="subtab" :class="{ active: activeTab === 'positions' }" @click="activeTab = 'positions'">
            检查部位管理（{{ detail?.positions.length ?? 0 }}）
          </button>
          <button type="button" class="subtab" :class="{ active: activeTab === 'methods' }" @click="activeTab = 'methods'">
            检查方法管理（{{ detail?.methods.length ?? 0 }}）
          </button>
        </div>

        <div class="pane-body">
          <div class="dict-toolbar">
            <button class="btn btn-primary btn-sm" @click="openEntryModal(activeTab, null)">
              + 添加{{ activeTab === 'positions' ? '部位' : '方法' }}
            </button>
          </div>

          <div class="tbl-wrap">
            <table>
              <thead>
                <tr>
                  <th style="width: 200px">{{ activeTab === 'positions' ? '部位编码' : '方法编码' }}</th>
                  <th>{{ activeTab === 'positions' ? '部位名称' : '方法名称' }}</th>
                  <th style="width: 100px">有效</th>
                  <th style="width: 130px">操作</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="row in (activeTab === 'positions' ? detail?.positions : detail?.methods) ?? []" :key="row.positionCode ?? row.methodCode">
                  <td class="mono">{{ row.positionCode ?? row.methodCode }}</td>
                  <td>{{ row.positionName ?? row.methodName }}</td>
                  <td>
                    <input
                      type="checkbox"
                      :checked="row.enabled"
                      @change="toggleEntry(activeTab, String(row.positionCode ?? row.methodCode), String(row.positionName ?? row.methodName), ($event.target as HTMLInputElement).checked)"
                    />
                  </td>
                  <td>
                    <div class="op-cell">
                      <a class="link" @click="openEntryModal(activeTab, row)">编辑</a>
                      <a class="link danger" @click="removeEntry(activeTab, String(row.positionCode ?? row.methodCode))">删除</a>
                    </div>
                  </td>
                </tr>
                <tr v-if="!((activeTab === 'positions' ? detail?.positions : detail?.methods) ?? []).length">
                  <td colspan="4" class="dict-empty">暂无数据，点左上「+ 添加」登记。</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </template>
    </section>
  </div>

  <!-- 设备类型弹窗 -->
  <div v-if="typeModalOpen" class="modal-mask" @click.self="typeModalOpen = false">
    <div class="modal">
      <header class="modal-head">
        <b>{{ typeEditing ? '编辑设备类型' : '添加设备类型' }}</b>
        <button class="modal-x" @click="typeModalOpen = false">×</button>
      </header>
      <div class="modal-body">
        <div class="field">
          <label>设备类型编码<i class="req">*</i></label>
          <input v-if="!typeEditing" v-model.number="typeForm.codeNum" class="input" type="number" min="1" placeholder="位号编码，如 1 / 2 / 4" />
          <input v-else class="input" :value="typeForm.typeCode" disabled />
        </div>
        <div class="field">
          <label>设备类型名称<i class="req">*</i></label>
          <input v-model="typeForm.typeName" class="input" maxlength="64" placeholder="如 螺旋CT" />
        </div>
        <div class="field">
          <label>状态</label>
          <label class="switch-inline">
            <input v-model="typeForm.enabled" type="checkbox" />
            <span>{{ typeForm.enabled ? '有效' : '无效' }}</span>
          </label>
        </div>
      </div>
      <footer class="modal-foot">
        <button class="btn" @click="typeModalOpen = false">取消</button>
        <button class="btn btn-primary" :disabled="busy" @click="submitType">确定</button>
      </footer>
    </div>
  </div>

  <!-- 部位/方法弹窗 -->
  <div v-if="entryModalOpen" class="modal-mask" @click.self="entryModalOpen = false">
    <div class="modal">
      <header class="modal-head">
        <b>{{ entryTitle }}</b>
        <button class="modal-x" @click="entryModalOpen = false">×</button>
      </header>
      <div class="modal-body">
        <div class="field">
          <label>{{ entryKind === 'positions' ? '部位编码' : '方法编码' }}<i class="req">*</i></label>
          <input v-model="entryForm.code" class="input" :disabled="entryEditing" maxlength="32" placeholder="如 POS-CHEST" />
        </div>
        <div class="field">
          <label>{{ entryKind === 'positions' ? '部位名称' : '方法名称' }}<i class="req">*</i></label>
          <input v-model="entryForm.name" class="input" maxlength="64" />
        </div>
        <div class="field">
          <label>状态</label>
          <label class="switch-inline">
            <input v-model="entryForm.enabled" type="checkbox" />
            <span>{{ entryForm.enabled ? '有效' : '无效' }}</span>
          </label>
        </div>
      </div>
      <footer class="modal-foot">
        <button class="btn" @click="entryModalOpen = false">取消</button>
        <button class="btn btn-primary" :disabled="busy" @click="submitEntry">确定</button>
      </footer>
    </div>
  </div>
  </div>
</template>

<style scoped>
/* ---- 功能性布局（保持原样） ---- */
.dict-grid { grid-template-columns: 300px 1fr; }
.dict-type-list { position: relative; padding: 10px; display: flex; flex-direction: column; gap: 6px; max-height: 620px; overflow-y: auto; }
.dict-type {
  position: relative; z-index: 1;
  display: flex; justify-content: space-between; align-items: center; gap: 8px;
  width: 100%; border: 1px solid transparent;
  padding: 10px 12px; background: transparent; cursor: pointer; text-align: left;
}
.dict-type-main { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.dict-type-name { font-weight: 600; font-size: 13px; }
.dict-type-code { font-size: 11px; color: var(--ehr-text-muted); font-family: ui-monospace, Menlo, monospace; letter-spacing: 0.02em; }
.dict-empty { color: var(--ehr-text-muted); padding: 20px 8px; text-align: center; font-size: 12px; }
.dict-empty.big { padding: 48px 8px; }
.dict-toolbar { display: flex; align-items: center; gap: 12px; margin-bottom: 10px; }
.dict-hint { font-size: 12px; color: var(--ehr-text-muted); }
.mono { font-family: ui-monospace, Menlo, monospace; font-size: 12px; letter-spacing: 0.02em; }
.op-cell { display: flex; gap: 10px; }
.link { color: var(--ehr-primary); cursor: pointer; font-size: 12px; font-weight: 600; }
.link.danger { color: var(--ehr-danger); }
.link:hover { text-decoration: underline; }
.switch-inline { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; color: var(--ehr-text-secondary); cursor: pointer; }
.req { font-style: normal; color: var(--ehr-danger); margin-left: 2px; }

/* ============================================================
   液态玻璃 · 六层材质（仅本页）
   ①投影 ②轻模糊提亮 ③边缘折射(JS透镜) ④动态着色 ⑤边缘高光 ⑥文字混合
   浅色玻璃基准：白 tint 6–22% · blur2px · sat180% · bright1.06 · 墨色 multiply
   @property 注册 → 状态切换平滑过渡
   ============================================================ */
@property --lg-tint-a { syntax: '<number>'; inherits: true; initial-value: 0.24; }
@property --lg-sat-keep { syntax: '<number>'; inherits: true; initial-value: 1; }

.page-wrap {
  /* 浅色玻璃（布局壳为浅色场景）：白 tint 6–22% · sat180%×keep · bright1.06 */
  --lg-tint-color: 255 255 255;
  --lg-tint-a: 0.12;             /* JS 自适应 0.06–0.22 */
  --lg-sat-keep: 1;              /* JS 自适应 ≥0.45 */
  --lg-filter: blur(2px) saturate(calc(180% * var(--lg-sat-keep))) brightness(1.06);
  --lg-ink: rgba(0, 0, 0, 0.86);
  --lg-ink-2: rgba(60, 60, 67, 0.7);
  --lg-ink-blend: multiply;
  /* 边缘三段高光 + 0.5px 描边 + 微弱投影 */
  --lg-edge:
    inset 1.5px 1.5px 1px -1px rgb(255 255 255 / 95%),
    inset -1.5px -1.5px 1px -1px rgb(255 255 255 / 55%),
    inset 0 0 0 0.5px rgb(255 255 255 / 30%),
    0 0 0 0.5px rgb(0 0 0 / 6%),
    0 6px 24px rgb(15 23 42 / 8%);
  position: relative;
}

/* 页面级极光场景：给玻璃提供可折射的色彩（蓝主色系 + 青点缀，缓慢漂移） */
.page-wrap::before {
  content: '';
  position: fixed;
  inset: 0;
  z-index: 0;
  pointer-events: none;
  background:
    radial-gradient(42% 46% at 12% 18%, rgba(22, 119, 255, 0.16), transparent 70%),
    radial-gradient(36% 40% at 85% 12%, rgba(8, 145, 178, 0.13), transparent 70%),
    radial-gradient(40% 42% at 70% 88%, rgba(22, 119, 255, 0.10), transparent 72%),
    radial-gradient(30% 34% at 25% 92%, rgba(22, 163, 74, 0.07), transparent 70%);
  animation: dd-aurora 26s ease-in-out infinite alternate;
}
@keyframes dd-aurora {
  0%   { transform: translate3d(0, 0, 0) scale(1); }
  50%  { transform: translate3d(-2.5%, 1.8%, 0) scale(1.05); }
  100% { transform: translate3d(2%, -1.5%, 0) scale(1.04); }
}
.page-wrap > :not(.modal-mask) { position: relative; z-index: 1; }

/* ---- 玻璃面通用（页头/双栏卡，透镜由 JS 追加到同一声明） ---- */
.page-header,
.dict-grid > .pane {
  background: rgb(var(--lg-tint-color) / var(--lg-tint-a));
  backdrop-filter: var(--lg-filter);
  -webkit-backdrop-filter: var(--lg-filter);
  box-shadow: var(--lg-edge);
  border: 0;
  border-radius: 16px;
}
/* ⑤内透光层：左上主高光 + 右下微光 + 内轮廓光 */
.page-header::before,
.dict-grid > .pane::before {
  content: '';
  position: absolute;
  inset: 0;
  border-radius: inherit;
  pointer-events: none;
  background:
    radial-gradient(120% 90% at 12% 0%, rgb(255 255 255 / 30%), transparent 55%),
    radial-gradient(110% 85% at 90% 105%, rgb(255 255 255 / 14%), transparent 55%);
  box-shadow: inset 0 0 16px rgb(255 255 255 / 18%);
}
.page-header { position: relative; }
.dict-grid > .pane { position: relative; }
.page-wrap > .page-header { z-index: 20; } /* 透镜产生层叠上下文，保证提示气泡盖过内容 */

/* ⑥玻璃上的文字：混合着色，柔和透出背景 */
.page-header :is(.page-kicker, .page-title, .page-title .tag) {
  mix-blend-mode: var(--lg-ink-blend);
}
.page-header .page-kicker { color: var(--lg-ink-2); }
.page-header .page-title { color: var(--lg-ink); }
.page-title { font-size: 15px; letter-spacing: -0.01em; }
.page-title .tag { border-radius: 999px; padding: 2px 10px; font-weight: 600; }
.page-kicker {
  font-family: ui-monospace, Menlo, monospace;
  font-size: 11px;
  letter-spacing: 0.1em;
  text-transform: uppercase;
}

/* ---- 左列表行：液态玻璃滑动指示器（鼠标跟随滑动 + 追光高光 + 选中项平滑切换） ---- */
.dict-pill {
  position: absolute;
  top: 0;
  left: 10px;
  right: 10px;
  border-radius: 12px;
  pointer-events: none;
  opacity: 0;
  will-change: transform, height, opacity;
}
.dict-pill.visible { opacity: 1; }
.dict-active-pill {
  z-index: 0;
  background: rgb(255 255 255 / 78%);
  border: 1px solid rgb(255 255 255 / 92%);
  box-shadow:
    inset 0 1px 0 rgb(255 255 255 / 88%),
    0 3px 12px rgb(22 119 255 / 14%),
    0 1px 2px rgb(15 23 42 / 4%);
  transition: opacity 0.18s ease;
}
.dict-active-pill.sliding {
  transition:
    transform 0.34s cubic-bezier(0.22, 1, 0.36, 1),
    height 0.24s cubic-bezier(0.22, 1, 0.36, 1),
    opacity 0.18s ease;
}
.dict-hover-pill {
  z-index: 0;
  background:
    radial-gradient(
      170px circle at var(--hx, 50%) var(--hy, 50%),
      rgb(255 255 255 / 74%),
      rgb(255 255 255 / 34%) 52%,
      rgb(255 255 255 / 14%) 100%
    );
  border: 1px solid rgb(255 255 255 / 78%);
  box-shadow:
    inset 0 1px 0 rgb(255 255 255 / 92%),
    0 4px 16px rgb(22 119 255 / 10%);
  transition: opacity 0.16s ease;
}
.dict-hover-pill.sliding {
  transition:
    transform 0.26s cubic-bezier(0.22, 1, 0.36, 1),
    height 0.2s cubic-bezier(0.22, 1, 0.36, 1),
    opacity 0.16s ease;
}
.dict-type {
  border-radius: 12px;
  transition: transform 0.14s cubic-bezier(0.22, 1, 0.36, 1);
}
.dict-type:active { transform: scale(0.992); }
.dict-type-name { color: var(--lg-ink); mix-blend-mode: var(--lg-ink-blend); }
.dict-type-code { color: var(--lg-ink-2); mix-blend-mode: var(--lg-ink-blend); }
.dict-type .tag { border-radius: 999px; }

@media (prefers-reduced-motion: reduce) {
  .dict-active-pill.sliding,
  .dict-hover-pill.sliding,
  .dict-type {
    transition: none;
  }
}

/* ---- 右侧表格区 ---- */
.subtabs { background: transparent; border-bottom-color: rgb(0 0 0 / 6%); }
.subtab { border-radius: 8px 8px 0 0; color: var(--lg-ink-2); mix-blend-mode: var(--lg-ink-blend); }
.subtab.active { color: var(--ehr-primary); }
th {
  background: rgb(255 255 255 / 40%);
  font-family: ui-monospace, Menlo, monospace;
  font-size: 11px;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--lg-ink-2);
  mix-blend-mode: var(--lg-ink-blend);
}
td { color: var(--lg-ink); mix-blend-mode: var(--lg-ink-blend); }
tbody tr { transition: background 0.14s ease; }
tbody tr:hover { background: rgb(255 255 255 / 42%); }
.dict-empty { color: var(--lg-ink-2); }

/* ---- 弹窗：瞬态表面保持重模糊玻璃（遮罩暗，2px 不够读） ---- */
.modal-mask { position: fixed; inset: 0; background: rgb(15 23 42 / 32%); backdrop-filter: blur(4px); -webkit-backdrop-filter: blur(4px); display: flex; align-items: center; justify-content: center; z-index: 60; }
.modal {
  width: 460px;
  border-radius: 18px;
  border: 1px solid rgb(255 255 255 / 60%);
  background: rgb(255 255 255 / 92%);
  backdrop-filter: blur(16px) saturate(160%);
  -webkit-backdrop-filter: blur(16px) saturate(160%);
  box-shadow:
    inset 0 1px 0 rgb(255 255 255 / 80%),
    0 24px 64px rgb(15 23 42 / 18%);
}
.modal-head { border-bottom-color: rgb(0 0 0 / 6%); padding: 16px 18px; }
.modal-x { border: none; background: transparent; font-size: 20px; line-height: 1; color: var(--ehr-text-muted); cursor: pointer; }
.modal-body { padding: 16px 18px; display: flex; flex-direction: column; gap: 12px; }
.modal-body .field label { display: block; font-size: 12px; font-weight: 600; color: var(--ehr-text-secondary); margin-bottom: 4px; }
.modal-body .input { width: 100%; border-radius: 10px; }
.modal-foot { display: flex; justify-content: flex-end; gap: 8px; padding: 14px 18px; border-top: 1px solid rgb(0 0 0 / 6%); }
.modal-foot .btn { border-radius: 999px; padding: 6px 16px; }
.modal-foot .btn-primary { box-shadow: 0 2px 8px rgb(22 119 255 / 28%); }

/* ---- 提示条 ---- */
.banner { border-radius: 12px; }

/* ---- 可读性兜底：偏好低透明/强制色彩 → 同着色实色 ---- */
@media (prefers-reduced-transparency: reduce) {
  .page-header, .dict-grid > .pane {
    background: #fff;
    backdrop-filter: none;
    -webkit-backdrop-filter: none;
    box-shadow: 0 6px 24px rgb(15 23 42 / 8%);
  }
  .page-header::before, .dict-grid > .pane::before { display: none; }
}

@media (max-width: 1100px) {
  .dict-grid { grid-template-columns: 1fr; }
}
</style>
