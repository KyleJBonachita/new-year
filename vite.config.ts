import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  server: { host: true, port: 5190 },
  preview: { port: 4190 },
  build: { target: 'es2022', assetsInlineLimit: 0 },
});
