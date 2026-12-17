/**
 * CDK アプリの入口。「どのスタック（AWS リソースのまとまり）をどこに作るか」を決めます。
 *   npx cdk deploy OkinawaCharaStack   … サイト本体
 *   npx cdk deploy GithubOidcStack     … GitHub Actions から AWS にデプロイするための権限（最初に1回）
 */
import { App } from "aws-cdk-lib";
import { GithubOidcStack } from "../lib/github-oidc-stack.ts";
import { SiteStack } from "../lib/site-stack.ts";

const app = new App();

const region = String(app.node.tryGetContext("region") ?? "ap-northeast-1");
const env = { account: process.env.CDK_DEFAULT_ACCOUNT, region };

new SiteStack(app, "OkinawaCharaStack", {
  env,
  description: "ちゅらキャラ図鑑: S3 + CloudFront + API Gateway + Lambda + DynamoDB",
});

new GithubOidcStack(app, "GithubOidcStack", {
  env,
  githubRepo: String(app.node.tryGetContext("githubRepo") ?? ""),
  description: "GitHub Actions から CDK デプロイするための OIDC ロール",
});
