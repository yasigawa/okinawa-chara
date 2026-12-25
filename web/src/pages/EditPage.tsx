import type { CharacterDetail } from "@chara/shared";
import { useEffect, useState } from "react";
import { api } from "../api.ts";
import { AdminOnly } from "../components/AdminOnly.tsx";
import { CharacterForm } from "../components/CharacterForm.tsx";
import { ErrorBox, Loading } from "../components/common.tsx";
import { usePageTitle } from "../page-title.ts";
import { characterHref } from "../route.ts";

export function EditPage({ id }: { id: string }) {
  usePageTitle("キャラを編集");
  const [character, setCharacter] = useState<CharacterDetail>();
  const [error, setError] = useState<unknown>();

  useEffect(() => {
    let active = true;
    api.getCharacter(id).then(
      (c) => {
        if (active) setCharacter(c);
      },
      (err: unknown) => {
        if (active) setError(err);
      },
    );
    return () => {
      active = false;
    };
  }, [id]);

  return (
    <>
      <a className="back" href={characterHref(id)}>
        ← 編集をやめる
      </a>
      <h1>キャラを編集する</h1>
      <AdminOnly>
        {error !== undefined && <ErrorBox error={error} />}
        {!character && error === undefined && <Loading />}
        {character && (
          <CharacterForm
            initial={character}
            submitLabel="保存する"
            busyLabel="保存中…"
            send={(input) => api.updateCharacter(id, input)}
          />
        )}
      </AdminOnly>
    </>
  );
}
