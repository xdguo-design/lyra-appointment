import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

// 部署到子路径时用 VITE_BASE 指定（如 /appointment/），本地开发保持 /
export default defineConfig({
  base: process.env.VITE_BASE || '/',
  plugins: [vue()],
  server: {
    host: '0.0.0.0',
    port: 3000,
    allowedHosts: true,
  },
})
