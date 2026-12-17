import { beforeEach, describe, expect, it } from "vitest";
import type { Character, CharacterDetail, LikeResult, Page } from "@chara/shared";
import { handle, type ApiRequest, type Deps } from "../src/app.ts";
import { LocalImageStore } from "../src/image-store.ts";
import { MemoryRepository } from "../src/memory-repository.ts";

// テストでは ID と時刻を決め打ちにして、結果を予測できるようにする
function makeDeps(): Deps {
  let n = 0;
  let t = Date.parse("2026-01-01T00:00:00Z");
  return {
    repo: new MemoryRepository(),
    images: new LocalImageStore(),
    newId: () => `00000000-0000-0000-0000-${String(++n).padStart(12, "0")}`,
    now: () => new Date((t += 1000)),
  };
}

const CLIENT = "11111111-1111-1111-1111-111111111111";

function request(method: string, path: string, body?: unknown, query: Record<string, string> = {}): ApiRequest {
  return {
    method,
    path,
    query,
    headers: { "x-client-id": CLIENT },
    body: body === undefined ? undefined : JSON.stringify(body),
  };
}

describe("API", () => {
  let deps: Deps;
  beforeEach(() => {
    deps = makeDeps();
  });

  async function post(name: string, tags: string[]): Promise<Character> {
    const res = await handle(
      request("POST", "/api/characters", { name, area: "宮古", description: "テスト", tags }),
      deps,
    );
    expect(res.status).toBe(201);
    return res.body as Character;
  }

  it("投稿して新しい順に一覧できる", async () => {
    await post("A", ["海"]);
    await post("B", ["山"]);
    const res = await handle(request("GET", "/api/characters"), deps);
    const page = res.body as Page<Character>;
    expect(page.items.map((c) => c.name)).toEqual(["B", "A"]);
  });

  it("タグで絞り込める（# や大文字も吸収）", async () => {
    await post("A", ["Sea"]);
    await post("B", ["山"]);
    const res = await handle(request("GET", "/api/characters", undefined, { tag: "#SEA" }), deps);
    expect((res.body as Page<Character>).items.map((c) => c.name)).toEqual(["A"]);
  });

  it("入力が不正なら 400 と理由を返す", async () => {
    const res = await handle(request("POST", "/api/characters", { name: "", area: "x", tags: [] }), deps);
    expect(res.status).toBe(400);
  });

  it("いいねは1人1回、取り消しもできる", async () => {
    const c = await post("A", []);
    const path = `/api/characters/${c.id}/likes`;
    await handle(request("POST", path), deps);
    const twice = await handle(request("POST", path), deps);
    expect(twice.body as LikeResult).toEqual({ liked: true, likeCount: 1 });

    const detail = (await handle(request("GET", `/api/characters/${c.id}`), deps)).body as CharacterDetail;
    expect(detail.likedByMe).toBe(true);

    const undo = await handle(request("DELETE", path), deps);
    expect(undo.body as LikeResult).toEqual({ liked: false, likeCount: 0 });
  });

  it("コメントを付けると件数が増える", async () => {
    const c = await post("A", []);
    const res = await handle(request("POST", `/api/characters/${c.id}/comments`, { author: "", body: "めんそーれ" }), deps);
    expect(res.status).toBe(201);
    const detail = (await handle(request("GET", `/api/characters/${c.id}`), deps)).body as Character;
    expect(detail.commentCount).toBe(1);
  });

  it("存在しないキャラへのいいねは 404", async () => {
    const res = await handle(request("POST", "/api/characters/99999999-9999-9999-9999-999999999999/likes"), deps);
    expect(res.status).toBe(404);
  });

  it("画像は PNG/JPEG/WebP だけ受け付ける", async () => {
    const ng = await handle(request("POST", "/api/uploads", { contentType: "image/gif" }), deps);
    expect(ng.status).toBe(400);
    const ok = await handle(request("POST", "/api/uploads", { contentType: "image/png" }), deps);
    expect(ok.status).toBe(200);
  });
});
