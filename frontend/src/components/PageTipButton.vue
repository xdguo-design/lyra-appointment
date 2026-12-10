<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'

const props = withDefaults(
  defineProps<{
    storageKey: string
    title?: string
    tips: string[]
    buttonLabel?: string
  }>(),
  {
    title: '操作提示',
    buttonLabel: '提示',
  },
)

const fullKey = `appt_tip_dismissed:${props.storageKey}`
const open = ref(false)
const unread = ref(false)
const rootRef = ref<HTMLElement | null>(null)

function readDismissed(): boolean {
  try {
    return localStorage.getItem(fullKey) === '1'
  } catch {
    return false
  }
}

function dismiss() {
  open.value = false
  unread.value = false
  try {
    localStorage.setItem(fullKey, '1')
  } catch {
    // ignore storage errors
  }
}

function toggle() {
  if (open.value) {
    dismiss()
  } else {
    open.value = true
    unread.value = false
  }
}

function onDocClick(e: MouseEvent) {
  if (!open.value) return
  const target = e.target as Node | null
  if (rootRef.value && target && !rootRef.value.contains(target)) {
    dismiss()
  }
}

onMounted(() => {
  if (!readDismissed() && props.tips.length > 0) {
    unread.value = true
  }
  document.addEventListener('click', onDocClick)
})

onBeforeUnmount(() => {
  document.removeEventListener('click', onDocClick)
})
</script>

<template>
  <div ref="rootRef" class="tip-wrap">
    <button
      type="button"
      class="btn btn-sm tip-trigger"
      :class="{ active: open }"
      :title="title"
      @click.stop="toggle"
    >
      <span class="tip-icon">?</span>
      <span>{{ buttonLabel }}</span>
      <span v-if="unread" class="tip-dot" aria-hidden="true" />
    </button>

    <div v-if="open" class="tip-popover" role="dialog" :aria-label="title">
      <div class="tip-pop-head">
        <b>{{ title }}</b>
        <button type="button" class="tip-close" aria-label="关闭" @click="dismiss">×</button>
      </div>
      <ul class="tip-list">
        <li v-for="(item, idx) in tips" :key="idx">{{ item }}</li>
      </ul>
      <div class="tip-pop-foot">
        <button type="button" class="btn btn-primary btn-sm" @click="dismiss">知道了，不再显示</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.tip-wrap {
  position: relative;
  display: inline-flex;
  align-items: center;
}

.tip-trigger {
  height: var(--ehr-ctrl-h, 30px);
  padding: 0 10px;
  border-radius: var(--ehr-ctrl-radius, 8px);
  color: var(--ehr-text-secondary);
  gap: 5px;
}

.tip-trigger.active {
  border-color: var(--ehr-primary);
  color: var(--ehr-primary);
  background: var(--ehr-primary-bg);
}

.tip-icon {
  width: 15px;
  height: 15px;
  border-radius: 50%;
  background: #e2e8f0;
  color: var(--ehr-text-secondary);
  font-size: 11px;
  font-weight: 700;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  line-height: 1;
}

.tip-trigger.active .tip-icon,
.tip-trigger:hover .tip-icon {
  background: var(--ehr-primary);
  color: #fff;
}

.tip-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--ehr-primary);
}

.tip-popover {
  position: absolute;
  top: calc(100% + 8px);
  right: 0;
  width: 340px;
  max-width: calc(100vw - 32px);
  background: rgba(255, 255, 255, 0.94);
  backdrop-filter: blur(16px) saturate(150%);
  -webkit-backdrop-filter: blur(16px) saturate(150%);
  border: 1px solid rgba(255, 255, 255, 0.9);
  border-radius: 12px;
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.95),
    0 14px 36px rgba(15, 23, 42, 0.14),
    0 0 0 1px rgba(15, 23, 42, 0.06);
  z-index: 60;
  padding: 12px 14px;
}

.tip-pop-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 8px;
  font-size: 13px;
  color: var(--ehr-text);
}

.tip-close {
  border: none;
  background: transparent;
  color: var(--ehr-text-muted);
  font-size: 16px;
  line-height: 1;
  cursor: pointer;
  padding: 0 2px;
}

.tip-close:hover {
  color: var(--ehr-text);
}

.tip-list {
  margin: 0;
  padding-left: 16px;
  display: flex;
  flex-direction: column;
  gap: 6px;
  font-size: 12.5px;
  color: var(--ehr-text-secondary);
  line-height: 1.55;
}

.tip-pop-foot {
  margin-top: 10px;
  padding-top: 8px;
  border-top: 1px solid var(--ehr-border);
  display: flex;
  justify-content: flex-end;
}
</style>
