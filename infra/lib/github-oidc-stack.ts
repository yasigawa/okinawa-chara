import { CfnOutput, Duration, Stack, type StackProps } from "aws-cdk-lib";
import { OidcProviderNative, PolicyStatement, Role, WebIdentityPrincipal } from "aws-cdk-lib/aws-iam";
import type { Construct } from "constructs";

export interface GithubOidcStackProps extends StackProps {
  /** "ユーザー名/リポジトリ名" */
  githubRepo: string;
  /** デプロイを許可するブランチ（例: ["main", "develop"]） */
  deployBranches: string[];
}

/**
 * GitHub Actions から AWS にデプロイするための仕組み（OIDC）。
 *
 * 昔は「アクセスキー」を GitHub の Secrets に保存していましたが、漏れると危険です。
 * OIDC では GitHub が発行する一時的な「身分証（トークン）」を AWS が確認し、
 * 指定したリポジトリの、指定したブランチ（main・develop）からの実行だけにロールを貸し出します。
 * キーの保存は不要です。feature/* やプルリクエストからの実行には貸し出さないので、
 * レビュー前のコードが AWS に触れることはありません。
 */
export class GithubOidcStack extends Stack {
  constructor(scope: Construct, id: string, props: GithubOidcStackProps) {
    super(scope, id, props);

    if (!/^[\w.-]+\/[\w.-]+$/.test(props.githubRepo) || props.githubRepo.startsWith("YOUR_")) {
      // 設定していないときは何も作らない（OkinawaCharaStack の deploy の邪魔をしないため）
      return;
    }

    // 1つの AWS アカウントに同じ URL のプロバイダーは1つだけ。既にある場合は docs/GUIDE.md 参照
    const provider = new OidcProviderNative(this, "GitHubProvider", {
      url: "https://token.actions.githubusercontent.com",
      clientIds: ["sts.amazonaws.com"],
    });

    const role = new Role(this, "DeployRole", {
      roleName: "okinawa-chara-github-deploy",
      // IAM ロールの説明文は ASCII（英数字・記号）のみ。日本語を入れるとデプロイ時に AWS から拒否される
      description: `CDK deploy role for GitHub Actions (${props.githubRepo}: ${props.deployBranches.join(", ")})`,
      maxSessionDuration: Duration.hours(1),
      assumedBy: new WebIdentityPrincipal(provider.oidcProviderArn, {
        StringEquals: { "token.actions.githubusercontent.com:aud": "sts.amazonaws.com" },
        // ここで「どのリポジトリの、どのブランチから」なら使えるかを絞る（配列のどれかに一致すれば OK）
        // 注意: ワークフローに `environment:` を足すと sub は `repo:…:environment:<名前>` に変わります
        // sub の形式は2種類ある（どちらが届くかは GitHub 側の設定やリポジトリによる）
        //   旧: repo:owner/repo:ref:refs/heads/main
        //   新: repo:owner@123/repo@456:ref:refs/heads/main （@数字 はユーザーとリポジトリの ID）
        StringLike: {
          "token.actions.githubusercontent.com:sub": props.deployBranches.flatMap((branch) => {
            const [owner, repo] = props.githubRepo.split("/");
            return [
              `repo:${owner}/${repo}:ref:refs/heads/${branch}`,
              `repo:${owner}@*/${repo}@*:ref:refs/heads/${branch}`,
            ];
          }),
        },
      }),
    });

    // CDK のデプロイは「cdk bootstrap で作られたロール」を借りて行うので、その借用だけを許可する
    role.addToPolicy(
      new PolicyStatement({
        actions: ["sts:AssumeRole"],
        resources: [`arn:aws:iam::${this.account}:role/cdk-hnb659fds-*-${this.account}-${this.region}`],
      }),
    );

    new CfnOutput(this, "DeployRoleArn", {
      value: role.roleArn,
      description: "GitHub リポジトリの Variables に AWS_ROLE_ARN として登録する",
    });
  }
}
