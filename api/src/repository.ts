import type { Character, Comment, LikeResult, Page } from "@chara/shared";

export interface ListOptions {
  tag?: string;
  cursor?: string;
  limit: number;
}

/**
 * データの保存先の「約束ごと（インターフェース）」。
 * 本番は DynamoDB 版、ローカル開発とテストはメモリ版を使います。
 * API 本体（app.ts）はこのインターフェースしか知らないので、保存先を差し替えても動きます。
 */
export interface Repository {
  createCharacter(character: Character): Promise<void>;
  /** before から after に書き換える。先に消された・変えられたときは false */
  updateCharacter(before: Character, after: Character): Promise<boolean>;
  /** キャラと、そのタグ・いいね・コメントをまとめて消す */
  deleteCharacter(character: Character): Promise<void>;
  getCharacter(id: string): Promise<Character | undefined>;
  listCharacters(options: ListOptions): Promise<Page<Character>>;

  /** characterIds のうち、この人がいいね済みのもの */
  likedIds(characterIds: string[], clientId: string): Promise<Set<string>>;
  /** キャラが存在しなければ undefined */
  like(characterId: string, clientId: string): Promise<LikeResult | undefined>;
  unlike(characterId: string, clientId: string): Promise<LikeResult | undefined>;

  /** キャラが存在しなければ false */
  addComment(comment: Comment): Promise<boolean>;
  /** コメントが存在しなければ false */
  deleteComment(characterId: string, commentId: string): Promise<boolean>;
  listComments(characterId: string, options: Omit<ListOptions, "tag">): Promise<Page<Comment>>;
}

/** カーソル（「次のページはここから」という目印）を URL に載せられる文字列にする */
export function encodeCursor(key: Record<string, unknown> | undefined): string | undefined {
  return key ? Buffer.from(JSON.stringify(key)).toString("base64url") : undefined;
}

export function decodeCursor(cursor: string | undefined): Record<string, unknown> | undefined {
  if (!cursor) return undefined;
  try {
    const parsed: unknown = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"));
    if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    // 壊れたカーソルは無視して先頭から返す
  }
  return undefined;
}
