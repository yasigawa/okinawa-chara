import {
  isImageContentType,
  normalizeTag,
  validateNewCharacter,
  validateNewComment,
  type ApiError,
  type Character,
  type CharacterDetail,
  type Comment,
} from "@chara/shared";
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
}

export interface ApiResponse {
  status: number;
  body: unknown;
}

/** 依存するもの（保存先・ID 生成・現在時刻）を外から渡す＝「依存性の注入」 */
export interface Deps {
  repo: Repository;
  images: ImageStore;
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
}

const ID = "([0-9a-f-]{36})";
const PAGE_SIZE = 20;

const routes: Route[] = [
  { method: "GET", pattern: /^\/api\/characters$/, handler: listCharacters },
  { method: "POST", pattern: /^\/api\/characters$/, handler: createCharacter },
  { method: "GET", pattern: new RegExp(`^/api/characters/${ID}$`), handler: getCharacter },
  { method: "POST", pattern: new RegExp(`^/api/characters/${ID}/likes$`), handler: like },
  { method: "DELETE", pattern: new RegExp(`^/api/characters/${ID}/likes$`), handler: unlike },
  { method: "GET", pattern: new RegExp(`^/api/characters/${ID}/comments$`), handler: listComments },
  { method: "POST", pattern: new RegExp(`^/api/characters/${ID}/comments$`), handler: addComment },
  { method: "POST", pattern: /^\/api\/uploads$/, handler: createUpload },
];

export async function handle(req: ApiRequest, deps: Deps): Promise<ApiResponse> {
  try {
    for (const route of routes) {
      const match = route.pattern.exec(req.path);
      if (match && route.method === req.method.toUpperCase()) {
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
  return { status: 200, body: await repo.listCharacters(options) };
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

async function getCharacter(req: ApiRequest, [id]: string[], { repo }: Deps): Promise<ApiResponse> {
  const character = await repo.getCharacter(id!);
  if (!character) throw new HttpError(404, "キャラクターが見つかりません");
  const clientId = getClientId(req, false);
  const detail: CharacterDetail = {
    ...character,
    likedByMe: clientId ? await repo.hasLiked(character.id, clientId) : false,
  };
  return { status: 200, body: detail };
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
 * ※ 本格的にやるなら Amazon Cognito でログインを付けます（docs/GUIDE.md の「次の一歩」参照）
 */
function getClientId(req: ApiRequest, required: boolean): string | undefined {
  const id = req.headers["x-client-id"];
  if (id && /^[0-9a-f-]{36}$/.test(id)) return id;
  if (required) throw new HttpError(400, "X-Client-Id ヘッダーが必要です");
  return undefined;
}
