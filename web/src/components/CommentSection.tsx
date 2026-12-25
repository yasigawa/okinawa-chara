import { LIMITS, type Comment } from "@chara/shared";
import { useEffect, useState, type SubmitEvent } from "react";
import { api } from "../api.ts";
import { useIsAdmin } from "../session.ts";
import { ErrorBox, formatDate } from "./common.tsx";

/** コメントの一覧と投稿フォーム */
export function CommentSection({ characterId, initialCount }: { characterId: string; initialCount: number }) {
  const [comments, setComments] = useState<Comment[]>([]);
  const [count, setCount] = useState(initialCount);
  const [loadError, setLoadError] = useState<unknown>();
  const [deleteError, setDeleteError] = useState<unknown>();
  const isAdmin = useIsAdmin();

  useEffect(() => {
    let active = true; // 読み込み中に別の画面へ移ったら、結果を捨てるための目印
    api.listComments(characterId).then(
      (page) => {
        if (!active) return;
        // 読み込み中に自分が投稿した分は、重複しないように後ろへ残す
        const loaded = new Set(page.items.map((c) => c.id));
        setComments((current) => [...page.items, ...current.filter((c) => !loaded.has(c.id))]);
      },
      (err: unknown) => {
        if (active) setLoadError(err);
      },
    );
    return () => {
      active = false;
    };
  }, [characterId]);

  function onAdded(comment: Comment): void {
    setComments((current) => [...current, comment]);
    setCount((n) => n + 1);
  }

  async function remove(comment: Comment): Promise<void> {
    if (!confirm(`${comment.author} さんのコメントを削除しますか？元に戻せません。`)) return;
    setDeleteError(undefined);
    try {
      await api.deleteComment(characterId, comment.id);
      setComments((current) => current.filter((c) => c.id !== comment.id));
      setCount((n) => n - 1);
    } catch (err) {
      setDeleteError(err);
    }
  }

  return (
    <section className="comment-section">
      <h2>
        コメント <span>{count}</span>
      </h2>
      {loadError !== undefined && <ErrorBox error={loadError} />}
      <ol className="comments">
        {comments.map((c) => (
          <li key={c.id} className="comment">
            <p className="comment-meta">
              <strong>{c.author}</strong> ・ {formatDate(c.createdAt)}
              {isAdmin && (
                <button className="link" type="button" onClick={() => void remove(c)}>
                  削除
                </button>
              )}
            </p>
            <p className="comment-body">{c.body}</p>
          </li>
        ))}
      </ol>
      {deleteError !== undefined && <ErrorBox error={deleteError} />}
      <CommentForm characterId={characterId} onAdded={onAdded} />
    </section>
  );
}

function CommentForm({ characterId, onAdded }: { characterId: string; onAdded: (comment: Comment) => void }) {
  const [author, setAuthor] = useState("");
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();

  async function onSubmit(e: SubmitEvent): Promise<void> {
    e.preventDefault(); // ブラウザ標準の「ページを読み込み直す送信」を止める
    setBusy(true);
    setError(undefined);
    try {
      onAdded(await api.addComment(characterId, { author, body }));
      setBody(""); // 名前は残して、続けて書けるようにする
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="comment-form" onSubmit={(e) => void onSubmit(e)}>
      <input
        name="author"
        maxLength={LIMITS.author}
        placeholder="ニックネーム（空欄なら名無し）"
        value={author}
        onChange={(e) => setAuthor(e.target.value)}
      />
      <textarea
        name="body"
        maxLength={LIMITS.comment}
        rows={3}
        required
        placeholder="このキャラへのひとこと"
        value={body}
        onChange={(e) => setBody(e.target.value)}
      />
      <div>{error !== undefined && <ErrorBox error={error} />}</div>
      <button className="button primary" type="submit" disabled={busy}>
        コメントする
      </button>
    </form>
  );
}
