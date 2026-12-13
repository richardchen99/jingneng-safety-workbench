import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';
export default defineConfig({
  base: './',
  plugins: [react(), viteSingleFile()],
  build: { outDir: 'demo', assetsInlineLimit: 100000000, cssCodeSplit: false, reportCompressedSize: true, target: 'es2022' }
});
