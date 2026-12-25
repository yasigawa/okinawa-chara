import {
  AREAS,
  IMAGE_CONTENT_TYPES,
  LIMITS,
  MAX_IMAGE_BYTES,
  MAX_IMAGE_MB,
  isImageContentType,
  parseTags,
  validateNewCharacter,
} from "@chara/shared";
import { useEffect, useState, type ReactNode, type SubmitEvent } from "react";
import { api } from "../api.ts";
import { ErrorBox, ErrorList } from "../components/common.tsx";
import { usePageTitle } from "../page-title.ts";
import { characterHref } from "../route.ts";

export function NewPage() {
  usePageTitle("キャラを投稿");

  // 入力中の値。欄が増えたらここに足す
  const [input, setInput] = useState({ name: "", kana: "", area: AREAS[0] as string, description: "", tags: "" });
  const [file, setFile] = useState<File>();
  const [busy, setBusy] = useState(false);
  const [inputErrors, setInputErrors] = useState<string[]>([]);
  const [sendError, setSendError] = useState<unknown>();

  /** 1つの欄だけ書き換える。...prev で、ほかの欄は今の値のまま残す */
  const change = (key: keyof typeof input) => (e: { target: { value: string } }) => {
    const { value } = e.target;
    setInput((prev) => ({ ...prev, [key]: value }));
  };

  async function onSubmit(e: SubmitEvent): Promise<void> {
    e.preventDefault();
    setInputErrors([]);
    setSendError(undefined);

    // サーバーと「同じ」検証関数をブラウザでも使う（shared パッケージのおかげ）
    const checked = validateNewCharacter({ ...input, tags: parseTags(input.tags) });
    const fileErrors = checkFile(file);
    if (!checked.ok || fileErrors.length > 0) {
      setInputErrors([...(checked.ok ? [] : checked.errors), ...fileErrors]);
      return;
    }

    setBusy(true);
    try {
      const imageKey = file ? await api.uploadImage(file) : undefined;
      const created = await api.createCharacter(imageKey ? { ...checked.value, imageKey } : checked.value);
      location.hash = characterHref(created.id);
    } catch (err) {
      setSendError(err);
      setBusy(false);
    }
  }

  return (
    <>
      <a className="back" href="#/">
        ← 一覧へ
      </a>
      <h1>キャラを投稿する</h1>
      <form className="new-form" onSubmit={(e) => void onSubmit(e)}>
        <Field label="名前 *">
          <input
            name="name"
            required
            maxLength={LIMITS.name}
            placeholder="例: ちゅらまる"
            value={input.name}
            onChange={change("name")}
          />
        </Field>
        <Field label="ふりがな・別名">
          <input
            name="kana"
            maxLength={LIMITS.kana}
            placeholder="例: ちゅらまる / ウチナーグチ名"
            value={input.kana}
            onChange={change("kana")}
          />
        </Field>
        <Field label="地域 *">
          <select name="area" required value={input.area} onChange={change("area")}>
            {AREAS.map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </select>
        </Field>
        <Field label="紹介文 *" hint={`${LIMITS.description}文字まで`}>
          <textarea
            name="description"
            required
            rows={6}
            maxLength={LIMITS.description}
            placeholder="性格、好きなもの、住んでいる場所、特技など"
            value={input.description}
            onChange={change("description")}
          />
        </Field>
        <Field label="タグ" hint={`${LIMITS.tags}個まで。タグで検索できるようになります`}>
          <input
            name="tags"
            placeholder="シーサー, 海, 守り神（カンマや空白で区切る）"
            value={input.tags}
            onChange={change("tags")}
          />
        </Field>
        <div className="tags">
          {parseTags(input.tags).map((t) => (
            <span key={t} className="tag">
              #{t}
            </span>
          ))}
        </div>
        <Field label="画像" hint={`PNG / JPEG / WebP、${MAX_IMAGE_MB}MB まで`}>
          <input
            name="image"
            type="file"
            accept={IMAGE_CONTENT_TYPES.join(",")}
            onChange={(e) => setFile(e.target.files?.[0])}
          />
        </Field>
        <ImagePreview file={file} />
        <div>
          {inputErrors.length > 0 && (
            <div className="error" role="alert">
              <ErrorList messages={inputErrors} />
            </div>
          )}
          {sendError !== undefined && <ErrorBox error={sendError} />}
        </div>
        <button className="button primary" type="submit" disabled={busy}>
          {busy ? "投稿中…" : "投稿する"}
        </button>
      </form>
    </>
  );
}

function checkFile(file: File | undefined): string[] {
  const errors: string[] = [];
  if (file && !isImageContentType(file.type)) errors.push("画像は PNG / JPEG / WebP にしてください");
  if (file && file.size > MAX_IMAGE_BYTES) errors.push(`画像は ${MAX_IMAGE_MB}MB 以下にしてください`);
  return errors;
}

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="field">
      <span className="label">{label}</span>
      {children}
      {hint && <small>{hint}</small>}
    </label>
  );
}

function ImagePreview({ file }: { file: File | undefined }) {
  const [url, setUrl] = useState<string>();

  useEffect(() => {
    if (!file) return;
    const objectUrl = URL.createObjectURL(file); // 選んだ画像を指す一時的な URL
    setUrl(objectUrl);
    return () => {
      URL.revokeObjectURL(objectUrl); // 使い終わったらメモリを解放する
      setUrl(undefined);
    };
  }, [file]);

  return <div className="image-preview">{url && <img src={url} alt="プレビュー" />}</div>;
}
