import { useEffect } from "react";

const SITE_NAME = "ちゅらキャラ図鑑";
const DEFAULT_TITLE = `${SITE_NAME} — 沖縄の架空キャラクター投稿サイト`;

/** ブラウザのタブに出るタイトルを変えるフック。省略するとサイト共通のタイトルになります。 */
export function usePageTitle(title?: string): void {
  useEffect(() => {
    document.title = title ? `${title} | ${SITE_NAME}` : DEFAULT_TITLE;
  }, [title]);
}
