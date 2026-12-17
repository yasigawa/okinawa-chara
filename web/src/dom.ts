/**
 * 小さな DOM 作成ヘルパー。
 *   h("a", { href: "#/", class: "tag" }, "シーサー")
 * 文字列は必ず「テキスト」として入るので、投稿内容に <script> が入っていても実行されません（XSS 対策）。
 * innerHTML に投稿内容を入れるのは危険なので、このプロジェクトでは使いません。
 */
type Child = Node | string | number | null | undefined | false;
type Props = Record<string, unknown> & { class?: string };

// K extends keyof HTMLElementTagNameMap: タグ名に応じて戻り値の型が変わる（"a" なら HTMLAnchorElement）
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Props = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (key === "class") el.className = String(value);
    else if (key.startsWith("on") && typeof value === "function") {
      el.addEventListener(key.slice(2).toLowerCase(), value as EventListener);
    } else if (key in el) {
      (el as unknown as Record<string, unknown>)[key] = value;
    } else {
      el.setAttribute(key, value === true ? "" : String(value));
    }
  }
  for (const child of children) {
    if (child === null || child === undefined || child === false) continue;
    el.append(child instanceof Node ? child : String(child));
  }
  return el;
}

export function formatDate(iso: string): string {
  return new Date(iso).toLocaleString("ja-JP", { dateStyle: "medium", timeStyle: "short" });
}

export function tagLink(tag: string): HTMLAnchorElement {
  return h("a", { class: "tag", href: `#/tags/${encodeURIComponent(tag)}` }, `#${tag}`);
}
