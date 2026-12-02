import { defineConfig } from 'vite'

export default defineConfig({
  // Relative base so the same build works on GitHub Pages project sites and local preview.
  base: './',
  build: {
    target: 'es2022',
    sourcemap: true,
    chunkSizeWarningLimit: 2500,
    rollupOptions: {
      input: {
        landing: 'index.html',
        play: 'play.html'
      }
    }
  },
  worker: { format: 'es' },
  server: { port: 5173, host: true }
})
