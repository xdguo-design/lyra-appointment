<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import PageTipButton from '../components/PageTipButton.vue'
import { appointmentApi, type CenterRow, type ServiceGroup, type SlotItem } from '../api/appointment'

const rows = ref<CenterRow[]>([])
const domainFilter = ref('ALL')
const keyword = ref('')

const showCenterOps = ref(false)
const groups = ref<ServiceGroup[]>([])
const dates = ref<string[]>([])
const slots = ref<SlotItem[]>([])
const selectedGroup = ref('MT-SG-CT')
const selectedDate = ref('')
const selectedSlotId = ref('')
const patientName = ref('')
const patientId = ref('')
const patientType = ref('门诊')
const itemName = ref('')
const message = ref('')
const error = ref('')

const domains = computed(() => ['ALL', ...new Set(rows.value.map((r) => r.domain))])
const filtered = computed(() =>
  rows.value.filter((r) => {
    if (domainFilter.value !== 'ALL' && r.domain !== domainFilter.value) return false
    const kw = keyword.value.trim().toLowerCase()
    if (!kw) return true
    return (
      r.bizNo.toLowerCase().includes(kw) ||
      r.patient.toLowerCase().includes(kw) ||
      r.item.toLowerCase().includes(kw)
    )
  }),
)

async function load() {
  error.value = ''
  try {
    const [rList, gList, dList] = await Promise.all([
      appointmentApi.getCenterRows(),
      appointmentApi.getGroups(),
      appointmentApi.getDates(),
    ])
    rows.value = rList
    groups.value = gList
    dates.value = dList
    if (gList.length && !gList.some((g) => g.code === selectedGroup.value)) {
      selectedGroup.value = gList[0].code
    }
    if (dList.length && !dList.includes(selectedDate.value)) {
      selectedDate.value = dList[0]
    }
    await loadSlots()
  } catch (e: unknown) {
    error.value = e instanceof Error ? e.message : '加载预约台账失败'
  }
}

async function loadSlots() {
  if (!selectedGroup.value || !selectedDate.value) return
  try {
    slots.value = await appointmentApi.getSlots(selectedGroup.value, selectedDate.value)
    if (!slots.value.some((s) => s.id === selectedSlotId.value)) {
      selectedSlotId.value = ''
    }
  } catch (e: unknown) {
    error.value = e instanceof Error ? e.message : '加载号源时段失败'
  }
}

async function toggleLock(slot: SlotItem) {
  error.value = ''
  message.value = ''
  try {
    if (slot.locked) {
      await appointmentApi.unlockCenterSlot(slot.id)
      message.value = `已解锁时段 ${slot.date} ${slot.time}，恢复对外预约`
    } else {
      await appointmentApi.lockCenterSlot(slot.id)
      message.value = `已内部锁定 ${slot.date} ${slot.time}，外部诊间与护士站将不可预约该时段`
    }
    await loadSlots()
  } catch (e: unknown) {
    error.value = e instanceof Error ? e.message : '操作失败'
  }
}

async function submitCenterBook() {
  if (!patientName.value.trim() || !selectedSlotId.value) return
  error.value = ''
  message.value = ''
  try {
    const res = await appointmentApi.centerBook({
      patientName: patientName.value.trim(),
      patientId: patientId.value.trim(),
      patientType: patientType.value,
      item: itemName.value.trim(),
      slotId: selectedSlotId.value,
    })
    message.value = `中心预占成功：${res.patientName} 已插入 ${res.apptSlot}（${res.apptCode}），已生成二次分诊待到诊记录`
    patientName.value = ''
    patientId.value = ''
    itemName.value = ''
    selectedSlotId.value = ''
    await load()
  } catch (e: unknown) {
    error.value = e instanceof Error ? e.message : '登记失败'
  }
}

onMounted(load)
</script>

<template>
  <section class="page-header">
    <div>
      <div class="page-kicker">独立预约平台 · 统一台账</div>
      <h1 class="page-title">统一预约中心</h1>
    </div>
    <div class="header-meta">
      <PageTipButton
        storage-key="appointment-center"
        :tips="[
          '汇总展示医技检查、住院床位与陪诊服务的预约台账。',
          '可展开「内部锁号与插队登记」锁定内部专用时段，或直接为未开检查患者预占时段并在到诊时占号。',
        ]"
      />
      <button type="button" class="btn btn-primary" @click="showCenterOps = !showCenterOps">
        {{ showCenterOps ? '收起锁号/插队' : '+ 内部锁号 / 插队登记' }}
      </button>
      <button type="button" class="btn" @click="load">刷新台账</button>
    </div>
  </section>

  <div v-if="error" class="banner banner-danger"><span>{{ error }}</span></div>
  <div v-if="message" class="banner banner-info"><span>{{ message }}</span></div>

  <section v-if="showCenterOps" class="pane" style="margin-bottom: 12px">
    <header class="pane-head">
      <b>预约中心 · 内部锁号与插队预占</b>
      <div style="display: flex; gap: 8px; align-items: center">
        <select v-model="selectedGroup" class="select" @change="loadSlots">
          <option v-for="g in groups" :key="g.code" :value="g.code">{{ g.name }}（{{ g.execOrg }}）</option>
        </select>
        <select v-model="selectedDate" class="select" @change="loadSlots">
          <option v-for="d in dates" :key="d" :value="d">{{ d }}</option>
        </select>
      </div>
    </header>
    <div class="pane-body">
      <div class="slot-grid">
        <div
          v-for="s in slots"
          :key="s.id"
          class="slot-btn"
          :class="{ active: selectedSlotId === s.id }"
          style="display: flex; flex-direction: column; gap: 6px"
          @click="s.remain > 0 && (selectedSlotId = s.id)"
        >
          <div style="display: flex; justify-content: space-between; align-items: center">
            <span class="slot-time">{{ s.time }}</span>
            <span class="tag" :class="s.locked ? 'tag-amber' : s.remain > 0 ? 'tag-green' : 'tag-gray'">
              {{ s.locked ? '内部锁定' : s.remain > 0 ? '开放' : '已满' }}
            </span>
          </div>
          <div class="slot-meta">
            <span>余 {{ s.remain }} / {{ s.total }}</span>
            <button type="button" class="btn btn-sm" @click.stop="toggleLock(s)">
              {{ s.locked ? '解锁' : '锁号' }}
            </button>
          </div>
        </div>
      </div>

      <div class="form-box" style="margin-bottom: 0">
        <div class="form-grid" style="grid-template-columns: 160px 140px 120px 1fr">
          <div class="field"><label>患者姓名 *</label><input v-model="patientName" class="input" style="width: 100%" placeholder="必填" /></div>
          <div class="field"><label>患者号</label><input v-model="patientId" class="input" style="width: 100%" placeholder="可选" /></div>
          <div class="field">
            <label>来源</label>
            <select v-model="patientType" class="select" style="width: 100%">
              <option value="门诊">门诊</option>
              <option value="住院">住院</option>
            </select>
          </div>
          <div class="field"><label>预登记项目（未开检查可留空）</label><input v-model="itemName" class="input" style="width: 100%" placeholder="留空默认：待开检查（中心预占）" /></div>
        </div>
        <div class="action-bar" style="margin-top: 10px">
          <span style="font-size: 12px; color: var(--ehr-text-muted)">
            {{ selectedSlotId ? `已选时段：${slots.find((x) => x.id === selectedSlotId)?.time ?? ''}` : '请在上方点击选择要插入的时段（开放或已锁定时段均可）' }}
          </span>
          <button type="button" class="btn btn-primary" :disabled="!patientName.trim() || !selectedSlotId" @click="submitCenterBook">
            登记并插入该时段
          </button>
        </div>
      </div>
    </div>
  </section>

  <section class="pane">
    <div class="subtabs">
      <button
        v-for="d in domains"
        :key="d"
        type="button"
        class="subtab"
        :class="{ active: domainFilter === d }"
        @click="domainFilter = d"
      >
        {{ d === 'ALL' ? `全部 (${rows.length})` : `${d} (${rows.filter((r) => r.domain === d).length})` }}
      </button>
    </div>
    <div class="filter-row">
      <input v-model="keyword" class="input" style="width: 260px" placeholder="单号 / 患者 / 预约内容" />
    </div>
    <div class="tbl-wrap">
      <table>
        <thead>
          <tr><th>预约域</th><th>单号</th><th>患者</th><th>预约内容</th><th>预约时间</th><th>状态</th></tr>
        </thead>
        <tbody>
          <tr v-if="!filtered.length">
            <td colspan="6" style="text-align: center; color: var(--ehr-text-muted); padding: 24px">暂无预约记录</td>
          </tr>
          <tr v-for="r in filtered" :key="`${r.domain}-${r.bizNo}-${r.item}`">
            <td><span class="tag tag-blue">{{ r.domain }}</span></td>
            <td><code>{{ r.bizNo }}</code></td>
            <td><b>{{ r.patient }}</b></td>
            <td>{{ r.item }}</td>
            <td>{{ r.time }}</td>
            <td><span class="tag tag-green">{{ r.status }}</span></td>
          </tr>
        </tbody>
      </table>
    </div>
  </section>
</template>
