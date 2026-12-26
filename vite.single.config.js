import { defineConfig } from 'vite';
export default defineConfig({
  base: './',
  build: {
    target: 'es2022', outDir: 'dist-single', chunkSizeWarningLimit: 2000,
    rollupOptions: { input: { game: 'index.html' }, output: { inlineDynamicImports: true } },
  },
});
