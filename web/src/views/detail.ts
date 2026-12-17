import { LIMITS, type CharacterDetail, type Comment } from "@chara/shared";
import { api } from "../api.ts";
import { formatDate, h, tagLink } from "../dom.ts";
import { errorBox, portrait } from "./common.ts";

function commentItem(c: Comment): HTMLElement {
  return h(
    "li",
    { class: "comment" },
    h("p", { class: "comment-meta" }, h("strong", {}, c.author), " ・ ", formatDate(c.createdAt)),
    h("p", { class: "comment-body" }, c.body),
  );
}

export async function renderDetail(root: HTMLElement, id: string): Promise<void> {
  let character: CharacterDetail;
  try {
    character = await api.getCharacter(id);
  } catch (err) {
    root.replaceChildren(errorBox(err), h("a", { href: "#/" }, "← 一覧へ"));
    return;
  }
  document.title = `${character.name} | ちゅらキャラ図鑑`;

  // ---- いいねボタン ----
  const likeButton = h("button", { class: "like", type: "button" });
  function paintLike(): void {
    likeButton.classList.toggle("liked", character.likedByMe);
    likeButton.setAttribute("aria-pressed", String(character.likedByMe));
    likeButton.textContent = `${character.likedByMe ? "♥" : "♡"} いいね ${character.likeCount}`;
  }
  likeButton.addEventListener("click", async () => {
    likeButton.disabled = true;
    try {
      const result = character.likedByMe ? await api.unlike(id) : await api.like(id);
      character = { ...character, likedByMe: result.liked, likeCount: result.likeCount };
      paintLike();
    } catch (err) {
      likeButton.after(errorBox(err));
    } finally {
      likeButton.disabled = false;
    }
  });
  paintLike();

  // ---- コメント ----
  const list = h("ol", { class: "comments" });
  const commentCount = h("span", {}, String(character.commentCount));
  const author = h("input", { name: "author", maxLength: LIMITS.author, placeholder: "ニックネーム（空欄なら名無し）" });
  const body = h("textarea", { name: "body", maxLength: LIMITS.comment, rows: 3, required: true, placeholder: "このキャラへのひとこと" });
  const status = h("div", {});
  const submit = h("button", { class: "button primary", type: "submit" }, "コメントする");

  const form = h(
    "form",
    {
      class: "comment-form",
      onsubmit: async (e: SubmitEvent) => {
        e.preventDefault();
        submit.disabled = true;
        status.replaceChildren();
        try {
          const added = await api.addComment(id, { author: author.value, body: body.value });
          list.append(commentItem(added));
          commentCount.textContent = String(Number(commentCount.textContent) + 1);
          body.value = "";
        } catch (err) {
          status.replaceChildren(errorBox(err));
        } finally {
          submit.disabled = false;
        }
      },
    },
    author,
    body,
    status,
    submit,
  );

  root.replaceChildren(
    h("a", { class: "back", href: "#/" }, "← 一覧へ"),
    h(
      "article",
      { class: "detail" },
      portrait(character, "detail-image"),
      h(
        "div",
        { class: "detail-body" },
        h("p", { class: "area" }, character.area),
        h("h1", {}, character.name),
        character.kana ? h("p", { class: "kana" }, character.kana) : null,
        h("div", { class: "tags" }, ...character.tags.map(tagLink)),
        h("p", { class: "description" }, character.description),
        h("p", { class: "posted" }, `投稿日 ${formatDate(character.createdAt)}`),
        likeButton,
      ),
    ),
    h("section", { class: "comment-section" }, h("h2", {}, "コメント ", commentCount), list, form),
  );

  try {
    const page = await api.listComments(id);
    list.append(...page.items.map(commentItem));
  } catch (err) {
    list.before(errorBox(err));
  }
}
