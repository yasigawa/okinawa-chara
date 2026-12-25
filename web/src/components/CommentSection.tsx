import { LIMITS, type Comment } from "@chara/shared";
import { useEffect, useState, type SubmitEvent } from "react";
import { api } from "../api.ts";
import { useIsAdmin } from "../session.ts";
import { ErrorBox, formatDate, Loading } from "./common.tsx";

interface Props {
  characterId: string;
  /** 投稿で +1、削除で -1。件数は、表示している親のほうが持つ */
  onCountChange: (diff: 1 | -1) => void;
}

/** 2つの一覧を、重複を除いて古い順に並べる（読み込み中に自分が投稿した分と重なることがある） */
function merge(a: Comment[], b: Comment[]): Comment[] {
  const byId = new Map([...a, ...b].map((c) => [c.id, c]));
  return [...byId.values()].sort((x, y) => x.createdAt.localeCompare(y.createdAt));
}

/** コメントの一覧と投稿フォーム。詳細画面と、一覧のカードの中で使う */
export function CommentSection({ characterId, onCountChange }: Props) {
  const [comments, setComments] = useState<Comment[]>([]);
  const [nextCursor, setNextCursor] = useState<string>();
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<unknown>();
  const [deleteError, setDeleteError] = useState<unknown>();
  const isAdmin = useIsAdmin();

  useEffect(() => {
    let active = true; // 読み込み中に別の画面へ移ったら、結果を捨てるための目印
    api
      .listComments(characterId)
      .then(
        (page) => {
          if (!active) return;
          setComments((current) => merge(current, page.items));
          setNextCursor(page.nextCursor);
        },
        (err: unknown) => {
          if (active) setLoadError(err);
        },
      )
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [characterId]);

  async function loadMore(): Promise<void> {
    setLoading(true);
    setLoadError(undefined);
    try {
      const page = await api.listComments(characterId, nextCursor);
      setComments((current) => merge(current, page.items));
      setNextCursor(page.nextCursor);
    } catch (err) {
      setLoadError(err);
    } finally {
      setLoading(false);
    }
  }

  function onAdded(comment: Comment): void {
    setComments((current) => merge(current, [comment]));
    onCountChange(1);
  }

  async function remove(comment: Comment): Promise<void> {
    if (!confirm(`${comment.author} さんのコメントを削除しますか？元に戻せません。`)) return;
    setDeleteError(undefined);
    try {
      await api.deleteComment(characterId, comment.id);
      setComments((current) => current.filter((c) => c.id !== comment.id));
      onCountChange(-1);
    } catch (err) {
      setDeleteError(err);
    }
  }

  return (
    <>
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
      {loadError !== undefined && <ErrorBox error={loadError} />}
      {loading && <Loading />}
      {!loading && nextCursor && (
        <button className="button small more-comments" type="button" onClick={() => void loadMore()}>
          続きのコメントを見る
        </button>
      )}
      {deleteError !== undefined && <ErrorBox error={deleteError} />}
      <CommentForm characterId={characterId} onAdded={onAdded} />
    </>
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
