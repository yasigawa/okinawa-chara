/**
 * ローカル開発用の API サーバー（AWS なしで動きます）。
 * データはメモリに保存するので、止めると消えます。
 *   npm run dev:api  →  http://localhost:8787
 */
import { randomUUID } from "node:crypto";
import { createServer, type IncomingMessage } from "node:http";
import { MAX_IMAGE_BYTES, type Character } from "@chara/shared";
import { handle, type Deps } from "./app.ts";
import { LocalAuth } from "./auth.ts";
import { LocalImageStore } from "./image-store.ts";
import { MemoryRepository } from "./memory-repository.ts";

const PORT = Number(process.env.PORT ?? 8787);
const images = new LocalImageStore();
const repo = new MemoryRepository();
const auth = new LocalAuth();
const deps: Deps = { repo, images, auth, newId: randomUUID, now: () => new Date() };

await seed(repo);

async function readBody(req: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks);
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", `http://localhost:${PORT}`);
  const method = req.method ?? "GET";

  // ---- ローカル専用: 画像のアップロードと配信（本番では S3 + CloudFront が担当） ----
  if (method === "POST" && url.pathname === "/api/_local/upload") {
    const raw = await readBody(req);
    // Node 標準の Request を使って multipart/form-data を読み取る
    const headers = new Headers({ "content-type": req.headers["content-type"] ?? "" });
    const form = await new Request(url, { method, headers, body: raw }).formData();
    const key = form.get("key");
    const file = form.get("file");
    if (typeof key !== "string" || !(file instanceof Blob) || file.size > MAX_IMAGE_BYTES) {
      res.writeHead(400).end();
      return;
    }
    images.files.set(key, { contentType: file.type, data: Buffer.from(await file.arrayBuffer()) });
    res.writeHead(204).end();
    return;
  }
  if (method === "GET" && url.pathname.startsWith("/images/")) {
    const file = images.files.get(url.pathname.slice(1));
    if (!file) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, { "content-type": file.contentType }).end(file.data);
    return;
  }

  // ---- それ以外は本番と同じ API 本体（app.ts）に渡す ----
  const body = (await readBody(req)).toString("utf8");
  const headers: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(req.headers)) headers[k] = Array.isArray(v) ? v.join(",") : v;

  const result = await handle(
    {
      method,
      path: url.pathname,
      query: Object.fromEntries(url.searchParams),
      headers,
      body: body || undefined,
      isAdmin: auth.isAdmin(headers.authorization),
    },
    deps,
  );
  console.log(`${method} ${url.pathname} → ${result.status}`);
  res.writeHead(result.status, { "content-type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(result.body));
});

server.listen(PORT, () => {
  console.log(`ローカル API: http://localhost:${PORT}/api/characters`);
  console.log(`管理者ログイン（ローカル専用）: ${LocalAuth.EMAIL} / ${LocalAuth.PASSWORD}`);
});

/** 動作確認用のサンプルデータ */
async function seed(r: MemoryRepository): Promise<void> {
  const samples: Omit<Character, "id" | "likeCount" | "commentCount" | "createdAt">[] = [
    {
      name: "ちゅらまる",
      kana: "ちゅらまる",
      area: "本島南部",
      description: "サンゴ礁を見守る小さなシーサー。満月の夜だけ海に潜る。",
      tags: ["シーサー", "海", "守り神"],
    },
    {
      name: "ゴーヤーマン太",
      area: "本島中部",
      description: "苦いけど根は優しい。夏バテした人を見つけるとチャンプルーを作ってくれる。",
      tags: ["ゴーヤー", "食べもの", "ヒーロー"],
    },
    {
      name: "ヤシガニのガニ爺",
      area: "八重山",
      description: "島のことなら何でも知っている長老。夜の森でゆんたくするのが趣味。",
      tags: ["ヤシガニ", "森", "長老"],
    },
  ];
  const base = Date.now();
  for (const [i, s] of samples.entries()) {
    await r.createCharacter({
      ...s,
      id: randomUUID(),
      likeCount: 0,
      commentCount: 0,
      createdAt: new Date(base - i * 60_000).toISOString(),
    });
  }
}
