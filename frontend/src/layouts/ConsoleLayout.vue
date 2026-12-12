<template>
  <div class="shell">
    <aside class="sidebar" :class="{ collapsed }">
      <div class="brand">
        <button
          type="button"
          class="brand-badge"
          :title="collapsed ? '展开菜单' : '收起菜单'"
          :aria-label="collapsed ? '展开菜单' : '收起菜单'"
          :aria-expanded="!collapsed"
          @click="toggleCollapse"
        >
          预
        </button>
        <div v-if="!collapsed" class="brand-copy">
          <div class="brand-name">统一预约平台</div>
          <div class="brand-sub">独立产品 · Appointment</div>
        </div>
      </div>

      <nav class="menu" aria-label="独立预约平台菜单">
        <div v-for="group in menuGroups" :key="group.key" class="menu-section">
          <button
            v-if="!collapsed"
            type="button"
            class="menu-group"
            :class="{ 'is-collapsed': isGroupCollapsed(group.key), 'has-active': isGroupActive(group) }"
            :aria-expanded="!isGroupCollapsed(group.key)"
            @click="toggleGroup(group.key)"
          >
            <span class="menu-group-label">{{ group.label }}</span>
            <span class="menu-group-count">{{ group.items.length }}</span>
            <svg class="menu-group-chevron" viewBox="0 0 12 12" width="12" height="12" aria-hidden="true">
              <path d="M3 4.5 6 7.5 9 4.5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" />
            </svg>
          </button>

          <div class="menu-group-body" :class="{ 'is-collapsed': !collapsed && isGroupCollapsed(group.key) }">
            <div class="menu-group-items">
              <template v-for="item in group.items" :key="item.to ?? item.href">
                <router-link
                  v-if="item.to"
                  :to="item.to"
                  class="menu-item"
                  active-class="active"
                  :title="item.title"
                >
                  <span class="menu-short">{{ item.short }}</span>
                  <span v-if="!collapsed">{{ item.label }}</span>
                </router-link>
                <a
                  v-else
                  :href="item.href"
                  target="_blank"
                  class="menu-item ext"
                  :title="item.title"
                >
                  <span class="menu-short">{{ item.short }}</span>
                  <span v-if="!collapsed">{{ item.label }}</span>
                </a>
              </template>
            </div>
          </div>
        </div>
      </nav>
      <div class="sidebar-foot">
        <button
          v-if="ehrAuthState.user"
          type="button"
          class="ehr-status connected"
          :title="`${ehrAuthState.mode === 'sandbox' ? '本地演示模式' : '已连接线上 EHR'}：${ehrAuthState.user.name}（点击管理连接）`"
          @click="ehrAuthState.loginOpen = true"
        >
          <span class="ehr-dot on" />
          <span v-if="!collapsed" class="ehr-status-text">
            <b>{{ ehrAuthState.user.name }}</b>
            <small>{{ ehrAuthState.mode === 'sandbox' ? '本地演示模式 · 切换' : '线上 EHR 已连接 · 管理' }}</small>
          </span>
        </button>
        <button
          v-else
          type="button"
          class="ehr-status"
          title="登录线上 EHR 或切换本地演示模式"
          @click="ehrAuthState.loginOpen = true"
        >
          <span class="ehr-dot" />
          <span v-if="!collapsed" class="ehr-status-text">
            <b>未连接 EHR</b>
            <small>点击登录 / 演示模式</small>
          </span>
        </button>
      </div>
    </aside>

    <main class="main-area">
      <router-view :key="viewKey" />
    </main>

    <div v-if="ehrAuthState.loginOpen" class="ehr-modal-mask" @click.self="ehrAuthState.loginOpen = false">
      <form class="ehr-modal" @submit.prevent="handleLogin">
        <header class="ehr-modal-head">
          <div>
            <b>EHR 平台数据源连接</b>
            <div class="ehr-modal-sub">{{ ehrAuthState.baseUrl || 'https://119.3.216.103/ehr-console' }}</div>
          </div>
          <button type="button" class="ehr-modal-x" @click="ehrAuthState.loginOpen = false">×</button>
        </header>
        <div class="ehr-modal-body">
          <div class="ehr-mode-switch">
            <button
              type="button"
              class="btn btn-sm"
              :class="{ 'btn-primary': ehrAuthState.mode === 'live' }"
              :disabled="loginBusy"
              @click="switchMode('live')"
            >
              线上 EHR 平台
            </button>
            <button
              type="button"
              class="btn btn-sm"
              :class="{ 'btn-primary': ehrAuthState.mode === 'sandbox' }"
              :disabled="loginBusy"
              @click="switchMode('sandbox')"
            >
              一键本地演示数据
            </button>
          </div>
          <div v-if="loginError" class="banner banner-danger" style="margin-bottom: 0">{{ loginError }}</div>
          <div v-if="ehrAuthState.mode === 'sandbox'" class="banner banner-info" style="margin-bottom: 0">
            <span>当前为本地演示模式，所有门诊/住院/床位/黑名单页面均可直接体验。</span>
          </div>
          <template v-else>
            <div class="field">
              <label>EHR 账号</label>
              <input v-model="loginForm.username" class="input" style="width: 100%" placeholder="请输入线上 EHR 登录账号" autocomplete="username" required />
            </div>
            <div class="field">
              <label>密码</label>
              <input v-model="loginForm.password" class="input" style="width: 100%" type="password" placeholder="请输入密码" autocomplete="current-password" required />
            </div>
          </template>
        </div>
        <footer class="ehr-modal-foot">
          <button v-if="ehrAuthState.user" type="button" class="btn btn-danger" :disabled="loginBusy" @click="handleLogout">
            退出登录
          </button>
          <button type="button" class="btn" @click="ehrAuthState.loginOpen = false">关闭</button>
          <button v-if="ehrAuthState.mode === 'live'" type="submit" class="btn btn-primary" :disabled="loginBusy">
            {{ loginBusy ? '登录中…' : '登录并同步数据' }}
          </button>
        </footer>
      </form>
    </div>
  </div>
</template>

<script setup lang="ts">
import { onMounted, reactive, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { ehrAuthApi, ehrAuthState } from '../api/client'

interface MenuItem {
  short: string
  label: string
  title: string
  to?: string
  href?: string
}

interface MenuGroup {
  key: string
  label: string
  items: MenuItem[]
}

const route = useRoute()
const viewKey = ref(0)
const loginForm = reactive({ username: '', password: '' })
const loginBusy = ref(false)
const loginError = ref('')

async function handleLogin() {
  if (!loginForm.username.trim() || !loginForm.password) return
  loginBusy.value = true
  loginError.value = ''
  try {
    await ehrAuthApi.login(loginForm.username.trim(), loginForm.password, true)
    loginForm.password = ''
    viewKey.value++
  } catch (e: unknown) {
    loginError.value = e instanceof Error ? e.message : '登录失败'
  } finally {
    loginBusy.value = false
  }
}

async function handleLogout() {
  await ehrAuthApi.logout()
  ehrAuthState.loginOpen = false
  viewKey.value++
}

async function switchMode(mode: 'live' | 'sandbox') {
  loginBusy.value = true
  loginError.value = ''
  try {
    await ehrAuthApi.setMode(mode)
    viewKey.value++
  } catch (e: unknown) {
    loginError.value = e instanceof Error ? e.message : '切换数据源失败'
  } finally {
    loginBusy.value = false
  }
}

onMounted(() => {
  void ehrAuthApi.refreshMe()
})

const SIDEBAR_KEY = 'appt_sidebar_collapsed'
const GROUPS_KEY = 'appt_sidebar_collapsed_groups'

const collapsed = ref((() => {
  try { return localStorage.getItem(SIDEBAR_KEY) === '1' } catch { return false }
})())

const collapsedGroups = ref<string[]>((() => {
  try {
    const raw = localStorage.getItem(GROUPS_KEY)
    const parsed = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed) ? parsed.filter((k): k is string => typeof k === 'string') : []
  } catch {
    return []
  }
})())

function toggleCollapse() {
  collapsed.value = !collapsed.value
  try { localStorage.setItem(SIDEBAR_KEY, collapsed.value ? '1' : '0') } catch { /* ignore */ }
}

function isGroupCollapsed(key: string): boolean {
  return collapsedGroups.value.includes(key)
}

function persistCollapsedGroups() {
  try { localStorage.setItem(GROUPS_KEY, JSON.stringify(collapsedGroups.value)) } catch { /* ignore */ }
}

function toggleGroup(key: string) {
  if (isGroupCollapsed(key)) {
    collapsedGroups.value = collapsedGroups.value.filter((k) => k !== key)
  } else {
    collapsedGroups.value = [...collapsedGroups.value, key]
  }
  persistCollapsedGroups()
}

// 外嵌入口链接要带上部署前缀（本地 `/`，远程 `/appointment/`）
const base = import.meta.env.BASE_URL
const embedUrl = (page: string) => `${base}embed/${page}`

const menuGroups: MenuGroup[] = [
  {
    key: 'overview',
    label: '总览',
    items: [
      { to: '/center', short: '中', label: '统一预约中心', title: '统一预约中心' },
    ],
  },
  {
    key: 'medtech-base',
    label: '医技基础数据',
    items: [
      { to: '/device-dict', short: '典', label: '预约功能维护（设备字典）', title: '预约功能维护（设备字典）' },
      { to: '/appt-groups', short: '组', label: '预约服务组维护', title: '预约服务组维护' },
      { to: '/medtech-schedule', short: '排', label: '医技排班管理台', title: '医技排班管理台' },
    ],
  },
  {
    key: 'medtech-appt',
    label: '医技预约与分诊',
    items: [
      { to: '/medtech/appoint-board', short: '集', label: '医技集中预约工作站', title: '医技集中预约工作站（按执行科室/多单合并）' },
      { to: '/opd/medtech-appointment', short: '门', label: '门诊医生医技预约', title: '门诊医生医技预约' },
      { to: '/ipd/medtech-appointment', short: '住', label: '住院医生医技预约', title: '住院医生医技预约' },
      { to: '/nurse/medtech-modify', short: '护', label: '护士医技预约修改', title: '护士医技预约修改' },
      { to: '/medtech/triage', short: '分', label: '医技二次分诊台', title: '医技二次分诊台' },
      { to: '/patient-blacklist', short: '黑', label: '患者黑名单管理', title: '患者黑名单管理' },
    ],
  },
  {
    key: 'bed-companion',
    label: '床位与陪诊',
    items: [
      { to: '/bed-reservation', short: '床', label: '住院床位预约', title: '住院床位预约' },
      { to: '/companion-booking', short: '陪', label: '陪诊预约与派单', title: '陪诊预约与派单' },
    ],
  },
  {
    key: 'embed',
    label: '外部嵌入独立入口',
    items: [
      { href: embedUrl('medtech-appoint-board'), short: '↗', label: '医技集中预约外嵌页', title: '医技集中预约外嵌页' },
      { href: embedUrl('opd-medtech-appointment'), short: '↗', label: '门诊医生外嵌页', title: '门诊医生外嵌页' },
      { href: embedUrl('ipd-medtech-appointment'), short: '↗', label: '住院医生外嵌页', title: '住院医生外嵌页' },
    ],
  },
]

function isGroupActive(group: MenuGroup): boolean {
  return group.items.some((item) => item.to && route.path === item.to)
}

watch(() => route.path, (path) => {
  const owner = menuGroups.find((g) => g.items.some((i) => i.to === path))
  if (owner && isGroupCollapsed(owner.key)) {
    collapsedGroups.value = collapsedGroups.value.filter((k) => k !== owner.key)
    persistCollapsedGroups()
  }
})
</script>

<style scoped>
/* ============================================================
   布局壳 · 浅色液态玻璃侧栏（文章浅色玻璃参数体系）
   浅色极光铺满全壳，侧栏玻璃化浮在其上；菜单行=玻璃层高亮
   ============================================================ */
.shell {
  display: flex;
  min-height: 100vh;
  position: relative;
  background: #f4f6f9; /* --ehr-bg */
}

/* 全壳极光场景：侧栏与内容区共享，玻璃才有可折射的色彩 */
.shell::before {
  content: '';
  position: fixed;
  inset: 0;
  z-index: 0;
  pointer-events: none;
  background:
    radial-gradient(40% 44% at 10% 16%, rgba(22, 119, 255, 0.20), transparent 70%),
    radial-gradient(34% 38% at 88% 10%, rgba(8, 145, 178, 0.15), transparent 70%),
    radial-gradient(38% 40% at 72% 90%, rgba(99, 102, 241, 0.13), transparent 72%),
    radial-gradient(30% 34% at 20% 94%, rgba(22, 163, 74, 0.09), transparent 70%);
  animation: sb-aurora 28s ease-in-out infinite alternate;
}
@keyframes sb-aurora {
  0%   { transform: translate3d(0, 0, 0) scale(1); }
  50%  { transform: translate3d(-2.5%, 2%, 0) scale(1.05); }
  100% { transform: translate3d(2%, -1.6%, 0) scale(1.04); }
}

/* ---- 浅色玻璃侧栏：白 tint 6–22% · blur2 · sat180% · bright1.06 ---- */
.sidebar {
  width: 224px;
  height: 100vh;
  position: sticky;
  top: 0;
  color: var(--ehr-text);
  padding: 14px 12px;
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  gap: 12px;
  z-index: 1;
  transition: width 0.16s ease;
  background: rgb(255 255 255 / 14%);
  backdrop-filter: blur(2px) saturate(180%) brightness(1.06);
  -webkit-backdrop-filter: blur(2px) saturate(180%) brightness(1.06);
  box-shadow:
    inset 1.5px 1.5px 1px -1px rgb(255 255 255 / 95%),
    inset -1.5px -1.5px 1px -1px rgb(255 255 255 / 55%),
    inset 0 0 0 0.5px rgb(255 255 255 / 30%),
    0 0 0 0.5px rgb(0 0 0 / 6%),
    0 0 40px rgb(15 23 42 / 10%);
}
/* 内透光层：左上主高光 + 右下微光 */
.sidebar::before {
  content: '';
  position: absolute;
  inset: 0;
  pointer-events: none;
  background:
    radial-gradient(120% 60% at 0% 0%, rgb(255 255 255 / 30%), transparent 55%),
    radial-gradient(110% 55% at 100% 100%, rgb(255 255 255 / 14%), transparent 55%);
}

/* ---- 品牌区 ---- */
.brand { display: flex; align-items: center; gap: 10px; padding: 0 6px; position: relative; }
.sidebar.collapsed { width: 58px; padding: 14px 8px; align-items: center; }
.sidebar.collapsed .brand { justify-content: center; padding: 0; }
.brand-copy { flex: 1; min-width: 0; }
.sidebar.collapsed :deep(.menu-item) { justify-content: center; padding: 8px 0; }
.menu-short {
  width: 22px;
  height: 22px;
  border-radius: 5px;
  background: rgba(15, 23, 42, 0.06);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 11px;
  font-weight: 600;
  flex-shrink: 0;
}
.sidebar:not(.collapsed) .menu-short { display: none; }
.brand-badge {
  width: 30px;
  height: 30px;
  border: 0;
  padding: 0;
  border-radius: 9px;
  background: var(--ehr-primary);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 14px;
  font-weight: 700;
  color: #fff;
  cursor: pointer;
  flex-shrink: 0;
  box-shadow: 0 2px 10px rgb(22 119 255 / 40%), inset 0 1px 0 rgb(255 255 255 / 35%);
  transition: transform 0.16s cubic-bezier(0.22, 1, 0.36, 1), box-shadow 0.16s ease, background 0.16s ease;
}
.brand-badge:hover {
  background: var(--ehr-primary-hover);
  transform: translateY(-1px);
  box-shadow: 0 4px 14px rgb(22 119 255 / 48%), inset 0 1px 0 rgb(255 255 255 / 45%);
}
.brand-badge:active {
  transform: scale(0.94);
}
.brand-name { font-weight: 700; font-size: 14px; color: rgba(0, 0, 0, 0.86); mix-blend-mode: multiply; }
.brand-sub { font-size: 11px; color: rgba(60, 60, 67, 0.7); mix-blend-mode: multiply; }

/* ---- 菜单：可折叠分组标签（带菜单数量） + 玻璃胶囊行 ---- */
.menu { display: flex; flex-direction: column; gap: 4px; position: relative; flex: 1; min-height: 0; overflow-y: auto; padding-right: 2px; }
.menu-section { display: flex; flex-direction: column; }
.menu-section + .menu-section { margin-top: 4px; }
.sidebar.collapsed .menu-section + .menu-section { margin-top: 0; }
.menu-group {
  display: flex;
  align-items: center;
  gap: 6px;
  width: 100%;
  border: 0;
  background: transparent;
  border-radius: 8px;
  font-size: 11px;
  color: rgba(60, 60, 67, 0.72);
  padding: 6px 8px;
  font-weight: 600;
  letter-spacing: 0.06em;
  text-align: left;
  cursor: pointer;
  mix-blend-mode: multiply;
  transition: background 0.16s ease, color 0.16s ease;
}
.menu-group:hover {
  background: rgb(255 255 255 / 38%);
  color: rgba(0, 0, 0, 0.86);
}
.menu-group-label {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.menu-group-count {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 18px;
  height: 16px;
  padding: 0 5px;
  border-radius: 999px;
  font-size: 10px;
  font-weight: 600;
  font-family: ui-monospace, Menlo, monospace;
  letter-spacing: 0;
  line-height: 1;
  color: rgba(60, 60, 67, 0.78);
  background: rgb(255 255 255 / 55%);
  border: 1px solid rgb(255 255 255 / 72%);
  flex-shrink: 0;
  transition: background 0.16s ease, color 0.16s ease, border-color 0.16s ease;
}
.menu-group.is-collapsed.has-active .menu-group-count {
  background: rgb(22 119 255 / 14%);
  border-color: rgb(22 119 255 / 32%);
  color: var(--ehr-primary);
}
.menu-group-chevron {
  margin-left: auto;
  flex-shrink: 0;
  opacity: 0.65;
  transition: transform 0.2s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.16s ease;
}
.menu-group:hover .menu-group-chevron { opacity: 1; }
.menu-group.is-collapsed .menu-group-chevron { transform: rotate(-90deg); }
.menu-group-body {
  display: grid;
  grid-template-rows: 1fr;
  transition: grid-template-rows 0.22s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.18s ease;
  opacity: 1;
}
.menu-group-body.is-collapsed {
  grid-template-rows: 0fr;
  opacity: 0;
  pointer-events: none;
}
.menu-group-items {
  overflow: hidden;
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding-top: 2px;
}
.menu-group-body.is-collapsed .menu-group-items { padding-top: 0; }
.menu-item {
  color: rgba(0, 0, 0, 0.86);
  text-decoration: none;
  padding: 8px 10px;
  border-radius: 10px;
  font-size: 13px;
  border: 1px solid transparent;
  mix-blend-mode: multiply;
  transition: background 0.16s ease, border-color 0.16s ease, color 0.16s ease, box-shadow 0.16s ease;
}
/* hover：白 42% 玻璃层 + 白描边（禁灰罩） */
.menu-item:hover {
  background: rgb(255 255 255 / 42%);
  border-color: rgb(255 255 255 / 70%);
}
/* 选中：主色实底胶囊（主操作色只负责选中），白字更清晰 */
.menu-item.active {
  background: var(--ehr-primary);
  border-color: var(--ehr-primary);
  color: #fff;
  font-weight: 600;
  box-shadow: 0 2px 12px rgb(22 119 255 / 35%);
}
.menu-item.active:hover { background: var(--ehr-primary-hover); border-color: var(--ehr-primary-hover); }
.menu-item.ext { color: var(--ehr-cyan); font-size: 12px; }

/* ---- 侧栏底部：线上 EHR 连接状态与登录弹窗 ---- */
.sidebar-foot { margin-top: auto; padding-top: 8px; border-top: 1px solid rgba(15, 23, 42, 0.06); }
.ehr-status {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 7px 9px;
  border-radius: 10px;
  border: 1px solid rgba(255, 255, 255, 0.72);
  background: rgba(255, 255, 255, 0.55);
  color: var(--ehr-text);
  cursor: pointer;
  text-align: left;
  transition: background 0.16s ease, border-color 0.16s ease;
}
.ehr-status:hover { background: rgba(255, 255, 255, 0.88); border-color: rgba(22, 119, 255, 0.35); }
.sidebar.collapsed .ehr-status { justify-content: center; padding: 8px 0; }
.ehr-dot { width: 8px; height: 8px; border-radius: 50%; background: #f59e0b; flex-shrink: 0; box-shadow: 0 0 0 3px rgba(245, 158, 11, 0.16); }
.ehr-dot.on { background: #16a34a; box-shadow: 0 0 0 3px rgba(22, 163, 74, 0.18); }
.ehr-status-text { display: flex; flex-direction: column; min-width: 0; line-height: 1.25; }
.ehr-status-text b { font-size: 12px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ehr-status-text small { font-size: 10.5px; color: var(--ehr-text-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

.ehr-modal-mask { position: fixed; inset: 0; background: rgba(15, 23, 42, 0.36); backdrop-filter: blur(4px); -webkit-backdrop-filter: blur(4px); display: flex; align-items: center; justify-content: center; z-index: 80; }
.ehr-modal {
  width: 400px;
  max-width: calc(100vw - 24px);
  background: rgba(255, 255, 255, 0.95);
  backdrop-filter: blur(18px) saturate(150%);
  -webkit-backdrop-filter: blur(18px) saturate(150%);
  border: 1px solid rgba(255, 255, 255, 0.9);
  border-radius: 16px;
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.95), 0 24px 60px rgba(15, 23, 42, 0.2);
  overflow: hidden;
}
.ehr-modal-head { display: flex; align-items: flex-start; justify-content: space-between; padding: 14px 18px; border-bottom: 1px solid var(--ehr-border); }
.ehr-modal-sub { font-size: 11px; color: var(--ehr-text-muted); margin-top: 2px; font-family: ui-monospace, Menlo, monospace; }
.ehr-modal-x { border: none; background: transparent; font-size: 20px; line-height: 1; color: var(--ehr-text-muted); cursor: pointer; }
.ehr-modal-body { padding: 14px 18px; display: flex; flex-direction: column; gap: 12px; }
.ehr-mode-switch { display: grid; grid-template-columns: repeat(2, 1fr); gap: 8px; }
.ehr-modal-foot { display: flex; justify-content: flex-end; gap: 8px; padding: 12px 18px; border-top: 1px solid var(--ehr-border); }

/* ---- 内容区：透出全壳极光 ---- */
.main-area { flex: 1; padding: 12px 16px; min-width: 0; position: relative; z-index: 1; }

/* ---- 可读性兜底 ---- */
@media (prefers-reduced-transparency: reduce) {
  .shell::before { display: none; }
  .sidebar { background: #ffffff; backdrop-filter: none; -webkit-backdrop-filter: none; }
}
</style>
