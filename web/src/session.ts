import { useSyncExternalStore } from "react";

/**
 * 管理者のログイン状態。トークンを localStorage に置き、再読み込みしてもログインしたままにします。
 * 画面のボタンを隠すのは見やすさのためだけです。本当の制限は API 側で行います
 * （ブラウザの中の値は、利用者が自由に書き換えられるため）。
 */
interface Session {
  token: string;
  /** 期限（ミリ秒） */
  expiresAt: number;
}

const KEY = "chara-admin-session";
let session = load();
const listeners = new Set<() => void>();

function load(): Session | undefined {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "null") as Session | null;
    return saved && saved.expiresAt > Date.now() ? saved : undefined;
  } catch {
    return undefined;
  }
}

function change(next: Session | undefined): void {
  session = next;
  try {
    if (next) localStorage.setItem(KEY, JSON.stringify(next));
    else localStorage.removeItem(KEY);
  } catch {
    // localStorage が使えない環境では、再読み込みするまでのログインになる
  }
  for (const notify of listeners) notify();
}

export const startSession = (token: string, expiresIn: number): void =>
  change({ token, expiresAt: Date.now() + expiresIn * 1000 });
export const endSession = (): void => change(undefined);
export const getToken = (): string | undefined => session?.token;

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** 管理者としてログイン中か。ログイン・ログアウトすると、使っているコンポーネントが描き直されます。 */
export function useIsAdmin(): boolean {
  return useSyncExternalStore(subscribe, () => session !== undefined);
}
