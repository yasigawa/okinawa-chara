import { api } from "../api.ts";
import { AdminOnly } from "../components/AdminOnly.tsx";
import { CharacterForm } from "../components/CharacterForm.tsx";
import { usePageTitle } from "../page-title.ts";

export function NewPage() {
  usePageTitle("キャラを投稿");
  return (
    <>
      <a className="back" href="#/">
        ← 一覧へ
      </a>
      <h1>キャラを投稿する</h1>
      <AdminOnly>
        <CharacterForm submitLabel="投稿する" busyLabel="投稿中…" send={api.createCharacter} />
      </AdminOnly>
    </>
  );
}
