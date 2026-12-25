import type { CharacterDetail, LikeResult } from "@chara/shared";
import { useState } from "react";
import { api } from "../api.ts";
import { ErrorBox } from "./common.tsx";

/**
 * いいねボタン。もう一度押すと取り消し。状態（state）が変わると、表示は React が自動で更新します。
 * compact は一覧のカード用の小さい表示です。
 */
export function LikeButton({ character, compact = false }: { character: CharacterDetail; compact?: boolean }) {
  const [like, setLike] = useState<LikeResult>({ liked: character.likedByMe, likeCount: character.likeCount });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();

  async function toggle(): Promise<void> {
    setBusy(true);
    setError(undefined);
    try {
      setLike(like.liked ? await api.unlike(character.id) : await api.like(character.id));
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button
        className={`like${like.liked ? " liked" : ""}${compact ? " compact" : ""}`}
        type="button"
        aria-label={`いいね ${like.likeCount}`}
        aria-pressed={like.liked}
        disabled={busy}
        onClick={() => void toggle()}
      >
        {like.liked ? "♥" : "♡"} {!compact && "いいね "}
        {like.likeCount}
      </button>
      {error !== undefined && <ErrorBox error={error} />}
    </>
  );
}
