import { CfnOutput, Duration, Stack, type StackProps } from "aws-cdk-lib";
import { OidcProviderNative, PolicyStatement, Role, WebIdentityPrincipal } from "aws-cdk-lib/aws-iam";
import type { Construct } from "constructs";

export interface GithubOidcStackProps extends StackProps {
  /** "ユーザー名/リポジトリ名" */
  githubRepo: string;
}

/**
 * GitHub Actions から AWS にデプロイするための仕組み（OIDC）。
 *
 * 昔は「アクセスキー」を GitHub の Secrets に保存していましたが、漏れると危険です。
 * OIDC では GitHub が発行する一時的な「身分証（トークン）」を AWS が確認し、
 * 指定したリポジトリの main ブランチからの実行だけにロールを貸し出します。キーの保存は不要です。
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
      description: `GitHub Actions (${props.githubRepo} の main) からの CDK デプロイ用`,
      maxSessionDuration: Duration.hours(1),
      assumedBy: new WebIdentityPrincipal(provider.oidcProviderArn, {
        StringEquals: { "token.actions.githubusercontent.com:aud": "sts.amazonaws.com" },
        // ここで「どのリポジトリの、どのブランチから」なら使えるかを絞る
        StringLike: { "token.actions.githubusercontent.com:sub": `repo:${props.githubRepo}:ref:refs/heads/main` },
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
