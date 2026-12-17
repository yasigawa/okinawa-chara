import "./style.css";
import { h } from "./dom.ts";
import { renderDetail } from "./views/detail.ts";
import { renderList } from "./views/list.ts";
import { renderNew } from "./views/new.ts";

/**
 * とても小さな「ルーター」。URL の # 以降を見て、表示する画面を切り替えます。
 *   #/            一覧
 *   #/tags/シーサー  タグで絞り込んだ一覧
 *   #/c/<id>      キャラ詳細
 *   #/new         投稿フォーム
 * # を使う方式（ハッシュルーティング）だと、S3 + CloudFront の静的配信でも追加設定なしで動きます。
 */
const app = document.querySelector<HTMLElement>("#app");
if (!app) throw new Error("#app が見つかりません");

// 判別可能なユニオン型で「画面の種類」を表す
type View =
  | { name: "list"; tag?: string }
  | { name: "detail"; id: string }
  | { name: "new" }
  | { name: "notFound" };

function parseHash(hash: string): View {
  const path = hash.replace(/^#/, "") || "/";
  const parts = path.split("/").filter(Boolean).map(decodeURIComponent);
  if (parts.length === 0) return { name: "list" };
  if (parts[0] === "tags" && parts[1]) return { name: "list", tag: parts[1] };
  if (parts[0] === "c" && parts[1]) return { name: "detail", id: parts[1] };
  if (parts[0] === "new") return { name: "new" };
  return { name: "notFound" };
}

async function route(): Promise<void> {
  const view = parseHash(location.hash);
  app!.replaceChildren(h("p", { class: "loading" }, "読み込み中…"));
  window.scrollTo(0, 0);

  // switch で全部の種類を書かないと、最後の `never` の行で型エラーになる（書き忘れ防止）
  switch (view.name) {
    case "list":
      return renderList(app!, view.tag);
    case "detail":
      return renderDetail(app!, view.id);
    case "new":
      return renderNew(app!);
    case "notFound":
      app!.replaceChildren(h("p", {}, "ページが見つかりません。"), h("a", { href: "#/" }, "トップへ"));
      return;
    default: {
      const unreachable: never = view;
      return unreachable;
    }
  }
}

window.addEventListener("hashchange", () => void route());
void route();
