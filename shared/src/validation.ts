import {
  AREAS,
  IMAGE_CONTENT_TYPES,
  type Area,
  type ImageContentType,
  type LoginInput,
  type NewCharacterInput,
  type NewCommentInput,
} from "./types.ts";

// 「成功」か「失敗」のどちらかを表す型（判別可能なユニオン型）。
// if (result.ok) と書くと、TypeScript が中で value / errors のどちらがあるかを自動で絞り込みます。
export type Result<T> = { ok: true; value: T } | { ok: false; errors: string[] };

export const LIMITS = {
  name: 30,
  kana: 40,
  description: 1000,
  tags: 8,
  tag: 20,
  author: 30,
  comment: 500,
} as const;

/** タグを揃える: 前後の空白と先頭の # を取り、英字は小文字にする */
export function normalizeTag(raw: string): string {
  return raw.trim().replace(/^#+/, "").trim().toLowerCase();
}

/** "シーサー, 海  #守り神" のような文字列をタグ配列にする */
export function parseTags(raw: string): string[] {
  const tags = raw
    .split(/[,、\s]+/)
    .map(normalizeTag)
    .filter((t) => t.length > 0);
  return [...new Set(tags)]; // 重複を取り除く
}

// unknown は「何が入っているか分からない」型。使う前に必ず中身を確かめる必要があります。
function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function isArea(v: unknown): v is Area {
  return typeof v === "string" && (AREAS as readonly string[]).includes(v);
}

export function isImageContentType(v: unknown): v is ImageContentType {
  return typeof v === "string" && (IMAGE_CONTENT_TYPES as readonly string[]).includes(v);
}

const IMAGE_KEY_PATTERN = /^images\/[0-9a-f-]{36}\.(png|jpg|webp)$/;

function text(v: unknown): string {
  return typeof v === "string" ? v.trim() : "";
}

/** リクエストの JSON（中身は信用できない）を検査して NewCharacterInput に変換する */
export function validateNewCharacter(input: unknown): Result<NewCharacterInput> {
  if (!isRecord(input)) return { ok: false, errors: ["JSON オブジェクトを送ってください"] };

  const errors: string[] = [];
  const name = text(input.name);
  const kana = text(input.kana);
  const description = text(input.description);

  if (name.length === 0) errors.push("名前は必須です");
  if (name.length > LIMITS.name) errors.push(`名前は${LIMITS.name}文字以内にしてください`);
  if (kana.length > LIMITS.kana) errors.push(`ふりがなは${LIMITS.kana}文字以内にしてください`);
  if (!isArea(input.area)) errors.push("地域を選んでください");
  if (description.length === 0) errors.push("紹介文は必須です");
  if (description.length > LIMITS.description)
    errors.push(`紹介文は${LIMITS.description}文字以内にしてください`);

  let tags: string[] = [];
  if (!Array.isArray(input.tags) || !input.tags.every((t) => typeof t === "string")) {
    errors.push("タグは文字列の配列で送ってください");
  } else {
    tags = [...new Set(input.tags.map(normalizeTag).filter((t) => t.length > 0))];
    if (tags.length > LIMITS.tags) errors.push(`タグは${LIMITS.tags}個までです`);
    if (tags.some((t) => t.length > LIMITS.tag)) errors.push(`タグは1つ${LIMITS.tag}文字以内です`);
  }

  const imageKey = input.imageKey;
  if (imageKey !== undefined && (typeof imageKey !== "string" || !IMAGE_KEY_PATTERN.test(imageKey))) {
    errors.push("画像の指定が正しくありません");
  }

  if (errors.length > 0 || !isArea(input.area)) return { ok: false, errors };

  const value: NewCharacterInput = { name, area: input.area, description, tags };
  if (kana) value.kana = kana;
  if (typeof imageKey === "string") value.imageKey = imageKey;
  return { ok: true, value };
}

export function validateLogin(input: unknown): Result<LoginInput> {
  if (!isRecord(input)) return { ok: false, errors: ["JSON オブジェクトを送ってください"] };
  const { password, newPassword } = input; // パスワードは空白も文字のうちなので、trim しない
  const email = text(input.email);
  if (!email || email.length > 128 || !isPassword(password)) {
    return { ok: false, errors: ["メールアドレスとパスワードを入力してください"] };
  }
  if (newPassword === undefined) return { ok: true, value: { email, password } };
  if (!isPassword(newPassword)) return { ok: false, errors: ["新しいパスワードを入力してください"] };
  return { ok: true, value: { email, password, newPassword } };
}

function isPassword(v: unknown): v is string {
  return typeof v === "string" && v.length > 0 && v.length <= 256;
}

export function validateNewComment(input: unknown): Result<NewCommentInput> {
  if (!isRecord(input)) return { ok: false, errors: ["JSON オブジェクトを送ってください"] };
  const errors: string[] = [];
  const author = text(input.author) || "名無しのうちなーんちゅ";
  const body = text(input.body);
  if (author.length > LIMITS.author) errors.push(`名前は${LIMITS.author}文字以内にしてください`);
  if (body.length === 0) errors.push("コメントを入力してください");
  if (body.length > LIMITS.comment) errors.push(`コメントは${LIMITS.comment}文字以内にしてください`);
  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, value: { author, body } };
}
