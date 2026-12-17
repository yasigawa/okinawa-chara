import { DynamoDBClient, TransactionCanceledException } from "@aws-sdk/client-dynamodb";
import {
  BatchGetCommand,
  DynamoDBDocumentClient,
  GetCommand,
  QueryCommand,
  TransactWriteCommand,
  type TransactWriteCommandInput,
} from "@aws-sdk/lib-dynamodb";
import type { Character, Comment, LikeResult, Page } from "@chara/shared";
import { decodeCursor, encodeCursor, type ListOptions, type Repository } from "./repository.ts";

/**
 * DynamoDB のテーブル設計（4テーブル）
 *
 * Characters  PK: id                         GSI "byCreatedAt": PK feed(="ALL") / SK createdAt
 * Tags        PK: tag   SK: createdAt#id     → タグ検索用の「索引」テーブル
 * Likes       PK: characterId  SK: clientId  → 同じ人の二重いいね防止
 * Comments    PK: characterId  SK: createdAt#id
 *
 * DynamoDB は「どう検索するか」を先に決めてからテーブルを設計するのがコツです。
 */
export interface TableNames {
  characters: string;
  tags: string;
  likes: string;
  comments: string;
}

export const FEED_ALL = "ALL";

export class DynamoRepository implements Repository {
  private readonly db: DynamoDBDocumentClient;

  constructor(
    private readonly tables: TableNames,
    client: DynamoDBClient = new DynamoDBClient({}),
  ) {
    this.db = DynamoDBDocumentClient.from(client, {
      marshallOptions: { removeUndefinedValues: true },
    });
  }

  async createCharacter(character: Character): Promise<void> {
    const sortKey = `${character.createdAt}#${character.id}`;
    // キャラ本体とタグ索引を「トランザクション」でまとめて書く（全部成功 or 全部失敗）
    await this.db.send(
      new TransactWriteCommand({
        TransactItems: [
          {
            Put: {
              TableName: this.tables.characters,
              Item: { ...character, feed: FEED_ALL },
              ConditionExpression: "attribute_not_exists(id)",
            },
          },
          ...character.tags.map((tag) => ({
            Put: {
              TableName: this.tables.tags,
              Item: { tag, sk: sortKey, characterId: character.id },
            },
          })),
        ],
      }),
    );
  }

  async getCharacter(id: string): Promise<Character | undefined> {
    const res = await this.db.send(
      new GetCommand({ TableName: this.tables.characters, Key: { id }, ConsistentRead: true }),
    );
    return res.Item ? toCharacter(res.Item) : undefined;
  }

  async listCharacters({ tag, cursor, limit }: ListOptions): Promise<Page<Character>> {
    const startKey = decodeCursor(cursor);

    if (!tag) {
      const res = await this.db.send(
        new QueryCommand({
          TableName: this.tables.characters,
          IndexName: "byCreatedAt",
          KeyConditionExpression: "feed = :all",
          ExpressionAttributeValues: { ":all": FEED_ALL },
          ScanIndexForward: false, // 新しい順
          Limit: limit,
          ExclusiveStartKey: startKey,
        }),
      );
      return page((res.Items ?? []).map(toCharacter), res.LastEvaluatedKey);
    }

    // タグ検索: 索引テーブルで id を集めて、本体をまとめて取得（BatchGet）
    const res = await this.db.send(
      new QueryCommand({
        TableName: this.tables.tags,
        KeyConditionExpression: "tag = :tag",
        ExpressionAttributeValues: { ":tag": tag },
        ScanIndexForward: false,
        Limit: limit,
        ExclusiveStartKey: startKey,
      }),
    );
    const ids = (res.Items ?? []).map((item) => String(item.characterId));
    const characters = await this.batchGetCharacters(ids);
    return page(characters, res.LastEvaluatedKey);
  }

  private async batchGetCharacters(ids: string[]): Promise<Character[]> {
    if (ids.length === 0) return [];
    const found = new Map<string, Character>();
    let keys: Record<string, unknown>[] = ids.map((id) => ({ id }));
    // BatchGet は一部が「未処理」で返ることがあるので、なくなるまで繰り返す
    for (let attempt = 0; keys.length > 0 && attempt < 5; attempt++) {
      const res = await this.db.send(
        new BatchGetCommand({ RequestItems: { [this.tables.characters]: { Keys: keys } } }),
      );
      for (const item of res.Responses?.[this.tables.characters] ?? []) {
        const c = toCharacter(item);
        found.set(c.id, c);
      }
      keys = res.UnprocessedKeys?.[this.tables.characters]?.Keys ?? [];
    }
    // BatchGet は順番を保証しないので、元の順に並べ直す
    return ids.flatMap((id) => {
      const c = found.get(id);
      return c ? [c] : [];
    });
  }

  async hasLiked(characterId: string, clientId: string): Promise<boolean> {
    const res = await this.db.send(
      new GetCommand({ TableName: this.tables.likes, Key: { characterId, clientId } }),
    );
    return res.Item !== undefined;
  }

  async like(characterId: string, clientId: string): Promise<LikeResult | undefined> {
    const outcome = await this.transact({
      TransactItems: [
        {
          Put: {
            TableName: this.tables.likes,
            Item: { characterId, clientId, createdAt: new Date().toISOString() },
            ConditionExpression: "attribute_not_exists(clientId)", // まだいいねしていない時だけ
          },
        },
        {
          Update: {
            TableName: this.tables.characters,
            Key: { id: characterId },
            UpdateExpression: "ADD likeCount :one",
            ConditionExpression: "attribute_exists(id)",
            ExpressionAttributeValues: { ":one": 1 },
          },
        },
      ],
    });
    if (outcome === "missing") return undefined;
    // "duplicate"（既にいいね済み）でも結果は同じ「いいね状態」
    const c = await this.getCharacter(characterId);
    return c ? { liked: true, likeCount: c.likeCount } : undefined;
  }

  async unlike(characterId: string, clientId: string): Promise<LikeResult | undefined> {
    const outcome = await this.transact({
      TransactItems: [
        {
          Delete: {
            TableName: this.tables.likes,
            Key: { characterId, clientId },
            ConditionExpression: "attribute_exists(clientId)",
          },
        },
        {
          Update: {
            TableName: this.tables.characters,
            Key: { id: characterId },
            UpdateExpression: "ADD likeCount :minus",
            ConditionExpression: "attribute_exists(id)",
            ExpressionAttributeValues: { ":minus": -1 },
          },
        },
      ],
    });
    if (outcome === "missing") return undefined;
    const c = await this.getCharacter(characterId);
    return c ? { liked: false, likeCount: c.likeCount } : undefined;
  }

  async addComment(comment: Comment): Promise<boolean> {
    const outcome = await this.transact({
      TransactItems: [
        {
          Put: {
            TableName: this.tables.comments,
            Item: { ...comment, sk: `${comment.createdAt}#${comment.id}` },
          },
        },
        {
          Update: {
            TableName: this.tables.characters,
            Key: { id: comment.characterId },
            UpdateExpression: "ADD commentCount :one",
            ConditionExpression: "attribute_exists(id)",
            ExpressionAttributeValues: { ":one": 1 },
          },
        },
      ],
    });
    return outcome === "ok";
  }

  async listComments(characterId: string, { cursor, limit }: Omit<ListOptions, "tag">): Promise<Page<Comment>> {
    const res = await this.db.send(
      new QueryCommand({
        TableName: this.tables.comments,
        KeyConditionExpression: "characterId = :id",
        ExpressionAttributeValues: { ":id": characterId },
        ScanIndexForward: true, // 古い順（会話の流れどおり）
        Limit: limit,
        ExclusiveStartKey: decodeCursor(cursor),
      }),
    );
    const items: Comment[] = (res.Items ?? []).map((i) => ({
      id: String(i.id),
      characterId: String(i.characterId),
      author: String(i.author),
      body: String(i.body),
      createdAt: String(i.createdAt),
    }));
    return page(items, res.LastEvaluatedKey);
  }

  /**
   * トランザクションを実行し、条件チェックの失敗を分かりやすい結果に変える。
   * 2つ目の操作（キャラ本体の更新）が失敗 → キャラがいない（missing）
   * 1つ目の操作だけ失敗 → いいね済み / 未いいね（duplicate）
   */
  private async transact(input: TransactWriteCommandInput): Promise<"ok" | "duplicate" | "missing"> {
    try {
      await this.db.send(new TransactWriteCommand(input));
      return "ok";
    } catch (err) {
      if (err instanceof TransactionCanceledException) {
        const reasons = err.CancellationReasons ?? [];
        if (reasons[1]?.Code === "ConditionalCheckFailed") return "missing";
        if (reasons[0]?.Code === "ConditionalCheckFailed") return "duplicate";
      }
      throw err;
    }
  }
}

function page<T>(items: T[], lastKey: Record<string, unknown> | undefined): Page<T> {
  const nextCursor = encodeCursor(lastKey);
  return nextCursor ? { items, nextCursor } : { items };
}

/** DynamoDB から返ってきた項目（型は Record<string, any>）を Character 型に整える */
function toCharacter(item: Record<string, unknown>): Character {
  const c: Character = {
    id: String(item.id),
    name: String(item.name),
    area: item.area as Character["area"],
    description: String(item.description),
    tags: Array.isArray(item.tags) ? item.tags.map(String) : [],
    likeCount: Number(item.likeCount ?? 0),
    commentCount: Number(item.commentCount ?? 0),
    createdAt: String(item.createdAt),
  };
  if (typeof item.kana === "string") c.kana = item.kana;
  if (typeof item.imageUrl === "string") c.imageUrl = item.imageUrl;
  return c;
}
