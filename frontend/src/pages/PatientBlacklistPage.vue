<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import PageTipButton from '../components/PageTipButton.vue'
import { appointmentApi, type BlacklistRecord, type OpdPatient } from '../api/appointment'

const records = ref<BlacklistRecord[]>([])
const patients = ref<OpdPatient[]>([])
const tab = ref<'ALL' | 'ACTIVE' | 'RELEASED'>('ALL')
const keyword = ref('')
const showAddForm = ref(false)
const newPatientId = ref('')
const newReason = ref('30天内连续爽约达到限制阈值')
const newAutoReleaseAt = ref('2026-12-28 10:00')
const message = ref('')
const error = ref('')

const filtered = computed(() =>
  records.value.filter((r) => {
    if (tab.value !== 'ALL' && r.status !== tab.value) return false
    const kw = keyword.value.trim().toLowerCase()
    if (!kw) return true
    return (
      r.patientId.toLowerCase().includes(kw) ||
      r.patientName.toLowerCase().includes(kw) ||
      r.reason.toLowerCase().includes(kw)
    )
  }),
)

const activeCount = computed(() => records.value.filter((r) => r.status === 'ACTIVE').length)
const releasedCount = computed(() => records.value.filter((r) => r.status === 'RELEASED').length)
const availablePatients = computed(() => patients.value.filter((p) => !p.blacklisted))

async function loadData() {
  error.value = ''
  try {
    const res = await appointmentApi.getBlacklist()
    records.value = res.records
    patients.value = res.patients
    if (!newPatientId.value && availablePatients.value.length) {
      newPatientId.value = availablePatients.value[0].patientId
    }
  } catch (e: unknown) {
    error.value = e instanceof Error ? e.message : '加载黑名单失败'
  }
}

async function addRecord() {
  error.value = ''
  message.value = ''
  try {
    const created = await appointmentApi.addBlacklist({
      patientId: newPatientId.value,
      reason: newReason.value,
      autoReleaseAt: newAutoReleaseAt.value,
    })
    showAddForm.value = false
    newPatientId.value = ''
    message.value = `已将患者「${created.patientName}」加入爽约黑名单`
    await loadData()
  } catch (e: unknown) {
    error.value = e instanceof Error ? e.message : '加入黑名单失败'
  }
}

async function releaseRecord(r: BlacklistRecord) {
  error.value = ''
  message.value = ''
  try {
    await appointmentApi.releaseBlacklist(r.patientId)
    message.value = `已将患者「${r.patientName}」移出黑名单，诊间预约已恢复`
    await loadData()
  } catch (e: unknown) {
    error.value = e instanceof Error ? e.message : '解除黑名单失败'
  }
}

onMounted(loadData)
</script>

<template>
  <section class="page-header">
    <div>
      <div class="page-kicker">独立预约平台 · 爽约风控</div>
      <h1 class="page-title">患者黑名单管理 <span class="tag tag-red">爽约阻断</span></h1>
    </div>
    <div class="header-meta">
      <PageTipButton
        storage-key="patient-blacklist"
        :tips="[
          '生效中的黑名单患者在门诊诊间预约时将被自动阻断。',
          '支持手动加入、解除黑名单，或等待到期自动解除。',
        ]"
      />
      <button type="button" class="btn" @click="loadData">刷新</button>
      <button type="button" class="btn btn-primary" @click="showAddForm = !showAddForm">+ 加入黑名单</button>
    </div>
  </section>

  <div v-if="error" class="banner banner-danger"><span>{{ error }}</span></div>
  <div v-if="message" class="banner banner-info"><span>{{ message }}</span></div>

  <section v-if="showAddForm" class="pane" style="margin-bottom: 12px">
    <header class="pane-head"><b>新增黑名单患者</b></header>
    <div class="pane-body">
      <div class="form-grid" style="grid-template-columns: 220px 1fr 200px">
        <div class="field">
          <label>选择患者</label>
          <select v-model="newPatientId" class="select" style="width: 100%">
            <option value="">请选择患者</option>
            <option v-for="p in availablePatients" :key="p.patientId" :value="p.patientId">
              {{ p.patientName }}（{{ p.patientId }}）
            </option>
          </select>
        </div>
        <div class="field">
          <label>拉黑原因</label>
          <input v-model="newReason" class="input" style="width: 100%" placeholder="填写爽约或违规原因" />
        </div>
        <div class="field">
          <label>自动解除时间</label>
          <input v-model="newAutoReleaseAt" class="input" style="width: 100%" placeholder="YYYY-MM-DD HH:mm" />
        </div>
      </div>
      <div style="margin-top: 10px; display: flex; justify-content: flex-end; gap: 8px">
        <button type="button" class="btn btn-sm" @click="showAddForm = false">取消</button>
        <button type="button" class="btn btn-primary btn-sm" :disabled="!newPatientId" @click="addRecord">确认加入</button>
      </div>
    </div>
  </section>

  <section class="pane">
    <div class="subtabs">
      <button type="button" class="subtab" :class="{ active: tab === 'ALL' }" @click="tab = 'ALL'">
        全部 ({{ records.length }})
      </button>
      <button type="button" class="subtab" :class="{ active: tab === 'ACTIVE' }" @click="tab = 'ACTIVE'">
        生效中 ({{ activeCount }})
      </button>
      <button type="button" class="subtab" :class="{ active: tab === 'RELEASED' }" @click="tab = 'RELEASED'">
        已解除 ({{ releasedCount }})
      </button>
    </div>
    <div class="filter-row">
      <input v-model="keyword" class="input" style="width: 260px" placeholder="患者号 / 姓名 / 原因" />
    </div>
    <div class="tbl-wrap">
      <table>
        <thead>
          <tr>
            <th>患者号</th>
            <th>患者姓名</th>
            <th>性别/年龄</th>
            <th>爽约次数</th>
            <th>拉黑原因</th>
            <th>加入时间</th>
            <th>自动解除时间</th>
            <th>状态</th>
            <th>操作</th>
          </tr>
        </thead>
        <tbody>
          <tr v-if="!filtered.length">
            <td colspan="9" style="text-align: center; color: var(--ehr-text-muted); padding: 24px">暂无黑名单记录</td>
          </tr>
          <tr v-for="r in filtered" :key="`${r.patientId}-${r.addedAt}`">
            <td class="mono">{{ r.patientId }}</td>
            <td><b>{{ r.patientName }}</b></td>
            <td>{{ r.genderAge }}</td>
            <td>{{ r.noShowCount }} 次</td>
            <td>{{ r.reason }}</td>
            <td class="mono">{{ r.addedAt }}</td>
            <td class="mono">{{ r.autoReleaseAt }}</td>
            <td>
              <span class="tag" :class="r.status === 'ACTIVE' ? 'tag-red' : 'tag-gray'">
                {{ r.status === 'ACTIVE' ? '生效中' : '已解除' }}
              </span>
            </td>
            <td>
              <button
                v-if="r.status === 'ACTIVE'"
                type="button"
                class="btn btn-sm"
                @click="releaseRecord(r)"
              >
                解除黑名单
              </button>
              <span v-else style="color: var(--ehr-text-muted); font-size: 12px">—</span>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </section>
</template>
