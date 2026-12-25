import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Character, CharacterDetail, Comment, LikeResult, Page } from "@chara/shared";
import { handle, type ApiRequest, type Deps } from "../src/app.ts";
import { LocalAuth } from "../src/auth.ts";
import { LocalImageStore } from "../src/image-store.ts";
import { MemoryRepository } from "../src/memory-repository.ts";

// テストでは ID と時刻を決め打ちにして、結果を予測できるようにする
function makeDeps(): Deps {
  let n = 0;
  let t = Date.parse("2026-01-01T00:00:00Z");
  return {
    repo: new MemoryRepository(),
    images: new LocalImageStore(),
    auth: new LocalAuth(),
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
    isAdmin: true,
  };
}

const visitor = (req: ApiRequest): ApiRequest => ({ ...req, isAdmin: false });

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

  it("一覧でも、自分がいいねしたキャラが分かる", async () => {
    const a = await post("A", ["海"]);
    await post("B", ["海"]);
    await handle(request("POST", `/api/characters/${a.id}/likes`), deps);
    const liked = async (req: ApiRequest) =>
      ((await handle(req, deps)).body as Page<CharacterDetail>).items.map((c) => [c.name, c.likedByMe]);

    expect(await liked(request("GET", "/api/characters"))).toEqual([["B", false], ["A", true]]);
    expect(await liked(request("GET", "/api/characters", undefined, { tag: "海" }))).toEqual([["B", false], ["A", true]]);
    const other = { ...request("GET", "/api/characters"), headers: {} };
    expect(await liked(other)).toEqual([["B", false], ["A", false]]); // 別の人には付かない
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

  it("管理者でなければ、投稿・画像・編集・削除は 401。いいねとコメントはできる", async () => {
    const c = await post("A", []);
    const path = `/api/characters/${c.id}`;
    const input = { name: "B", area: "宮古", description: "x", tags: [] };
    const comment = (await handle(request("POST", `${path}/comments`, { body: "x" }), deps)).body as Comment;
    for (const req of [
      request("POST", "/api/characters", input),
      request("POST", "/api/uploads", { contentType: "image/png" }),
      request("PUT", path, input),
      request("DELETE", path),
      request("DELETE", `${path}/comments/${comment.id}`),
    ]) {
      expect((await handle(visitor(req), deps)).status).toBe(401);
    }
    expect((await handle(request("GET", path), deps)).body).toMatchObject({ name: "A", commentCount: 1 });
    expect((await handle(visitor(request("POST", `${path}/likes`)), deps)).status).toBe(200);
    expect((await handle(visitor(request("POST", `${path}/comments`, { body: "y" })), deps)).status).toBe(201);
  });

  it("編集すると内容とタグが変わり、いいね数・投稿日・画像は残る", async () => {
    const image = "images/33333333-3333-3333-3333-333333333333.png";
    const body = { name: "A", kana: "えー", area: "宮古", description: "x", tags: ["海"], imageKey: image };
    const c = (await handle(request("POST", "/api/characters", body), deps)).body as Character;
    await handle(request("POST", `/api/characters/${c.id}/likes`), deps);
    const res = await handle(
      request("PUT", `/api/characters/${c.id}`, { name: "B", area: "八重山", description: "y", tags: ["山"] }),
      deps,
    );
    expect(res.body).toEqual({
      id: c.id,
      name: "B",
      area: "八重山",
      description: "y",
      tags: ["山"],
      likeCount: 1,
      commentCount: 0,
      createdAt: c.createdAt,
      imageUrl: `/${image}`,
    });
    const byTag = async (tag: string) =>
      ((await handle(request("GET", "/api/characters", undefined, { tag }), deps)).body as Page<Character>).items.length;
    expect([await byTag("海"), await byTag("山")]).toEqual([0, 1]);
  });

  it("差し替えた画像と、消したキャラの画像は消える", async () => {
    const key = (n: number) => `images/33333333-3333-3333-3333-33333333333${n}.png`;
    const input = { name: "A", area: "宮古", description: "x", tags: [] };
    const remove = vi.spyOn(deps.images, "delete");
    const c = (await handle(request("POST", "/api/characters", { ...input, imageKey: key(1) }), deps)).body as Character;
    const path = `/api/characters/${c.id}`;
    await handle(request("PUT", path, { ...input, imageKey: key(2) }), deps);
    expect(remove).toHaveBeenLastCalledWith(key(1));
    expect((await handle(request("DELETE", path), deps)).status).toBe(200);
    expect(remove).toHaveBeenLastCalledWith(key(2));
    expect((await handle(request("GET", path), deps)).status).toBe(404);
  });

  it("コメントを消すと件数が減る。2回目は 404", async () => {
    const c = await post("A", []);
    const path = `/api/characters/${c.id}`;
    const comment = (await handle(request("POST", `${path}/comments`, { body: "x" }), deps)).body as Comment;
    expect((await handle(request("DELETE", `${path}/comments/${comment.id}`), deps)).status).toBe(200);
    expect((await handle(request("DELETE", `${path}/comments/${comment.id}`), deps)).status).toBe(404);
    expect((await handle(request("GET", path), deps)).body).toMatchObject({ commentCount: 0 });
  });

  it("ログインは、正しいときだけトークンを返す", async () => {
    const login = (password: string) =>
      handle(visitor(request("POST", "/api/login", { email: LocalAuth.EMAIL, password })), deps);
    expect((await login("まちがい")).status).toBe(401);
    expect((await login("")).status).toBe(400);
    expect((await login(LocalAuth.PASSWORD)).body).toMatchObject({ status: "ok", expiresIn: 3600 });
  });
});
