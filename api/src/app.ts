import {
  isImageContentType,
  normalizeTag,
  validateLogin,
  validateNewCharacter,
  validateNewComment,
  type ApiError,
  type Character,
  type CharacterDetail,
  type Comment,
  type Page,
} from "@chara/shared";
import type { Auth } from "./auth.ts";
import { EXTENSIONS, type ImageStore } from "./image-store.ts";
import type { Repository } from "./repository.ts";

/**
 * Lambda にもローカルサーバーにも依存しない「API 本体」。
 * 入力（ApiRequest）を受け取って出力（ApiResponse）を返すだけの関数なので、テストが簡単です。
 */
export interface ApiRequest {
  method: string;
  path: string;
  query: Record<string, string | undefined>;
  /** キーは小文字 */
  headers: Record<string, string | undefined>;
  body: string | undefined;
  /** 管理者のトークンが確認できたか。確認は呼び出し側（lambda.ts / local-server.ts）の仕事 */
  isAdmin: boolean;
}

export interface ApiResponse {
  status: number;
  body: unknown;
}

/** 依存するもの（保存先・ID 生成・現在時刻）を外から渡す＝「依存性の注入」 */
export interface Deps {
  repo: Repository;
  images: ImageStore;
  auth: Auth;
  newId: () => string;
  now: () => Date;
}

class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly details?: string[],
  ) {
    super(message);
  }
}

type Handler = (req: ApiRequest, params: string[], deps: Deps) => Promise<ApiResponse>;

interface Route {
  method: string;
  pattern: RegExp;
  handler: Handler;
  /** true なら管理者だけ。infra/lib/site-stack.ts の adminRoutes にも同じ経路を書く（忘れると誰も使えない） */
  admin?: true;
}

const ID = "([0-9a-f-]{36})";
const PAGE_SIZE = 20;

const routes: Route[] = [
  { method: "GET", pattern: /^\/api\/characters$/, handler: listCharacters },
  { method: "POST", pattern: /^\/api\/characters$/, handler: createCharacter, admin: true },
  { method: "GET", pattern: new RegExp(`^/api/characters/${ID}$`), handler: getCharacter },
  { method: "PUT", pattern: new RegExp(`^/api/characters/${ID}$`), handler: updateCharacter, admin: true },
  { method: "DELETE", pattern: new RegExp(`^/api/characters/${ID}$`), handler: deleteCharacter, admin: true },
  { method: "POST", pattern: new RegExp(`^/api/characters/${ID}/likes$`), handler: like },
  { method: "DELETE", pattern: new RegExp(`^/api/characters/${ID}/likes$`), handler: unlike },
  { method: "GET", pattern: new RegExp(`^/api/characters/${ID}/comments$`), handler: listComments },
  { method: "POST", pattern: new RegExp(`^/api/characters/${ID}/comments$`), handler: addComment },
  { method: "DELETE", pattern: new RegExp(`^/api/characters/${ID}/comments/${ID}$`), handler: deleteComment, admin: true },
  { method: "POST", pattern: /^\/api\/uploads$/, handler: createUpload, admin: true },
  { method: "POST", pattern: /^\/api\/login$/, handler: login },
];

export async function handle(req: ApiRequest, deps: Deps): Promise<ApiResponse> {
  try {
    for (const route of routes) {
      const match = route.pattern.exec(req.path);
      if (match && route.method === req.method.toUpperCase()) {
        if (route.admin && !req.isAdmin) throw new HttpError(401, "管理者としてログインしてください");
        return await route.handler(req, match.slice(1), deps);
      }
    }
    throw new HttpError(404, "見つかりません");
  } catch (err) {
    if (err instanceof HttpError) {
      const body: ApiError = err.details ? { message: err.message, details: err.details } : { message: err.message };
      return { status: err.status, body };
    }
    console.error(err); // CloudWatch Logs に出力される
    return { status: 500, body: { message: "サーバーでエラーが起きました" } satisfies ApiError };
  }
}

// ---------------- 各ルートの処理 ----------------

async function listCharacters(req: ApiRequest, _params: string[], { repo }: Deps): Promise<ApiResponse> {
  const tag = req.query.tag ? normalizeTag(req.query.tag) : "";
  const options = { limit: PAGE_SIZE, ...(tag ? { tag } : {}), ...(req.query.cursor ? { cursor: req.query.cursor } : {}) };
  const page = await repo.listCharacters(options);
  const body: Page<CharacterDetail> = { ...page, items: await withLikedByMe(req, page.items, repo) };
  return { status: 200, body };
}

async function createCharacter(req: ApiRequest, _params: string[], deps: Deps): Promise<ApiResponse> {
  const result = validateNewCharacter(parseJson(req.body));
  if (!result.ok) throw new HttpError(400, "入力内容を確認してください", result.errors);

  const { imageKey, ...rest } = result.value;
  const character: Character = {
    ...rest,
    id: deps.newId(),
    likeCount: 0,
    commentCount: 0,
    createdAt: deps.now().toISOString(),
    ...(imageKey ? { imageUrl: `/${imageKey}` } : {}),
  };
  await deps.repo.createCharacter(character);
  return { status: 201, body: character };
}

async function updateCharacter(req: ApiRequest, [id]: string[], deps: Deps): Promise<ApiResponse> {
  const result = validateNewCharacter(parseJson(req.body));
  if (!result.ok) throw new HttpError(400, "入力内容を確認してください", result.errors);
  const before = await deps.repo.getCharacter(id!);
  if (!before) throw new HttpError(404, "キャラクターが見つかりません");

  const { imageKey, ...rest } = result.value;
  const { kana: _oldKana, ...kept } = before; // ふりがなは空にもできるので、前の値を引き継がない
  const after: Character = { ...kept, ...rest, ...(imageKey ? { imageUrl: `/${imageKey}` } : {}) };
  if (!(await deps.repo.updateCharacter(before, after))) {
    throw new HttpError(409, "ほかの変更と重なりました。開き直して、もう一度試してください");
  }
  if (before.imageUrl !== after.imageUrl) await deleteImage(before, deps);
  return { status: 200, body: after };
}

async function deleteCharacter(_req: ApiRequest, [id]: string[], deps: Deps): Promise<ApiResponse> {
  const character = await deps.repo.getCharacter(id!);
  if (!character) throw new HttpError(404, "キャラクターが見つかりません");
  await deps.repo.deleteCharacter(character);
  await deleteImage(character, deps);
  return { status: 200, body: {} };
}

/** 使わなくなった画像を消す。失敗してもデータの変更は済んでいるので、記録だけ残して続ける */
async function deleteImage({ imageUrl }: Character, { images }: Deps): Promise<void> {
  if (!imageUrl) return;
  await images.delete(imageUrl.slice(1)).catch((err: unknown) => console.error("画像を消せませんでした", imageUrl, err));
}

async function getCharacter(req: ApiRequest, [id]: string[], { repo }: Deps): Promise<ApiResponse> {
  const character = await repo.getCharacter(id!);
  if (!character) throw new HttpError(404, "キャラクターが見つかりません");
  const [detail] = await withLikedByMe(req, [character], repo);
  return { status: 200, body: detail };
}

/** 見ている人がいいね済みかどうかを足す。1件ずつではなくまとめて調べる */
async function withLikedByMe(req: ApiRequest, characters: Character[], repo: Repository): Promise<CharacterDetail[]> {
  const clientId = getClientId(req, false);
  const liked = clientId ? await repo.likedIds(characters.map((c) => c.id), clientId) : new Set<string>();
  return characters.map((c) => ({ ...c, likedByMe: liked.has(c.id) }));
}

async function like(req: ApiRequest, [id]: string[], { repo }: Deps): Promise<ApiResponse> {
  const result = await repo.like(id!, getClientId(req, true)!);
  if (!result) throw new HttpError(404, "キャラクターが見つかりません");
  return { status: 200, body: result };
}

async function unlike(req: ApiRequest, [id]: string[], { repo }: Deps): Promise<ApiResponse> {
  const result = await repo.unlike(id!, getClientId(req, true)!);
  if (!result) throw new HttpError(404, "キャラクターが見つかりません");
  return { status: 200, body: result };
}

async function listComments(req: ApiRequest, [id]: string[], { repo }: Deps): Promise<ApiResponse> {
  const options = { limit: 50, ...(req.query.cursor ? { cursor: req.query.cursor } : {}) };
  return { status: 200, body: await repo.listComments(id!, options) };
}

async function addComment(req: ApiRequest, [id]: string[], deps: Deps): Promise<ApiResponse> {
  const result = validateNewComment(parseJson(req.body));
  if (!result.ok) throw new HttpError(400, "入力内容を確認してください", result.errors);
  const comment: Comment = {
    ...result.value,
    id: deps.newId(),
    characterId: id!,
    createdAt: deps.now().toISOString(),
  };
  if (!(await deps.repo.addComment(comment))) throw new HttpError(404, "キャラクターが見つかりません");
  return { status: 201, body: comment };
}

async function deleteComment(_req: ApiRequest, [id, commentId]: string[], { repo }: Deps): Promise<ApiResponse> {
  if (!(await repo.deleteComment(id!, commentId!))) throw new HttpError(404, "コメントが見つかりません");
  return { status: 200, body: {} };
}

async function login(req: ApiRequest, _params: string[], { auth }: Deps): Promise<ApiResponse> {
  const input = validateLogin(parseJson(req.body));
  if (!input.ok) throw new HttpError(400, "入力内容を確認してください", input.errors);
  const result = await auth.login(input.value);
  switch (result.status) {
    case "wrongCredentials":
      throw new HttpError(401, "メールアドレスかパスワードが違います");
    case "weakPassword":
      throw new HttpError(400, "新しいパスワードは12文字以上で、英小文字と数字を入れてください");
    case "tooManyRequests":
      throw new HttpError(429, "試した回数が多すぎます。しばらく待ってください");
    default:
      return { status: 200, body: result };
  }
}

async function createUpload(req: ApiRequest, _params: string[], deps: Deps): Promise<ApiResponse> {
  const body = parseJson(req.body);
  const contentType = typeof body === "object" && body !== null ? (body as { contentType?: unknown }).contentType : undefined;
  if (!isImageContentType(contentType)) {
    throw new HttpError(400, "PNG / JPEG / WebP の画像だけアップロードできます");
  }
  const imageKey = `images/${deps.newId()}.${EXTENSIONS[contentType]}`;
  return { status: 200, body: await deps.images.createUpload(imageKey, contentType) };
}

// ---------------- 小さな道具 ----------------

function parseJson(body: string | undefined): unknown {
  if (!body) return undefined;
  try {
    return JSON.parse(body);
  } catch {
    throw new HttpError(400, "JSON の形式が正しくありません");
  }
}

/**
 * 「いいね」の重複防止に使うブラウザごとの ID（ログインの代わり）。
 * ブラウザの localStorage に保存した UUID を X-Client-Id ヘッダーで送ってもらいます。
 * 管理者のログイン（auth.ts）とは別のもので、見る人のログインはありません。
 */
function getClientId(req: ApiRequest, required: boolean): string | undefined {
  const id = req.headers["x-client-id"];
  if (id && /^[0-9a-f-]{36}$/.test(id)) return id;
  if (required) throw new HttpError(400, "X-Client-Id ヘッダーが必要です");
  return undefined;
}
