import type { Character, Comment, LikeResult, Page } from "@chara/shared";
import { decodeCursor, encodeCursor, type ListOptions, type Repository } from "./repository.ts";

/** メモリ上に保存する Repository。ローカル開発とテスト用（再起動すると消えます）。 */
export class MemoryRepository implements Repository {
  private characters = new Map<string, Character>();
  private likes = new Set<string>(); // "characterId:clientId"
  private comments: Comment[] = [];

  async createCharacter(character: Character): Promise<void> {
    this.characters.set(character.id, { ...character });
  }

  async updateCharacter(before: Character, after: Character): Promise<boolean> {
    if (!this.characters.has(before.id)) return false;
    this.characters.set(before.id, { ...after });
    return true;
  }

  async deleteCharacter({ id }: Character): Promise<void> {
    this.characters.delete(id);
    this.comments = this.comments.filter((c) => c.characterId !== id);
    for (const key of this.likes) if (key.startsWith(`${id}:`)) this.likes.delete(key);
  }

  async getCharacter(id: string): Promise<Character | undefined> {
    const c = this.characters.get(id);
    return c ? { ...c } : undefined;
  }

  async listCharacters({ tag, cursor, limit }: ListOptions): Promise<Page<Character>> {
    const all = [...this.characters.values()]
      .filter((c) => (tag ? c.tags.includes(tag) : true))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return paginate(all, cursor, limit);
  }

  async likedIds(characterIds: string[], clientId: string): Promise<Set<string>> {
    return new Set(characterIds.filter((id) => this.likes.has(`${id}:${clientId}`)));
  }

  async like(characterId: string, clientId: string): Promise<LikeResult | undefined> {
    const c = this.characters.get(characterId);
    if (!c) return undefined;
    const key = `${characterId}:${clientId}`;
    if (!this.likes.has(key)) {
      this.likes.add(key);
      c.likeCount += 1;
    }
    return { liked: true, likeCount: c.likeCount };
  }

  async unlike(characterId: string, clientId: string): Promise<LikeResult | undefined> {
    const c = this.characters.get(characterId);
    if (!c) return undefined;
    if (this.likes.delete(`${characterId}:${clientId}`)) c.likeCount -= 1;
    return { liked: false, likeCount: c.likeCount };
  }

  async addComment(comment: Comment): Promise<boolean> {
    const c = this.characters.get(comment.characterId);
    if (!c) return false;
    this.comments.push({ ...comment });
    c.commentCount += 1;
    return true;
  }

  async deleteComment(characterId: string, commentId: string): Promise<boolean> {
    const index = this.comments.findIndex((c) => c.characterId === characterId && c.id === commentId);
    if (index < 0) return false;
    this.comments.splice(index, 1);
    const c = this.characters.get(characterId);
    if (c) c.commentCount -= 1;
    return true;
  }

  async listComments(characterId: string, { cursor, limit }: Omit<ListOptions, "tag">): Promise<Page<Comment>> {
    const list = this.comments
      .filter((c) => c.characterId === characterId)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    return paginate(list, cursor, limit);
  }
}

// ジェネリクス <T>: どんな型の配列にも使える関数
function paginate<T>(items: T[], cursor: string | undefined, limit: number): Page<T> {
  const decoded = decodeCursor(cursor);
  const offset = typeof decoded?.offset === "number" ? decoded.offset : 0;
  const slice = items.slice(offset, offset + limit);
  const next = offset + limit < items.length ? encodeCursor({ offset: offset + limit }) : undefined;
  return next ? { items: slice, nextCursor: next } : { items: slice };
}
