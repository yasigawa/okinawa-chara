import type { CharacterDetail, Comment } from "@chara/shared";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, ApiFailure } from "./api.ts";
import { App } from "./App.tsx";
import { parseHash } from "./route.ts";
import { endSession, startSession } from "./session.ts";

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
const gani: CharacterDetail = { ...chura, id: "22222222-2222-2222-2222-222222222222", name: "ガニ爺", tags: ["森"] };
const comment: Comment = {
  id: "44444444-4444-4444-4444-444444444444",
  characterId: chura.id,
  author: "うちなー",
  body: "かわいい",
  createdAt: chura.createdAt,
};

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
  endSession();
  vi.restoreAllMocks();
});

describe("URL の読み取り", () => {
  it("# 以降から画面を決める", () => {
    expect(parseHash("")).toEqual({ name: "list" });
    expect(parseHash("#/tags/%E6%B5%B7")).toEqual({ name: "list", tag: "海" });
    expect(parseHash("#/c/abc")).toEqual({ name: "detail", id: "abc" });
    expect(parseHash("#/c/abc/edit")).toEqual({ name: "edit", id: "abc" });
    expect(parseHash("#/login")).toEqual({ name: "login" });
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

  it("カードのいいねを押すと増える。押したことのあるキャラは最初から塗られている", async () => {
    vi.mocked(api.listCharacters).mockResolvedValue({ items: [chura, { ...gani, likedByMe: true }] });
    const like = vi.spyOn(api, "like").mockResolvedValue({ liked: true, likeCount: 2 });
    open("#/");
    expect(await screen.findByRole("button", { name: "いいね 1", pressed: true })).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "いいね 1", pressed: false }));
    expect(await screen.findByRole("button", { name: "いいね 2", pressed: true })).toBeTruthy();
    expect(like).toHaveBeenCalledWith(chura.id);
    expect(location.hash).toBe("#/"); // 詳細画面には移らない
  });

  it("カードの中でコメントを読んで書ける。開くまでは読み込まない", async () => {
    vi.mocked(api.listCharacters).mockResolvedValue({ items: [{ ...chura, commentCount: 1 }] });
    vi.mocked(api.listComments).mockResolvedValue({ items: [comment] });
    vi.spyOn(api, "addComment").mockResolvedValue({ ...comment, id: "c2", body: "だいすき" });
    open("#/");
    const toggle = await screen.findByRole("button", { name: "コメント 1" });
    expect(api.listComments).not.toHaveBeenCalled();
    await userEvent.click(toggle);
    expect(await screen.findByText(comment.body)).toBeTruthy();

    await userEvent.type(screen.getByPlaceholderText("このキャラへのひとこと"), "だいすき");
    await userEvent.click(screen.getByRole("button", { name: "コメントする" }));
    expect(await screen.findByText("だいすき")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "コメント 2" })); // もう一度押すと閉じる
    expect(screen.queryByText("だいすき")).toBeNull();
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

    await userEvent.click(await screen.findByRole("button", { name: "いいね 1", pressed: false }));
    await userEvent.click(await screen.findByRole("button", { name: "いいね 2", pressed: true }));
    expect(await screen.findByRole("button", { name: "いいね 1", pressed: false })).toBeTruthy();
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

  it("続きのコメントを読み込める。先に自分が書いた分は重複せず、最後に並ぶ", async () => {
    const at = (n: number): Comment => ({ ...comment, id: `c${n}`, body: `${n}番目`, createdAt: `2026-01-0${n}T00:00:00.000Z` });
    vi.mocked(api.listComments)
      .mockResolvedValueOnce({ items: [at(1)], nextCursor: "next" })
      .mockResolvedValueOnce({ items: [at(2), at(3)] });
    vi.spyOn(api, "addComment").mockResolvedValue(at(3));
    open(`#/c/${chura.id}`);
    await userEvent.type(await screen.findByPlaceholderText("このキャラへのひとこと"), "3番目");
    await userEvent.click(screen.getByRole("button", { name: "コメントする" }));
    await userEvent.click(await screen.findByRole("button", { name: "続きのコメントを見る" }));

    await screen.findByText("2番目");
    expect([...document.querySelectorAll(".comment-body")].map((e) => e.textContent)).toEqual(["1番目", "2番目", "3番目"]);
    expect(api.listComments).toHaveBeenLastCalledWith(chura.id, "next");
    expect(screen.queryByRole("button", { name: "続きのコメントを見る" })).toBeNull();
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
    expect(screen.getByRole("button", { name: "いいね 1", pressed: true })).toBeTruthy();
  });
});

describe("投稿", () => {
  beforeEach(() => {
    startSession("token", 3600);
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

describe("管理者", () => {
  it("ログインしていない人には、投稿・編集・削除を出さない", async () => {
    vi.mocked(api.listComments).mockResolvedValue({ items: [comment] });
    open(`#/c/${chura.id}`);
    await screen.findByText(comment.body);
    expect(screen.queryByRole("link", { name: "＋ キャラを投稿" })).toBeNull();
    expect(screen.queryByRole("link", { name: "編集" })).toBeNull();
    expect(screen.queryByRole("button", { name: "削除" })).toBeNull();
    act(() => {
      location.hash = "#/new";
    });
    expect(await screen.findByText(/管理者だけが使えます/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "投稿する" })).toBeNull();
  });

  it("仮パスワードなら新しいパスワードを決めてログインし、ログアウトもできる", async () => {
    const login = vi
      .spyOn(api, "login")
      .mockResolvedValueOnce({ status: "newPasswordRequired" })
      .mockResolvedValueOnce({ status: "ok", token: "t", expiresIn: 3600 });
    open("#/login");
    await userEvent.type(screen.getByLabelText("メールアドレス"), "a@example.com");
    await userEvent.type(screen.getByLabelText("パスワード"), "temporary");
    await userEvent.click(screen.getByRole("button", { name: "ログイン" }));
    await userEvent.type(await screen.findByLabelText(/新しいパスワード/), "new-password-1");
    await userEvent.click(screen.getByRole("button", { name: "ログイン" }));

    expect(await screen.findByRole("link", { name: "＋ キャラを投稿" })).toBeTruthy();
    expect(login).toHaveBeenLastCalledWith({ email: "a@example.com", password: "temporary", newPassword: "new-password-1" });
    await userEvent.click(screen.getByRole("button", { name: "ログアウト" }));
    expect(screen.queryByRole("link", { name: "＋ キャラを投稿" })).toBeNull();
  });

  it("今の内容が入ったフォームで編集できる", async () => {
    startSession("token", 3600);
    const update = vi.spyOn(api, "updateCharacter").mockResolvedValue(chura);
    open(`#/c/${chura.id}/edit`);
    const name = await screen.findByLabelText<HTMLInputElement>("名前 *");
    expect(name.value).toBe("ちゅらまる");
    await userEvent.clear(name);
    await userEvent.type(name, "新しい名前");
    await userEvent.click(screen.getByRole("button", { name: "保存する" }));

    await waitFor(() => expect(location.hash).toBe(`#/c/${chura.id}`));
    expect(update).toHaveBeenCalledWith(chura.id, {
      name: "新しい名前",
      area: "本島南部",
      description: "海を見守るシーサー",
      tags: ["シーサー", "海"],
    });
  });

  it("確認してから、コメントとキャラを削除する", async () => {
    startSession("token", 3600);
    vi.mocked(api.getCharacter).mockResolvedValue({ ...chura, commentCount: 1 });
    vi.mocked(api.listComments).mockResolvedValue({ items: [comment] });
    const removeComment = vi.spyOn(api, "deleteComment").mockResolvedValue({});
    const removeCharacter = vi.spyOn(api, "deleteCharacter").mockResolvedValue({});
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    open(`#/c/${chura.id}`);
    const button = within(await screen.findByRole("listitem")).getByRole("button", { name: "削除" });
    await userEvent.click(button);
    expect(removeComment).not.toHaveBeenCalled(); // 「キャンセル」なら消さない

    confirm.mockReturnValue(true);
    await userEvent.click(button);
    expect(await screen.findByRole("heading", { name: "コメント 0" })).toBeTruthy();
    expect(removeComment).toHaveBeenCalledWith(chura.id, comment.id);
    await userEvent.click(screen.getByRole("button", { name: "削除" }));
    await waitFor(() => expect(location.hash).toBe("#/"));
    expect(removeCharacter).toHaveBeenCalledWith(chura.id);
  });
});
