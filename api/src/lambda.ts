import { randomUUID } from "node:crypto";
import type { APIGatewayProxyEventV2, APIGatewayProxyResultV2 } from "aws-lambda";
import { handle, type Deps } from "./app.ts";
import { DynamoRepository } from "./dynamo-repository.ts";
import { S3ImageStore } from "./image-store.ts";

/** 環境変数（CDK が設定）を読む。無ければ起動時にすぐ気づけるようにエラーにする */
function env(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`環境変数 ${name} が設定されていません`);
  return value;
}

// ハンドラーの外で作ると、Lambda の「ウォームスタート」時に使い回されて速くなります
const deps: Deps = {
  repo: new DynamoRepository({
    characters: env("CHARACTERS_TABLE"),
    tags: env("TAGS_TABLE"),
    likes: env("LIKES_TABLE"),
    comments: env("COMMENTS_TABLE"),
  }),
  images: new S3ImageStore(env("IMAGES_BUCKET")),
  newId: randomUUID,
  now: () => new Date(),
};

/** API Gateway（HTTP API）から呼ばれる Lambda の入口 */
export async function handler(event: APIGatewayProxyEventV2): Promise<APIGatewayProxyResultV2> {
  const body = event.body && event.isBase64Encoded ? Buffer.from(event.body, "base64").toString("utf8") : event.body;

  const res = await handle(
    {
      method: event.requestContext.http.method,
      path: event.rawPath,
      query: event.queryStringParameters ?? {},
      headers: event.headers,
      body,
    },
    deps,
  );

  return {
    statusCode: res.status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
    body: JSON.stringify(res.body),
  };
}
