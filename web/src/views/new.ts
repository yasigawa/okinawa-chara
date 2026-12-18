import {
  AREAS,
  IMAGE_CONTENT_TYPES,
  LIMITS,
  MAX_IMAGE_BYTES,
  MAX_IMAGE_MB,
  isImageContentType,
  parseTags,
  validateNewCharacter,
} from "@chara/shared";
import { api } from "../api.ts";
import { h } from "../dom.ts";
import { errorBox } from "./common.ts";

export function renderNew(root: HTMLElement): void {
  document.title = "キャラを投稿 | ちゅらキャラ図鑑";

  const name = h("input", { name: "name", required: true, maxLength: LIMITS.name, placeholder: "例: ちゅらまる" });
  const kana = h("input", { name: "kana", maxLength: LIMITS.kana, placeholder: "例: ちゅらまる / ウチナーグチ名" });
  const area = h("select", { name: "area", required: true }, ...AREAS.map((a) => h("option", { value: a }, a)));
  const description = h("textarea", {
    name: "description",
    required: true,
    rows: 6,
    maxLength: LIMITS.description,
    placeholder: "性格、好きなもの、住んでいる場所、特技など",
  });
  const tags = h("input", { name: "tags", placeholder: "シーサー, 海, 守り神（カンマや空白で区切る）" });
  const tagPreview = h("div", { class: "tags" });
  tags.addEventListener("input", () => {
    tagPreview.replaceChildren(...parseTags(tags.value).map((t) => h("span", { class: "tag" }, `#${t}`)));
  });

  const image = h("input", { name: "image", type: "file", accept: IMAGE_CONTENT_TYPES.join(",") });
  const preview = h("div", { class: "image-preview" });
  image.addEventListener("change", () => {
    const file = image.files?.[0];
    preview.replaceChildren(file ? h("img", { src: URL.createObjectURL(file), alt: "プレビュー" }) : "");
  });

  const status = h("div", {});
  const submit = h("button", { class: "button primary", type: "submit" }, "投稿する");

  async function onSubmit(e: SubmitEvent): Promise<void> {
    e.preventDefault();
    status.replaceChildren();

    const input = {
      name: name.value,
      kana: kana.value,
      area: area.value,
      description: description.value,
      tags: parseTags(tags.value),
    };
    // サーバーと「同じ」検証関数をブラウザでも使う（shared パッケージのおかげ）
    const checked = validateNewCharacter(input);
    const file = image.files?.[0];
    const fileErrors: string[] = [];
    if (file && !isImageContentType(file.type)) fileErrors.push("画像は PNG / JPEG / WebP にしてください");
    if (file && file.size > MAX_IMAGE_BYTES) fileErrors.push(`画像は ${MAX_IMAGE_MB}MB 以下にしてください`);

    if (!checked.ok || fileErrors.length > 0) {
      const errors = [...(checked.ok ? [] : checked.errors), ...fileErrors];
      status.replaceChildren(h("div", { class: "error", role: "alert" }, h("ul", {}, ...errors.map((m) => h("li", {}, m)))));
      return;
    }

    submit.disabled = true;
    submit.textContent = "投稿中…";
    try {
      const imageKey = file ? await api.uploadImage(file) : undefined;
      const created = await api.createCharacter(imageKey ? { ...checked.value, imageKey } : checked.value);
      location.hash = `#/c/${created.id}`;
    } catch (err) {
      status.replaceChildren(errorBox(err));
      submit.disabled = false;
      submit.textContent = "投稿する";
    }
  }

  const field = (label: string, control: HTMLElement, hint?: string) =>
    h("label", { class: "field" }, h("span", { class: "label" }, label), control, hint ? h("small", {}, hint) : null);

  root.replaceChildren(
    h("a", { class: "back", href: "#/" }, "← 一覧へ"),
    h("h1", {}, "キャラを投稿する"),
    h(
      "form",
      { class: "new-form", onsubmit: (e: SubmitEvent) => void onSubmit(e) },
      field("名前 *", name),
      field("ふりがな・別名", kana),
      field("地域 *", area),
      field("紹介文 *", description, `${LIMITS.description}文字まで`),
      field("タグ", tags, `${LIMITS.tags}個まで。タグで検索できるようになります`),
      tagPreview,
      field("画像", image, `PNG / JPEG / WebP、${MAX_IMAGE_MB}MB まで`),
      preview,
      status,
      submit,
    ),
  );
}
