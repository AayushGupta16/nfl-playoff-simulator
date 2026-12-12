import { defineConfig, type ViteDevServer, type PreviewServer } from 'vite'
import react from '@vitejs/plugin-react'
import season from './api/season'
import markets from './api/kalshi'

function serveData(server: ViteDevServer | PreviewServer) {
  server.middlewares.use('/api/season', season)
  server.middlewares.use('/api/kalshi/markets', markets)
}

export default defineConfig({
  plugins: [react(), { name: 'nfl-data', configureServer: serveData, configurePreviewServer: serveData }],
})
