import type { Character } from "@chara/shared";
import type { ReactNode } from "react";
import { ApiFailure } from "../api.ts";
import { tagHref } from "../route.ts";

/**
 * いろいろな画面で使う小さな部品。
 * {c.name} のように埋め込んだ文字は、React が必ず「ただの文字」として表示します。
 * 投稿内容に <script> が入っていても実行されません（XSS 対策）。
 * それを無効にする dangerouslySetInnerHTML は、このプロジェクトでは使いません。
 */

/** 画像がないときは名前の1文字目を大きく表示する */
export function Portrait({ character, className }: { character: Pick<Character, "name" | "imageUrl">; className: string }) {
  if (character.imageUrl) {
    return <img className={className} loading="lazy" src={character.imageUrl} alt={character.name} />;
  }
  return (
    <div className={`${className} placeholder`} aria-hidden="true">
      {[...character.name][0] ?? "？"}
    </div>
  );
}

export function TagLinks({ tags, className = "tags" }: { tags: string[]; className?: string }) {
  return (
    <div className={className}>
      {tags.map((tag) => (
        <a key={tag} className="tag" href={tagHref(tag)}>
          #{tag}
        </a>
      ))}
    </div>
  );
}

export function ErrorBox({ error }: { error: unknown }) {
  if (!(error instanceof ApiFailure)) {
    return (
      <div className="error" role="alert">
        通信に失敗しました。時間をおいて試してください。
      </div>
    );
  }
  return (
    <div className="error" role="alert">
      <p>{error.message}</p>
      {error.details.length > 0 && <ErrorList messages={error.details} />}
    </div>
  );
}

export function ErrorList({ messages }: { messages: string[] }) {
  return (
    <ul>
      {messages.map((m) => (
        <li key={m}>{m}</li>
      ))}
    </ul>
  );
}

/** フォームの1項目（見出し・入力欄・説明） */
export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="field">
      <span className="label">{label}</span>
      {children}
      {hint && <small>{hint}</small>}
    </label>
  );
}

export function Loading() {
  return <p className="loading">読み込み中…</p>;
}

export function formatDate(iso: string): string {
  return new Date(iso).toLocaleString("ja-JP", { dateStyle: "medium", timeStyle: "short" });
}
