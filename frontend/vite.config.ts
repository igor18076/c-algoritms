import { defineConfig } from 'vite';
import { resolve } from 'node:path';

// Сборка фронтенда прямо в wwwroot ASP.NET Core.
// Оттуда приложение раздаётся как статика + SPA-fallback на index.html.
export default defineConfig({
  base: '/',
  build: {
    outDir: resolve(__dirname, '../src/AlgoLab.Web/wwwroot'),
    emptyOutDir: true,
    target: 'es2020',
    sourcemap: false,
    chunkSizeWarningLimit: 5000,
    rollupOptions: {
      output: {
        // Стабильные имена воркеров Monaco, чтобы они копировались предсказуемо.
        manualChunks: undefined,
      },
    },
  },
  server: {
    port: 5173,
    proxy: {
      // При локальной разработке проксируем API на ASP.NET Core.
      '/api': {
        target: 'http://localhost:5000',
        changeOrigin: true,
        secure: false,
      },
    },
  },
});
