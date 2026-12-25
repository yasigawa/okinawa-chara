import { useEffect, useMemo, useState } from "react";

/**
 * とても小さな「ルーター」。URL の # 以降を見て、表示する画面を決めます。
 *   #/            一覧
 *   #/tags/シーサー  タグで絞り込んだ一覧
 *   #/c/<id>      キャラ詳細
 *   #/c/<id>/edit 編集フォーム（管理者）
 *   #/new         投稿フォーム（管理者）
 *   #/login       管理者ログイン
 * # を使う方式（ハッシュルーティング）だと、S3 + CloudFront の静的配信でも追加設定なしで動きます。
 */

// 判別可能なユニオン型で「画面の種類」を表す
export type View =
  | { name: "list"; tag?: string }
  | { name: "detail"; id: string }
  | { name: "edit"; id: string }
  | { name: "new" }
  | { name: "login" }
  | { name: "notFound" };

export function parseHash(hash: string): View {
  const path = hash.replace(/^#/, "") || "/";
  let parts: string[];
  try {
    parts = path.split("/").filter(Boolean).map(decodeURIComponent);
  } catch {
    return { name: "notFound" }; // "%E3" のような壊れた URL
  }
  if (parts.length === 0) return { name: "list" };
  if (parts[0] === "tags" && parts[1]) return { name: "list", tag: parts[1] };
  if (parts[0] === "c" && parts[1] && parts[2] === "edit") return { name: "edit", id: parts[1] };
  if (parts[0] === "c" && parts[1]) return { name: "detail", id: parts[1] };
  if (parts[0] === "new") return { name: "new" };
  if (parts[0] === "login") return { name: "login" };
  return { name: "notFound" };
}

export const tagHref = (tag: string): string => `#/tags/${encodeURIComponent(tag)}`;
export const characterHref = (id: string): string => `#/c/${id}`;
export const editHref = (id: string): string => `#/c/${id}/edit`;

/** 今の画面を返すフック。URL の # 以降が変わると、使っているコンポーネントが描き直されます。 */
export function useView(): View {
  const [hash, setHash] = useState(location.hash);

  useEffect(() => {
    const onChange = () => {
      setHash(location.hash);
      window.scrollTo(0, 0);
    };
    window.addEventListener("hashchange", onChange);
    return () => window.removeEventListener("hashchange", onChange); // 後片付け
  }, []);

  return useMemo(() => parseHash(hash), [hash]);
}
