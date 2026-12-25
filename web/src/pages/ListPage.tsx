import { normalizeTag, type Character, type CharacterDetail } from "@chara/shared";
import { useEffect, useState, type SubmitEvent } from "react";
import { api } from "../api.ts";
import { CharacterCard } from "../components/CharacterCard.tsx";
import { ErrorBox, Loading, TagLinks } from "../components/common.tsx";
import { usePageTitle } from "../page-title.ts";
import { tagHref } from "../route.ts";
import { useIsAdmin } from "../session.ts";

const TAG_CLOUD_SIZE = 12;

export function ListPage({ tag }: { tag: string | undefined }) {
  const current = (tag && normalizeTag(tag)) || undefined;
  const isAdmin = useIsAdmin();
  usePageTitle();

  const [characters, setCharacters] = useState<CharacterDetail[]>([]);
  const [nextCursor, setNextCursor] = useState<string>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>();

  // 最初の1ページ。画面が表示されたときに1回だけ読み込む
  useEffect(() => {
    let active = true;
    api
      .listCharacters(current)
      .then(
        (page) => {
          if (!active) return;
          setCharacters(page.items);
          setNextCursor(page.nextCursor);
        },
        (err: unknown) => {
          if (active) setError(err);
        },
      )
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [current]);

  async function loadMore(): Promise<void> {
    setLoading(true);
    setError(undefined);
    try {
      const page = await api.listCharacters(current, nextCursor);
      setCharacters((shown) => [...shown, ...page.items]);
      setNextCursor(page.nextCursor);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }

  const isEmpty = !loading && error === undefined && characters.length === 0;

  return (
    <>
      {current ? <TagHeading tag={current} /> : <Hero />}
      <TagSearch initial={current ?? ""} />
      <TagLinks className="tags tag-cloud" tags={popularTags(characters).filter((t) => t !== current)} />
      <div className="grid">
        {characters.map((c) => (
          <CharacterCard key={c.id} character={c} />
        ))}
        {isEmpty && (
          <p className="empty">
            {current ? "このタグのキャラはまだいません。" : "まだ投稿がありません。"}{" "}
            {isAdmin && <a href="#/new">最初のキャラを投稿する</a>}
          </p>
        )}
      </div>
      <div className="more">
        {error !== undefined && <ErrorBox error={error} />}
        {loading && <Loading />}
        {!loading && nextCursor && (
          <button className="button" onClick={() => void loadMore()}>
            もっと見る
          </button>
        )}
      </div>
    </>
  );
}

function Hero() {
  return (
    <div className="hero">
      <h1>
        沖縄生まれの架空キャラ、
        <br />
        集まれ。
      </h1>
      <p>シーサーも、ゴーヤーも、海の精霊も。お気に入りのキャラを見つけて、いいねやコメントで応援しよう。</p>
    </div>
  );
}

function TagHeading({ tag }: { tag: string }) {
  return (
    <div className="list-heading">
      <h1>#{tag} のキャラ</h1>
      <a href="#/">すべて表示</a>
    </div>
  );
}

function TagSearch({ initial }: { initial: string }) {
  const [text, setText] = useState(initial);

  function onSubmit(e: SubmitEvent): void {
    e.preventDefault();
    const tag = normalizeTag(text);
    location.hash = tag ? tagHref(tag) : "#/";
  }

  return (
    <form className="search" onSubmit={onSubmit}>
      <input
        type="search"
        name="tag"
        placeholder="タグで探す（例: シーサー）"
        aria-label="タグで検索"
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      <button className="button" type="submit">
        検索
      </button>
    </form>
  );
}

/** 表示中のキャラから、よく使われているタグを多い順に集計する */
function popularTags(characters: Character[]): string[] {
  const counts = new Map<string, number>();
  for (const c of characters) for (const t of c.tags) counts.set(t, (counts.get(t) ?? 0) + 1);
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, TAG_CLOUD_SIZE)
    .map(([t]) => t);
}
