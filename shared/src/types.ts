// ---------- 地域 ----------
// `as const` を付けると、配列の中身が string ではなく「そのままの文字列」の型になります。
export const AREAS = ["本島北部", "本島中部", "本島南部", "宮古", "八重山", "その他の離島"] as const;

// typeof AREAS[number] で "本島北部" | "本島中部" | ... というユニオン型を作れます。
export type Area = (typeof AREAS)[number];

// ---------- キャラクター ----------
export interface Character {
  id: string;
  name: string;
  /** ふりがな・ウチナーグチ名など（任意） */
  kana?: string;
  area: Area;
  description: string;
  tags: string[];
  /** 画像の URL（任意）。例: /images/xxxx.png */
  imageUrl?: string;
  likeCount: number;
  commentCount: number;
  /** ISO 8601 形式の日時文字列 */
  createdAt: string;
}

/** 見ている人によって変わる情報を足したもの。一覧と詳細の取得で返す */
export interface CharacterDetail extends Character {
  likedByMe: boolean;
}

/** 投稿フォームから送る内容。id や likeCount はサーバー側で決めるので含めません。 */
export interface NewCharacterInput {
  name: string;
  kana?: string;
  area: Area;
  description: string;
  tags: string[];
  /** アップロード済み画像のキー（任意）。例: images/xxxx.png */
  imageKey?: string;
}

// ---------- 管理者ログイン ----------
export interface LoginInput {
  email: string;
  password: string;
  /** 仮パスワードで最初にログインするときだけ必要 */
  newPassword?: string;
}

export type LoginResult =
  | { status: "ok"; token: string; /** 有効な秒数 */ expiresIn: number }
  | { status: "newPasswordRequired" };

// ---------- コメント ----------
export interface Comment {
  id: string;
  characterId: string;
  author: string;
  body: string;
  createdAt: string;
}

export interface NewCommentInput {
  author: string;
  body: string;
}

// ---------- API のレスポンス ----------
/** 一覧はページ分割して返します。nextCursor があれば「もっと見る」ができます。 */
export interface Page<T> {
  items: T[];
  nextCursor?: string;
}

export interface LikeResult {
  liked: boolean;
  likeCount: number;
}

export const IMAGE_CONTENT_TYPES = ["image/png", "image/jpeg", "image/webp"] as const;
export type ImageContentType = (typeof IMAGE_CONTENT_TYPES)[number];
/** 画像の上限（MB）。画面の表示・ブラウザのチェック・S3 の署名付き POST はすべてここから決まる */
export const MAX_IMAGE_MB = 4;
export const MAX_IMAGE_BYTES = MAX_IMAGE_MB * 1024 * 1024;

export interface UploadRequest {
  contentType: ImageContentType;
}

/** S3 へ直接アップロードするための情報（署名付き POST） */
export interface UploadTicket {
  url: string;
  fields: Record<string, string>;
  imageKey: string;
}

export interface ApiError {
  message: string;
  details?: string[];
}
