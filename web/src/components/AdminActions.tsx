import type { Character } from "@chara/shared";
import { useState } from "react";
import { api } from "../api.ts";
import { editHref } from "../route.ts";
import { ErrorBox } from "./common.tsx";

/** 詳細画面で管理者にだけ出る「編集」「削除」 */
export function AdminActions({ character }: { character: Character }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();

  async function remove(): Promise<void> {
    if (!confirm(`「${character.name}」を削除しますか？\n画像・いいね・コメントも消え、元に戻せません。`)) return;
    setBusy(true);
    setError(undefined);
    try {
      await api.deleteCharacter(character.id);
      location.hash = "#/";
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  }

  return (
    <div className="admin-actions">
      <a className="button small" href={editHref(character.id)}>
        編集
      </a>
      <button className="button small danger" type="button" disabled={busy} onClick={() => void remove()}>
        削除
      </button>
      {error !== undefined && <ErrorBox error={error} />}
    </div>
  );
}
