import { defineConfig } from "vite";

// 開発中（npm run dev）は /api と /images をローカル API サーバーへ転送します。
// 本番では CloudFront が同じ役割（/api → API Gateway、/images → S3）を担います。
const API = process.env.API_ORIGIN ?? "http://localhost:8787";

export default defineConfig({
  server: {
    port: 5173,
    proxy: {
      "/api": { target: API, changeOrigin: true },
      "/images": { target: API, changeOrigin: true },
    },
  },
  build: {
    outDir: "dist",
    emptyOutDir: true,
  },
});
