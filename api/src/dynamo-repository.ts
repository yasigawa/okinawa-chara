import { DynamoDBClient, TransactionCanceledException } from "@aws-sdk/client-dynamodb";
import {
  BatchGetCommand,
  BatchWriteCommand,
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

  async updateCharacter(before: Character, after: Character): Promise<boolean> {
    const sk = `${before.createdAt}#${before.id}`;
    const added = after.tags.filter((t) => !before.tags.includes(t));
    const removed = before.tags.filter((t) => !after.tags.includes(t));

    // 値がある項目は SET、なくなった任意項目は REMOVE。
    // いいね数などは触らない（編集中に付いたいいねを古い数で上書きしないため）
    const { name, area, description, tags, kana, imageUrl } = after;
    const fields = Object.entries({ name, area, description, tags, kana, imageUrl });
    const set = fields.filter(([, v]) => v !== undefined);
    const remove = fields.filter(([, v]) => v === undefined);

    const outcome = await this.transact({
      TransactItems: [
        {
          Update: {
            TableName: this.tables.characters,
            Key: { id: before.id },
            UpdateExpression:
              `SET ${set.map(([k]) => `#${k} = :${k}`).join(", ")}` +
              (remove.length > 0 ? ` REMOVE ${remove.map(([k]) => `#${k}`).join(", ")}` : ""),
            // 読んだ後に誰かがタグを変えていたら中止する（タグ索引とのずれを防ぐ）。キャラが消えていても失敗する
            ConditionExpression: "#tags = :oldTags",
            ExpressionAttributeNames: Object.fromEntries(fields.map(([k]) => [`#${k}`, k])),
            ExpressionAttributeValues: {
              ...Object.fromEntries(set.map(([k, v]) => [`:${k}`, v])),
              ":oldTags": before.tags,
            },
          },
        },
        ...added.map((tag) => ({
          Put: { TableName: this.tables.tags, Item: { tag, sk, characterId: before.id } },
        })),
        ...removed.map((tag) => ({ Delete: { TableName: this.tables.tags, Key: { tag, sk } } })),
      ],
    });
    return outcome === "ok";
  }

  async deleteCharacter(character: Character): Promise<void> {
    // 件数が決まっていない明細を先に消し、本体は最後。途中で失敗しても、もう一度消せば続きから進む
    await this.deleteAll(this.tables.comments, "sk", character.id);
    await this.deleteAll(this.tables.likes, "clientId", character.id);
    const sk = `${character.createdAt}#${character.id}`;
    await this.db.send(
      new TransactWriteCommand({
        TransactItems: [
          { Delete: { TableName: this.tables.characters, Key: { id: character.id } } },
          ...character.tags.map((tag) => ({ Delete: { TableName: this.tables.tags, Key: { tag, sk } } })),
        ],
      }),
    );
  }

  /** PK が characterId のテーブルから、そのキャラの行を全部消す */
  private async deleteAll(table: string, sortKey: string, characterId: string): Promise<void> {
    let startKey: Record<string, unknown> | undefined;
    do {
      const res = await this.db.send(
        new QueryCommand({
          TableName: table,
          KeyConditionExpression: "characterId = :id",
          ExpressionAttributeValues: { ":id": characterId },
          ProjectionExpression: "characterId, #sk",
          ExpressionAttributeNames: { "#sk": sortKey },
          Limit: 25, // BatchWrite で一度に消せるのは25件まで
          ExclusiveStartKey: startKey,
        }),
      );
      let requests = (res.Items ?? []).map((Key) => ({ DeleteRequest: { Key } }));
      for (let attempt = 0; requests.length > 0; attempt++) {
        if (attempt === 5) throw new Error(`${table} の行を消しきれませんでした`);
        const written = await this.db.send(new BatchWriteCommand({ RequestItems: { [table]: requests } }));
        requests = (written.UnprocessedItems?.[table] ?? []) as typeof requests;
      }
      startKey = res.LastEvaluatedKey;
    } while (startKey);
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
    const items = await this.batchGet(this.tables.characters, ids.map((id) => ({ id })));
    const found = new Map(items.map(toCharacter).map((c) => [c.id, c]));
    // BatchGet は順番を保証しないので、元の順に並べ直す
    return ids.flatMap((id) => {
      const c = found.get(id);
      return c ? [c] : [];
    });
  }

  /** 複数のキーをまとめて取得する（一度に100件まで） */
  private async batchGet(table: string, allKeys: Record<string, unknown>[]): Promise<Record<string, unknown>[]> {
    const items: Record<string, unknown>[] = [];
    let keys = allKeys;
    // BatchGet は一部が「未処理」で返ることがあるので、なくなるまで繰り返す
    for (let attempt = 0; keys.length > 0 && attempt < 5; attempt++) {
      const res = await this.db.send(new BatchGetCommand({ RequestItems: { [table]: { Keys: keys } } }));
      items.push(...(res.Responses?.[table] ?? []));
      keys = res.UnprocessedKeys?.[table]?.Keys ?? [];
    }
    return items;
  }

  async likedIds(characterIds: string[], clientId: string): Promise<Set<string>> {
    const rows = await this.batchGet(this.tables.likes, characterIds.map((characterId) => ({ characterId, clientId })));
    return new Set(rows.map((row) => String(row.characterId)));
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

  async deleteComment(characterId: string, commentId: string): Promise<boolean> {
    const sk = await this.findCommentSortKey(characterId, commentId);
    if (!sk) return false;
    const outcome = await this.transact({
      TransactItems: [
        {
          Delete: {
            TableName: this.tables.comments,
            Key: { characterId, sk },
            ConditionExpression: "attribute_exists(sk)", // 二重に消して件数がずれるのを防ぐ
          },
        },
        {
          Update: {
            TableName: this.tables.characters,
            Key: { id: characterId },
            UpdateExpression: "ADD commentCount :minus",
            ConditionExpression: "attribute_exists(id)",
            ExpressionAttributeValues: { ":minus": -1 },
          },
        },
      ],
    });
    return outcome === "ok";
  }

  /** SK は「日時#id」なので、id だけでは直接引けない。そのキャラのコメントの中から探す */
  private async findCommentSortKey(characterId: string, commentId: string): Promise<string | undefined> {
    let startKey: Record<string, unknown> | undefined;
    do {
      const res = await this.db.send(
        new QueryCommand({
          TableName: this.tables.comments,
          KeyConditionExpression: "characterId = :characterId",
          FilterExpression: "id = :commentId",
          ExpressionAttributeValues: { ":characterId": characterId, ":commentId": commentId },
          ExclusiveStartKey: startKey,
        }),
      );
      const found = res.Items?.[0];
      if (found) return String(found.sk);
      startKey = res.LastEvaluatedKey;
    } while (startKey);
    return undefined;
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
