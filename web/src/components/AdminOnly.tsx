import type { ReactNode } from "react";
import { useIsAdmin } from "../session.ts";

/** 管理者にだけ中身を見せる。それ以外の人にはログインへの案内を出す */
export function AdminOnly({ children }: { children: ReactNode }) {
  if (useIsAdmin()) return children;
  return (
    <p>
      この画面は管理者だけが使えます。<a href="#/login">管理者ログイン</a>
    </p>
  );
}
