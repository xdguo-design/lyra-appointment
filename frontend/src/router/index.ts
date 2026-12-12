import { createRouter, createWebHistory } from 'vue-router'
import ConsoleLayout from '../layouts/ConsoleLayout.vue'
import EmbedLayout from '../layouts/EmbedLayout.vue'

export const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes: [
    {
      path: '/',
      component: ConsoleLayout,
      redirect: '/center',
      children: [
        { path: 'center', name: 'center', component: () => import('../pages/AppointmentCenterPage.vue') },
        { path: 'medtech/appoint-board', name: 'medtech-appoint-board', component: () => import('../pages/PatientAppointBoardPage.vue') },
        { path: 'device-dict', name: 'device-dict', component: () => import('../pages/DeviceDictPage.vue') },
        { path: 'appt-groups', name: 'appt-groups', component: () => import('../pages/ApptGroupMaintenancePage.vue') },
        { path: 'medtech-schedule', name: 'medtech-schedule', component: () => import('../pages/MedtechSchedulePage.vue') },
        { path: 'opd/medtech-appointment', name: 'opd-medtech', component: () => import('../pages/OpdDoctorMedtechPage.vue') },
        { path: 'ipd/medtech-appointment', name: 'ipd-medtech', component: () => import('../pages/IpdDoctorMedtechPage.vue') },
        { path: 'nurse/medtech-modify', name: 'nurse-medtech', component: () => import('../pages/NurseMedtechModifyPage.vue') },
        { path: 'medtech/triage', name: 'medtech-triage', component: () => import('../pages/MedtechTriagePage.vue') },
        { path: 'patient-blacklist', name: 'patient-blacklist', component: () => import('../pages/PatientBlacklistPage.vue') },
        { path: 'bed-reservation', name: 'bed-reservation', component: () => import('../pages/BedReservationPage.vue') },
        { path: 'companion-booking', name: 'companion-booking', component: () => import('../pages/CompanionBookingPage.vue') },
      ],
    },
    // 对外提供无导航壳层的独立页面（供 EHR 医生站或外部系统直接嵌入/单独打开）
    {
      path: '/embed',
      component: EmbedLayout,
      children: [
        {
          path: 'medtech-appoint-board',
          name: 'embed-medtech-appoint-board',
          component: () => import('../pages/PatientAppointBoardPage.vue'),
        },
        {
          path: 'opd-medtech-appointment',
          name: 'embed-opd-medtech',
          component: () => import('../pages/OpdDoctorMedtechPage.vue'),
        },
        {
          path: 'ipd-medtech-appointment',
          name: 'embed-ipd-medtech',
          component: () => import('../pages/IpdDoctorMedtechPage.vue'),
        },
      ],
    },
  ],
})
