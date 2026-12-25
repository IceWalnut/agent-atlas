import { projectsPlugin } from './server/plugin.ts'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [projectsPlugin()],
  server: {
    cors: false,
    watch: { awaitWriteFinish: { stabilityThreshold: 150, pollInterval: 30 } }
  }
})
