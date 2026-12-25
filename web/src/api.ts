import type {
  ApiError,
  Character,
  CharacterDetail,
  Comment,
  ImageContentType,
  LikeResult,
  LoginInput,
  LoginResult,
  NewCharacterInput,
  NewCommentInput,
  Page,
  UploadTicket,
} from "@chara/shared";
import { MAX_IMAGE_MB } from "@chara/shared";
import { getToken } from "./session.ts";

/** API がエラーを返したときに投げる例外。画面でメッセージを表示するのに使います。 */
export class ApiFailure extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly details: string[] = [],
  ) {
    super(message);
  }
}

/** ブラウザごとの ID（いいねの重複防止用）。初回に作って localStorage に保存します。 */
function getClientId(): string {
  const KEY = "chara-client-id";
  try {
    const saved = localStorage.getItem(KEY);
    if (saved) return saved;
    const id = crypto.randomUUID();
    localStorage.setItem(KEY, id);
    return id;
  } catch {
    return crypto.randomUUID(); // localStorage が使えない環境ではその場限りの ID
  }
}
const clientId = getClientId();

/**
 * fetch を包んだ共通関数。<T> で「返ってくる JSON の型」を呼び出し側が指定します。
 * 同じ origin の /api を呼ぶので、CORS の設定は不要です（CloudFront が振り分けます）。
 */
async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const token = getToken();
  const init: RequestInit = {
    method,
    headers: {
      "content-type": "application/json",
      "x-client-id": clientId,
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
  };
  if (body !== undefined) init.body = JSON.stringify(body);
  const res = await fetch(path, init);
  const data: unknown = await res.json().catch(() => undefined);
  if (res.status === 401 && token) {
    // ここで自動でログアウトすると、書きかけの内容が画面ごと消えてしまうので、案内だけ出す
    throw new ApiFailure(401, "ログインの期限が切れました。ログアウトして、もう一度ログインしてください。");
  }
  if (!res.ok) {
    const err = (data ?? {}) as Partial<ApiError>;
    throw new ApiFailure(res.status, err.message ?? `エラー (${res.status})`, err.details ?? []);
  }
  return data as T;
}

function query(params: Record<string, string | undefined>): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v) q.set(k, v);
  const s = q.toString();
  return s ? `?${s}` : "";
}

export const api = {
  listCharacters: (tag?: string, cursor?: string) =>
    request<Page<CharacterDetail>>("GET", `/api/characters${query({ tag, cursor })}`),

  getCharacter: (id: string) => request<CharacterDetail>("GET", `/api/characters/${id}`),

  createCharacter: (input: NewCharacterInput) => request<Character>("POST", "/api/characters", input),
  updateCharacter: (id: string, input: NewCharacterInput) => request<Character>("PUT", `/api/characters/${id}`, input),
  deleteCharacter: (id: string) => request<unknown>("DELETE", `/api/characters/${id}`),

  login: (input: LoginInput) => request<LoginResult>("POST", "/api/login", input),

  like: (id: string) => request<LikeResult>("POST", `/api/characters/${id}/likes`),
  unlike: (id: string) => request<LikeResult>("DELETE", `/api/characters/${id}/likes`),

  listComments: (id: string, cursor?: string) =>
    request<Page<Comment>>("GET", `/api/characters/${id}/comments${query({ cursor })}`),

  addComment: (id: string, input: NewCommentInput) =>
    request<Comment>("POST", `/api/characters/${id}/comments`, input),
  deleteComment: (id: string, commentId: string) =>
    request<unknown>("DELETE", `/api/characters/${id}/comments/${commentId}`),

  /** 画像をアップロードして imageKey を返す（1. 署名をもらう → 2. S3 に直接送る） */
  async uploadImage(file: File): Promise<string> {
    const ticket = await request<UploadTicket>("POST", "/api/uploads", {
      contentType: file.type as ImageContentType,
    });
    const form = new FormData();
    for (const [k, v] of Object.entries(ticket.fields)) form.append(k, v);
    form.append("file", file); // S3 の決まりで、ファイルは最後に追加する
    const res = await fetch(ticket.url, { method: "POST", body: form });
    if (!res.ok) throw new ApiFailure(res.status, `画像のアップロードに失敗しました（${MAX_IMAGE_MB}MB 以下の PNG/JPEG/WebP にしてください）`);
    return ticket.imageKey;
  },
};
