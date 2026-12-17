import type { Character } from "@chara/shared";
import { ApiFailure } from "../api.ts";
import { h } from "../dom.ts";

/** 画像がないときは名前の1文字目を大きく表示する */
export function portrait(c: Pick<Character, "name" | "imageUrl">, className: string): HTMLElement {
  if (c.imageUrl) {
    return h("img", { class: className, src: c.imageUrl, alt: c.name, loading: "lazy" });
  }
  return h("div", { class: `${className} placeholder`, "aria-hidden": "true" }, [...c.name][0] ?? "？");
}

export function errorBox(err: unknown): HTMLElement {
  if (err instanceof ApiFailure) {
    return h(
      "div",
      { class: "error", role: "alert" },
      h("p", {}, err.message),
      err.details.length > 0 ? h("ul", {}, ...err.details.map((d) => h("li", {}, d))) : null,
    );
  }
  console.error(err);
  return h("div", { class: "error", role: "alert" }, "通信に失敗しました。時間をおいて試してください。");
}
