import type { CharacterDetail } from "@chara/shared";
import { useEffect, useState } from "react";
import { api } from "../api.ts";
import { AdminActions } from "../components/AdminActions.tsx";
import { CommentSection } from "../components/CommentSection.tsx";
import { ErrorBox, formatDate, Loading, Portrait, TagLinks } from "../components/common.tsx";
import { LikeButton } from "../components/LikeButton.tsx";
import { usePageTitle } from "../page-title.ts";
import { useIsAdmin } from "../session.ts";

export function DetailPage({ id }: { id: string }) {
  const [character, setCharacter] = useState<CharacterDetail>();
  const [error, setError] = useState<unknown>();
  const [commentCount, setCommentCount] = useState(0);
  const isAdmin = useIsAdmin();
  usePageTitle(character?.name);

  useEffect(() => {
    let active = true;
    api.getCharacter(id).then(
      (c) => {
        if (!active) return;
        setCharacter(c);
        setCommentCount(c.commentCount);
      },
      (err: unknown) => {
        if (active) setError(err);
      },
    );
    return () => {
      active = false;
    };
  }, [id]);

  if (error !== undefined) {
    return (
      <>
        <ErrorBox error={error} />
        <a href="#/">← 一覧へ</a>
      </>
    );
  }
  if (!character) return <Loading />;

  return (
    <>
      <a className="back" href="#/">
        ← 一覧へ
      </a>
      <article className="detail">
        <Portrait character={character} className="detail-image" />
        <div className="detail-body">
          <p className="area">{character.area}</p>
          <h1>{character.name}</h1>
          {character.kana && <p className="kana">{character.kana}</p>}
          <TagLinks tags={character.tags} />
          <p className="description">{character.description}</p>
          <p className="posted">投稿日 {formatDate(character.createdAt)}</p>
          <LikeButton character={character} />
          {isAdmin && <AdminActions character={character} />}
        </div>
      </article>
      <section className="comment-section">
        <h2>
          コメント <span>{commentCount}</span>
        </h2>
        <CommentSection characterId={id} onCountChange={(diff) => setCommentCount((n) => n + diff)} />
      </section>
    </>
  );
}
