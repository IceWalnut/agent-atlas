import { defineConfig } from 'vite'

export default defineConfig({
  server: {
    watch: { awaitWriteFinish: { stabilityThreshold: 150, pollInterval: 30 } }
  }
})
