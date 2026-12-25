import { useState, type SubmitEvent } from "react";
import { api } from "../api.ts";
import { ErrorBox, Field } from "../components/common.tsx";
import { usePageTitle } from "../page-title.ts";
import { startSession } from "../session.ts";

export function LoginPage() {
  usePageTitle("管理者ログイン");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [needsNewPassword, setNeedsNewPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();

  async function onSubmit(e: SubmitEvent): Promise<void> {
    e.preventDefault();
    setBusy(true);
    setError(undefined);
    try {
      const result = await api.login(needsNewPassword ? { email, password, newPassword } : { email, password });
      if (result.status === "ok") {
        startSession(result.token, result.expiresIn);
        location.hash = "#/";
        return;
      }
      setNeedsNewPassword(true);
    } catch (err) {
      setError(err);
    }
    setBusy(false);
  }

  return (
    <>
      <a className="back" href="#/">
        ← 一覧へ
      </a>
      <h1>管理者ログイン</h1>
      <form className="new-form" onSubmit={(e) => void onSubmit(e)}>
        <Field label="メールアドレス">
          <input
            name="email"
            type="email"
            required
            autoComplete="username"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </Field>
        <Field label="パスワード">
          <input
            name="password"
            type="password"
            required
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </Field>
        {needsNewPassword && (
          <Field label="新しいパスワード" hint="初めてのログインです。12文字以上で、英小文字と数字を入れてください">
            <input
              name="new-password"
              type="password"
              required
              minLength={12}
              autoComplete="new-password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
            />
          </Field>
        )}
        <div>{error !== undefined && <ErrorBox error={error} />}</div>
        <button className="button primary" type="submit" disabled={busy}>
          ログイン
        </button>
      </form>
    </>
  );
}
