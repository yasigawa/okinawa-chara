/**
 * CDK アプリの入口。「どのスタック（AWS リソースのまとまり）をどこに作るか」を決めます。
 *   npx cdk deploy OkinawaCharaStack-stg … 検証環境（develop ブランチから自動デプロイ）
 *   npx cdk deploy OkinawaCharaStack     … 本番環境（main ブランチから自動デプロイ）
 *   npx cdk deploy GithubOidcStack       … GitHub Actions から AWS にデプロイするための権限（最初に1回）
 *
 * 検証と本番は「同じ設計図（SiteStack）から作った別々のスタック」です。
 * テーブルもバケットも CloudFront も別物なので、検証環境で何を壊しても本番には影響しません。
 */
import { App, Tags } from "aws-cdk-lib";
import { GithubOidcStack } from "../lib/github-oidc-stack.ts";
import { SiteStack } from "../lib/site-stack.ts";

const app = new App();

const region = String(app.node.tryGetContext("region") ?? "ap-northeast-1");
const env = { account: process.env.CDK_DEFAULT_ACCOUNT, region };

// 本番のスタック名は以前のまま（名前を変えると別スタック扱いになり、本番が作り直しになるため）
const stg = new SiteStack(app, "OkinawaCharaStack-stg", {
  env,
  stage: "stg",
  description: "ちゅらキャラ図鑑【検証】: S3 + CloudFront + API Gateway + Lambda + DynamoDB",
});
const prod = new SiteStack(app, "OkinawaCharaStack", {
  env,
  stage: "prod",
  description: "ちゅらキャラ図鑑【本番】: S3 + CloudFront + API Gateway + Lambda + DynamoDB",
});

// タグを付けておくと、Cost Explorer で「検証にいくら・本番にいくら」を分けて見られます
// （Billing →「コスト配分タグ」で Stage を有効化すると集計対象になります）
Tags.of(stg).add("Stage", "stg");
Tags.of(prod).add("Stage", "prod");

new GithubOidcStack(app, "GithubOidcStack", {
  env,
  githubRepo: String(app.node.tryGetContext("githubRepo") ?? ""),
  deployBranches: ["main", "develop"],
  description: "GitHub Actions から CDK デプロイするための OIDC ロール",
});
