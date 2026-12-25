import type { CharacterDetail } from "@chara/shared";
import { useState } from "react";
import { characterHref } from "../route.ts";
import { CommentSection } from "./CommentSection.tsx";
import { Portrait, TagLinks } from "./common.tsx";
import { LikeButton } from "./LikeButton.tsx";

/** 一覧に並ぶカード1枚。いいねとコメントは、詳細画面に移らずここでできる */
export function CharacterCard({ character: c }: { character: CharacterDetail }) {
  const href = characterHref(c.id);
  const [commentCount, setCommentCount] = useState(c.commentCount);
  const [open, setOpen] = useState(false);
  return (
    <article className="card">
      <a className="card-link" href={href} aria-label={c.name}>
        <Portrait character={c} className="card-image" />
      </a>
      <div className="card-body">
        <p className="area">{c.area}</p>
        <h2>
          <a href={href}>{c.name}</a>
        </h2>
        <TagLinks tags={c.tags} />
        <div className="card-actions">
          <LikeButton character={c} compact />
          <button
            className="comment-toggle"
            type="button"
            aria-label={`コメント ${commentCount}`}
            aria-expanded={open}
            onClick={() => setOpen(!open)}
          >
            💬 {commentCount}
          </button>
        </div>
        {/* 開いたときに初めて読み込む。最初から全カード分を読むと、API を呼ぶ回数が増えすぎるため */}
        {open && (
          <div className="card-comments">
            <CommentSection characterId={c.id} onCountChange={(diff) => setCommentCount((n) => n + diff)} />
          </div>
        )}
      </div>
    </article>
  );
}
