import { defineConfig } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";
import { nodePolyfills } from 'vite-plugin-node-polyfills'

export default defineConfig({
  plugins: [
    viteSingleFile(),     
    nodePolyfills({
      include: ['path', 'fs', 'process', 'buffer'],
      globals: { Buffer: true, process: true },
    }),
  ],
  build: {
    outDir: "dist",
    rollupOptions: {
        input: process.env.INPUT
      },
  }
});