import { normalizeTag, type Character } from "@chara/shared";
import { api } from "../api.ts";
import { h, tagLink } from "../dom.ts";
import { errorBox, portrait } from "./common.ts";

function card(c: Character): HTMLElement {
  return h(
    "article",
    { class: "card" },
    h("a", { class: "card-link", href: `#/c/${c.id}`, "aria-label": c.name }, portrait(c, "card-image")),
    h(
      "div",
      { class: "card-body" },
      h("p", { class: "area" }, c.area),
      h("h2", {}, h("a", { href: `#/c/${c.id}` }, c.name)),
      h("div", { class: "tags" }, ...c.tags.map(tagLink)),
      h(
        "p",
        { class: "stats" },
        h("span", { title: "いいね" }, `♥ ${c.likeCount}`),
        h("span", { title: "コメント" }, `💬 ${c.commentCount}`),
      ),
    ),
  );
}

export async function renderList(root: HTMLElement, tag?: string): Promise<void> {
  const current = tag ? normalizeTag(tag) : undefined;

  // ---- タグ検索フォーム ----
  const input = h("input", {
    type: "search",
    name: "tag",
    placeholder: "タグで探す（例: シーサー）",
    value: current ?? "",
    "aria-label": "タグで検索",
  });
  const search = h(
    "form",
    {
      class: "search",
      onsubmit: (e: SubmitEvent) => {
        e.preventDefault();
        const t = normalizeTag(input.value);
        location.hash = t ? `#/tags/${encodeURIComponent(t)}` : "#/";
      },
    },
    input,
    h("button", { class: "button", type: "submit" }, "検索"),
  );

  const heading = current
    ? h("div", { class: "list-heading" }, h("h1", {}, `#${current} のキャラ`), h("a", { href: "#/" }, "すべて表示"))
    : h(
        "div",
        { class: "hero" },
        h("h1", {}, "沖縄生まれの架空キャラ、", h("br"), "集まれ。"),
        h("p", {}, "シーサーも、ゴーヤーも、海の精霊も。あなたの考えたキャラを投稿して、タグでつながろう。"),
      );

  const grid = h("div", { class: "grid" });
  const more = h("div", { class: "more" });
  const tagCloud = h("div", { class: "tags tag-cloud" });
  root.replaceChildren(heading, search, tagCloud, grid, more);

  const seenTags = new Map<string, number>();

  async function load(cursor?: string): Promise<void> {
    more.replaceChildren(h("p", { class: "loading" }, "読み込み中…"));
    try {
      const page = await api.listCharacters(current, cursor);
      if (!cursor && page.items.length === 0) {
        grid.replaceChildren(
          h("p", { class: "empty" }, current ? "このタグのキャラはまだいません。" : "まだ投稿がありません。", " ",
            h("a", { href: "#/new" }, "最初のキャラを投稿する")),
        );
      }
      grid.append(...page.items.map(card));

      // 表示中のキャラから、よく使われているタグを集計して並べる
      for (const c of page.items) for (const t of c.tags) seenTags.set(t, (seenTags.get(t) ?? 0) + 1);
      const top = [...seenTags.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([t]) => t);
      tagCloud.replaceChildren(...top.filter((t) => t !== current).map(tagLink));

      more.replaceChildren(
        page.nextCursor
          ? h("button", { class: "button", onclick: () => void load(page.nextCursor) }, "もっと見る")
          : "",
      );
    } catch (err) {
      more.replaceChildren(errorBox(err));
    }
  }

  await load();
}
