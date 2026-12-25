import type { Character } from "@chara/shared";
import { characterHref } from "../route.ts";
import { Portrait, TagLinks } from "./common.tsx";

/** 一覧に並ぶカード1枚 */
export function CharacterCard({ character: c }: { character: Character }) {
  const href = characterHref(c.id);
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
        <p className="stats">
          <span title="いいね">♥ {c.likeCount}</span>
          <span title="コメント">💬 {c.commentCount}</span>
        </p>
      </div>
    </article>
  );
}
