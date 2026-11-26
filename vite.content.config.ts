import { defineConfig } from 'vite';

export default defineConfig({
  publicDir: false,
  define: {
    'process.env.NODE_ENV': JSON.stringify('production'),
  },
  build: {
    outDir: 'dist',
    emptyOutDir: false,
    copyPublicDir: false,
    target: 'es2022',
    sourcemap: false,
    lib: {
      entry: decodeURIComponent(new URL('./src/content/index.ts', import.meta.url).pathname),
      name: 'iMacRosContent',
      formats: ['iife'],
      fileName: () => 'content.js',
    },
  },
});
