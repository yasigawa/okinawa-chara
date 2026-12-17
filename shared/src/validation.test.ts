import { describe, expect, it } from "vitest";
import { parseTags, validateNewCharacter, validateNewComment } from "./validation.ts";

describe("parseTags", () => {
  it("区切り文字・#・重複・大文字をそろえる", () => {
    expect(parseTags(" #シーサー, 海、 Sea  sea ")).toEqual(["シーサー", "海", "sea"]);
  });
});

describe("validateNewCharacter", () => {
  const valid = {
    name: "ちゅらまる",
    area: "本島南部",
    description: "サンゴ礁を守る小さなシーサー",
    tags: ["シーサー", "#海"],
  };

  it("正しい入力なら ok: true", () => {
    const result = validateNewCharacter(valid);
    expect(result.ok).toBe(true);
    // result.ok で絞り込むと value が使えるようになる
    if (result.ok) expect(result.value.tags).toEqual(["シーサー", "海"]);
  });

  it("存在しない地域はエラー", () => {
    const result = validateNewCharacter({ ...valid, area: "東京" });
    expect(result.ok).toBe(false);
  });

  it("おかしな画像キーはエラー", () => {
    const result = validateNewCharacter({ ...valid, imageKey: "../secret.txt" });
    expect(result.ok).toBe(false);
  });
});

describe("validateNewComment", () => {
  it("名前が空なら既定の名前になる", () => {
    const result = validateNewComment({ author: "", body: "かわいい！" });
    expect(result).toEqual({ ok: true, value: { author: "名無しのうちなーんちゅ", body: "かわいい！" } });
  });
});
