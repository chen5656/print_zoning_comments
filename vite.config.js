import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  base: '/customgispages/zoning_response_comments_formatter/',
  optimizeDeps: {
    exclude: ['@arcgis/core'],
  },
  build: {
    commonjsOptions: {
      ignoreTryCatch: false,
    },
  },
})

