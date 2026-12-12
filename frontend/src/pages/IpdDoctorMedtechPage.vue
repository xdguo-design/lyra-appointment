<script setup lang="ts">
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import MedtechAppointBoard from '../components/MedtechAppointBoard.vue'

const route = useRoute()
const initialPatientId = computed(() => ((route.query.patientId as string) || '').trim())
const initialWard = computed(
  () => ((route.query.ward as string) || (route.query.workgroup as string) || '').trim(),
)
const embedded = computed(() => route.path.startsWith('/embed'))
</script>

<template>
  <MedtechAppointBoard
    scope="IPD"
    :initial-patient-id="initialPatientId"
    :initial-workgroup="initialWard"
    :embedded="embedded"
  />
</template>
