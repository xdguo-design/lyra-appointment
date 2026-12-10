import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

// 部署到子路径时用 VITE_BASE 指定（如 /appointment/），本地开发保持 /
export default defineConfig({
  base: process.env.VITE_BASE || '/',
  plugins: [vue()],
  server: {
    host: '127.0.0.1',
    port: 5200,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:5201',
        changeOrigin: true,
      },
    },
  },
})
