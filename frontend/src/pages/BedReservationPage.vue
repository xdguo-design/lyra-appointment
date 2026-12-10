<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import PageTipButton from '../components/PageTipButton.vue'
import { appointmentApi, type BedRequest, type WardBed } from '../api/appointment'

const ward = ref('ALL')
const wards = ref<string[]>([])
const requests = ref<BedRequest[]>([])
const beds = ref<WardBed[]>([])
const selectedReqId = ref('')
const selectedBedId = ref('')
const message = ref('')
const error = ref('')

const selectedReq = computed(() => requests.value.find((r) => r.id === selectedReqId.value) ?? requests.value[0] ?? null)

const reqStatusMap: Record<string, string> = {
  PENDING: '待预留',
  RESERVED: '已预留',
  WAITLIST: '候床中',
}

const bedStatusMap: Record<string, string> = {
  AVAILABLE: '空床',
  RESERVED: '已预留',
  OCCUPIED: '已占用',
  BLOCKED: '已锁定',
}

async function loadData() {
  error.value = ''
  try {
    const res = await appointmentApi.getBedOverview(ward.value)
    requests.value = res.requests
    beds.value = res.beds
    if (Array.isArray(res.wards)) {
      wards.value = res.wards
    }
    if (!requests.value.some((r) => r.id === selectedReqId.value)) {
      selectedReqId.value = requests.value[0]?.id ?? ''
    }
    selectedBedId.value = ''
  } catch (e: unknown) {
    error.value = e instanceof Error ? e.message : '加载床位信息失败'
  }
}

async function reserve() {
  if (!selectedReq.value || !selectedBedId.value) return
  error.value = ''
  try {
    const updated = await appointmentApi.reserveBed(selectedReq.value.id, selectedBedId.value)
    message.value = `床位预留成功：${updated.patientName} -> ${updated.reservedBedNo}（${updated.reserveNo}）`
    await loadData()
  } catch (e: unknown) {
    error.value = e instanceof Error ? e.message : '预留失败'
  }
}

async function release(reqId: string) {
  error.value = ''
  try {
    await appointmentApi.releaseBed(reqId)
    message.value = '已释放预留床位'
    await loadData()
  } catch (e: unknown) {
    error.value = e instanceof Error ? e.message : '释放失败'
  }
}

async function waitlist(reqId: string) {
  error.value = ''
  try {
    await appointmentApi.waitlistBed(reqId)
    message.value = '已加入候床队列'
    await loadData()
  } catch (e: unknown) {
    error.value = e instanceof Error ? e.message : '加入候床失败'
  }
}

onMounted(loadData)
</script>

<template>
  <section class="page-header">
    <div>
      <div class="page-kicker">独立预约平台 · 住院床位预约</div>
      <h1 class="page-title">住院床位预约 <span class="tag tag-blue">预留 / 候床 / 释放</span></h1>
    </div>
    <div class="header-meta">
      <PageTipButton
        storage-key="bed-reservation"
        :tips="['支持空床预留与满床候床排队，患者入院登记时将自动核销床位预约单。']"
      />
      <span class="ctx-chip">
        目标病区：
        <select v-model="ward" class="select" @change="loadData">
          <option value="ALL">全部病区</option>
          <option v-for="w in wards" :key="w" :value="w">{{ w }}</option>
        </select>
      </span>
    </div>
  </section>

  <div v-if="error" class="banner banner-danger"><span>{{ error }}</span></div>
  <div v-if="message" class="banner banner-info"><span>{{ message }}</span></div>

  <div class="split-grid compact-split-grid">
    <section class="pane">
      <header class="pane-head"><b>入院证待约 / 预留列表（{{ requests.length }}）</b></header>
      <div class="app-list">
        <div v-if="!requests.length" class="empty-tip">当前病区暂无待预留入院证</div>
        <button
          v-for="r in requests"
          :key="r.id"
          type="button"
          class="app-card"
          :class="{ active: selectedReq?.id === r.id }"
          @click="selectedReqId = r.id; selectedBedId = ''"
        >
          <div class="app-card-top">
            <b>{{ r.patientName }}</b>
            <span class="tag tag-gray">{{ r.genderAge }}</span>
            <span class="tag" :class="r.status === 'RESERVED' ? 'tag-green' : r.status === 'WAITLIST' ? 'tag-amber' : 'tag-cyan'">
              {{ reqStatusMap[r.status] ?? r.status }}
            </span>
          </div>
          <div class="app-card-items">{{ r.targetWard }} · 期望 {{ r.expectedDate }} 入院</div>
          <div class="app-card-sub"><span>{{ r.certNo }}</span><span>{{ r.bedPref }}</span></div>
          <div v-if="r.status === 'RESERVED'" class="app-card-note note-booked">
            已预留：{{ r.reservedBedNo }} · {{ r.reserveNo }}
          </div>
        </button>
      </div>
    </section>

    <section class="pane">
      <header class="pane-head"><b>实时床位图与预留调度</b></header>
      <div class="pane-body">
        <div v-if="selectedReq?.status === 'RESERVED'" class="banner banner-info">
          <span>当前入院证已预留 {{ selectedReq.reservedBedNo }}。</span>
          <button type="button" class="btn btn-danger btn-sm" @click="release(selectedReq.id)">释放预留床位</button>
        </div>

        <div class="slot-grid bed-grid">
          <div v-if="!beds.length" class="empty-tip">当前病区暂无床位数据</div>
          <button
            v-for="b in beds"
            :key="b.id"
            type="button"
            class="slot-btn"
            :class="{ active: selectedBedId === b.id }"
            :disabled="b.status !== 'AVAILABLE'"
            @click="selectedBedId = b.id"
          >
            <div class="bed-card-head">
              <b>{{ b.bedNo }}</b>
              <span class="tag" :class="b.status === 'AVAILABLE' ? 'tag-green' : b.status === 'RESERVED' ? 'tag-amber' : 'tag-blue'">
                {{ bedStatusMap[b.status] ?? b.status }}
              </span>
            </div>
            <div class="bed-card-room">{{ b.room }}</div>
            <div class="bed-card-note">{{ b.note }}</div>
          </button>
        </div>

        <div class="action-bar">
          <span class="action-hint">
            {{ selectedReq ? `当前入院证：${selectedReq.patientName}` : '请选择入院证' }}
          </span>
          <div class="action-btns">
            <button v-if="selectedReq?.status === 'PENDING'" type="button" class="btn" @click="waitlist(selectedReq.id)">
              加入候床队列
            </button>
            <button
              type="button"
              class="btn btn-primary"
              :disabled="!selectedReq || selectedReq.status === 'RESERVED' || !selectedBedId"
              @click="reserve"
            >
              确认预留选中床位
            </button>
          </div>
        </div>
      </div>
    </section>
  </div>
</template>

<style scoped>
.compact-split-grid { grid-template-columns: 340px 1fr; }
.bed-grid { grid-template-columns: repeat(auto-fill, minmax(175px, 1fr)); }
.bed-card-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 4px; }
.bed-card-room { font-size: 11.5px; color: var(--ehr-text-secondary); }
.bed-card-note { font-size: 11px; color: var(--ehr-text-muted); margin-top: 2px; }
.action-hint { font-size: 12px; color: var(--ehr-text-muted); }
.action-btns { display: flex; gap: 8px; }
.empty-tip { grid-column: 1 / -1; text-align: center; color: var(--ehr-text-muted); padding: 28px 12px; font-size: 12px; }
@media (max-width: 1100px) { .compact-split-grid { grid-template-columns: 1fr; } }
</style>
