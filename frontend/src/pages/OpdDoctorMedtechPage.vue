<script setup lang="ts">
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import MedtechAppointBoard from '../components/MedtechAppointBoard.vue'

const route = useRoute()
const initialPatientId = computed(() => ((route.query.patientId as string) || '').trim())
const initialWorkgroup = computed(
  () => ((route.query.workgroup as string) || (route.query.dept as string) || '').trim(),
)
const embedded = computed(() => route.path.startsWith('/embed'))
</script>

<template>
  <MedtechAppointBoard
    scope="OPD"
    :initial-patient-id="initialPatientId"
    :initial-workgroup="initialWorkgroup"
    :embedded="embedded"
  />
</template>
