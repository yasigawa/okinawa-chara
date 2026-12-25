import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config"; // vite の設定に test 欄を足せるようにしたもの

// 開発中（npm run dev）は /api と /images をローカル API サーバーへ転送します。
// 本番では CloudFront が同じ役割（/api → API Gateway、/images → S3）を担います。
const API = process.env.API_ORIGIN ?? "http://localhost:8787";

export default defineConfig({
  plugins: [react()],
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
  test: {
    environment: "jsdom", // テスト中だけ、ブラウザの代わりをする仮の画面を使う
  },
});
