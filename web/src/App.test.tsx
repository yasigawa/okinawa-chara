import type { Character, CharacterDetail } from "@chara/shared";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, ApiFailure } from "./api.ts";
import { App } from "./App.tsx";
import { parseHash } from "./route.ts";

/** 画面のテスト。API は偽物に差し替えて、「利用者が見て、押して、どうなるか」を確かめます。 */

const chura: CharacterDetail = {
  id: "11111111-1111-1111-1111-111111111111",
  name: "ちゅらまる",
  area: "本島南部",
  description: "海を見守るシーサー",
  tags: ["シーサー", "海"],
  likeCount: 1,
  commentCount: 0,
  createdAt: "2026-01-01T00:00:00.000Z",
  likedByMe: false,
};
const gani: Character = { ...chura, id: "22222222-2222-2222-2222-222222222222", name: "ガニ爺", tags: ["森"] };

function open(hash: string): void {
  history.replaceState(null, "", hash);
  render(<App />);
}

beforeEach(() => {
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  vi.spyOn(api, "listCharacters").mockResolvedValue({ items: [chura] });
  vi.spyOn(api, "getCharacter").mockResolvedValue(chura);
  vi.spyOn(api, "listComments").mockResolvedValue({ items: [] });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("URL の読み取り", () => {
  it("# 以降から画面を決める", () => {
    expect(parseHash("")).toEqual({ name: "list" });
    expect(parseHash("#/tags/%E6%B5%B7")).toEqual({ name: "list", tag: "海" });
    expect(parseHash("#/c/abc")).toEqual({ name: "detail", id: "abc" });
    expect(parseHash("#/new")).toEqual({ name: "new" });
    expect(parseHash("#/xxx")).toEqual({ name: "notFound" });
    expect(parseHash("#/tags/%E3")).toEqual({ name: "notFound" }); // 壊れた URL でも落ちない
  });
});

describe("一覧", () => {
  it("「もっと見る」で続きを足す", async () => {
    vi.mocked(api.listCharacters)
      .mockResolvedValueOnce({ items: [chura], nextCursor: "next" })
      .mockResolvedValueOnce({ items: [gani] });
    open("#/");
    await userEvent.click(await screen.findByRole("button", { name: "もっと見る" }));

    expect(await screen.findByRole("heading", { name: "ガニ爺" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "ちゅらまる" })).toBeTruthy();
    expect(api.listCharacters).toHaveBeenLastCalledWith(undefined, "next");
    expect(screen.queryByRole("button", { name: "もっと見る" })).toBeNull();
  });

  it("タグで検索すると、そのタグの一覧に移る", async () => {
    open("#/");
    await userEvent.type(screen.getByRole("searchbox"), "#海");
    await userEvent.click(screen.getByRole("button", { name: "検索" }));

    expect(await screen.findByRole("heading", { name: "#海 のキャラ" })).toBeTruthy();
    await waitFor(() => expect(api.listCharacters).toHaveBeenLastCalledWith("海"));
  });

  it("読み込みに失敗したらエラーを出す", async () => {
    vi.mocked(api.listCharacters).mockRejectedValue(new ApiFailure(500, "サーバーでエラーが起きました"));
    open("#/");
    expect((await screen.findByRole("alert")).textContent).toBe("サーバーでエラーが起きました");
  });
});

describe("詳細", () => {
  it("いいねを押すと増え、もう一度押すと取り消される", async () => {
    vi.spyOn(api, "like").mockResolvedValue({ liked: true, likeCount: 2 });
    vi.spyOn(api, "unlike").mockResolvedValue({ liked: false, likeCount: 1 });
    open(`#/c/${chura.id}`);

    await userEvent.click(await screen.findByRole("button", { name: "♡ いいね 1" }));
    await userEvent.click(await screen.findByRole("button", { name: "♥ いいね 2" }));
    expect(await screen.findByRole("button", { name: "♡ いいね 1" })).toBeTruthy();
    expect(document.title).toBe("ちゅらまる | ちゅらキャラ図鑑");
  });

  it("コメントを送ると、一覧と件数に反映される", async () => {
    vi.spyOn(api, "addComment").mockImplementation(async (characterId, input) => ({
      id: "c1",
      characterId,
      ...input,
      createdAt: chura.createdAt,
    }));
    open(`#/c/${chura.id}`);
    const body = await screen.findByPlaceholderText<HTMLTextAreaElement>("このキャラへのひとこと");
    await userEvent.type(body, "<b>かわいい</b>");
    await userEvent.click(screen.getByRole("button", { name: "コメントする" }));

    expect((await screen.findByRole("listitem")).textContent).toContain("<b>かわいい</b>"); // タグではなく文字として出る
    expect(screen.getByRole("heading", { name: "コメント 1" })).toBeTruthy();
    expect(body.value).toBe("");
  });

  it("別のキャラに移ると、前のキャラの内容は残らない", async () => {
    open(`#/c/${chura.id}`);
    await screen.findByRole("heading", { name: "ちゅらまる" });
    vi.mocked(api.getCharacter).mockResolvedValue({ ...gani, likedByMe: true });
    act(() => {
      location.hash = `#/c/${gani.id}`;
    });
    expect(await screen.findByRole("heading", { name: "ガニ爺" })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "ちゅらまる" })).toBeNull();
    expect(screen.getByRole("button", { name: "♥ いいね 1" })).toBeTruthy();
  });
});

describe("投稿", () => {
  beforeEach(() => {
    URL.createObjectURL = () => "blob:preview"; // jsdom にはない機能なので補う
    URL.revokeObjectURL = () => {};
  });

  it("画像を送ってから投稿し、できたキャラの画面に移る", async () => {
    vi.spyOn(api, "uploadImage").mockResolvedValue("images/33333333-3333-3333-3333-333333333333.png");
    const create = vi.spyOn(api, "createCharacter").mockResolvedValue(chura);
    open("#/new");
    await userEvent.type(screen.getByLabelText("名前 *"), "ちゅらまる");
    await userEvent.selectOptions(screen.getByLabelText("地域 *"), "宮古");
    await userEvent.type(screen.getByLabelText(/紹介文/), "海の守り神");
    await userEvent.type(screen.getByLabelText(/^タグ/), "海, シーサー");
    await userEvent.upload(screen.getByLabelText(/^画像/), new File(["x"], "a.png", { type: "image/png" }));
    expect(screen.getByAltText("プレビュー")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "投稿する" }));

    await waitFor(() => expect(location.hash).toBe(`#/c/${chura.id}`));
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "ちゅらまる",
        area: "宮古",
        tags: ["海", "シーサー"],
        imageKey: "images/33333333-3333-3333-3333-333333333333.png",
      }),
    );
  });

  it("大きすぎる画像は送らずにエラーを出す", async () => {
    const upload = vi.spyOn(api, "uploadImage");
    open("#/new");
    await userEvent.type(screen.getByLabelText("名前 *"), "a");
    await userEvent.type(screen.getByLabelText(/紹介文/), "b");
    const big = new File([new Uint8Array(4 * 1024 * 1024 + 1)], "big.png", { type: "image/png" });
    await userEvent.upload(screen.getByLabelText(/^画像/), big);
    await userEvent.click(screen.getByRole("button", { name: "投稿する" }));

    expect((await screen.findByRole("alert")).textContent).toBe("画像は 4MB 以下にしてください");
    expect(upload).not.toHaveBeenCalled();
  });
});
