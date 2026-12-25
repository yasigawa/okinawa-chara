import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { CfnOutput, Duration, RemovalPolicy, Stack, type StackProps } from "aws-cdk-lib";
import { CfnStage, HttpApi, HttpMethod } from "aws-cdk-lib/aws-apigatewayv2";
import { HttpUserPoolAuthorizer } from "aws-cdk-lib/aws-apigatewayv2-authorizers";
import { HttpLambdaIntegration } from "aws-cdk-lib/aws-apigatewayv2-integrations";
import {
  AllowedMethods,
  CachePolicy,
  Distribution,
  OriginRequestPolicy,
  PriceClass,
  ResponseHeadersPolicy,
  ViewerProtocolPolicy,
} from "aws-cdk-lib/aws-cloudfront";
import { HttpOrigin, S3BucketOrigin } from "aws-cdk-lib/aws-cloudfront-origins";
import { UserPool } from "aws-cdk-lib/aws-cognito";
import { AttributeType, Billing, TableV2 } from "aws-cdk-lib/aws-dynamodb";
import { Architecture, Runtime } from "aws-cdk-lib/aws-lambda";
import { NodejsFunction, OutputFormat } from "aws-cdk-lib/aws-lambda-nodejs";
import { LogGroup, RetentionDays } from "aws-cdk-lib/aws-logs";
import { BlockPublicAccess, Bucket, HttpMethods } from "aws-cdk-lib/aws-s3";
import { BucketDeployment, Source } from "aws-cdk-lib/aws-s3-deployment";
import type { Construct } from "constructs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

/**
 * サイト全体の構成
 *
 *   ブラウザ ──▶ CloudFront ─┬─ /*         ─▶ S3（web: HTML/JS/CSS）
 *                            ├─ /images/*  ─▶ S3（images: 投稿画像）
 *                            └─ /api/*     ─▶ API Gateway ─▶ Lambda ─▶ DynamoDB
 *
 * 入口を CloudFront 1つにまとめると、画面と API が同じドメインになり CORS 設定が要りません。
 */
export interface SiteStackProps extends StackProps {
  /** どの環境か。画面や API の説明に入れて、コンソールで見分けやすくします */
  stage: "stg" | "prod";
}

export class SiteStack extends Stack {
  constructor(scope: Construct, id: string, props: SiteStackProps) {
    const isProd = props.stage === "prod";
    // 本番は「スタックの削除保護」もオン。間違えて cdk destroy しても AWS が拒否します
    super(scope, id, { ...props, terminationProtection: isProd });
    const label = isProd ? "" : `【${props.stage}】`;

    // 作り直せるもの（画面のファイル・ログ）は、スタックを消したら一緒に消す
    const removalPolicy = RemovalPolicy.DESTROY;
    // 作り直せないもの（投稿データ・画像）は、本番ではスタックを消しても残す。検証では消す
    const dataRemovalPolicy = isProd ? RemovalPolicy.RETAIN : RemovalPolicy.DESTROY;
    // 全テーブル共通の保護設定
    const tableProtection = {
      removalPolicy: dataRemovalPolicy,
      deletionProtection: isProd, // テーブルの削除を AWS が拒否する
      // 直近35日間の好きな時点のデータを、新しいテーブルとして復元できる（ポイントインタイムリカバリ）
      pointInTimeRecoverySpecification: { pointInTimeRecoveryEnabled: isProd },
    };

    // ================= DynamoDB（データベース） =================
    const characters = new TableV2(this, "Characters", {
      partitionKey: { name: "id", type: AttributeType.STRING },
      billing: Billing.onDemand(), // 使った分だけ課金。アクセスが少なければほぼ0円
      ...tableProtection,
      globalSecondaryIndexes: [
        {
          indexName: "byCreatedAt",
          partitionKey: { name: "feed", type: AttributeType.STRING },
          sortKey: { name: "createdAt", type: AttributeType.STRING },
        },
      ],
    });
    const tags = new TableV2(this, "Tags", {
      partitionKey: { name: "tag", type: AttributeType.STRING },
      sortKey: { name: "sk", type: AttributeType.STRING },
      billing: Billing.onDemand(),
      ...tableProtection,
    });
    const likes = new TableV2(this, "Likes", {
      partitionKey: { name: "characterId", type: AttributeType.STRING },
      sortKey: { name: "clientId", type: AttributeType.STRING },
      billing: Billing.onDemand(),
      ...tableProtection,
    });
    const comments = new TableV2(this, "Comments", {
      partitionKey: { name: "characterId", type: AttributeType.STRING },
      sortKey: { name: "sk", type: AttributeType.STRING },
      billing: Billing.onDemand(),
      ...tableProtection,
    });

    // ================= S3（ファイル置き場） =================
    // どちらも「非公開」。CloudFront 経由でだけ読めるようにします（OAC）。
    const webBucket = new Bucket(this, "WebBucket", {
      blockPublicAccess: BlockPublicAccess.BLOCK_ALL,
      enforceSSL: true,
      removalPolicy,
      autoDeleteObjects: true,
    });
    const imagesBucket = new Bucket(this, "ImagesBucket", {
      blockPublicAccess: BlockPublicAccess.BLOCK_ALL,
      enforceSSL: true,
      removalPolicy: dataRemovalPolicy,
      autoDeleteObjects: !isProd,
      // 本番では、消したり上書きしたりした画像も30日間は元に戻せるようにする（バージョニング）
      versioned: isProd,
      lifecycleRules: isProd ? [{ noncurrentVersionExpiration: Duration.days(30) }] : [],
      // ブラウザから署名付き POST で直接アップロードするための CORS 設定
      cors: [{ allowedMethods: [HttpMethods.POST], allowedOrigins: ["*"], allowedHeaders: ["*"] }],
    });

    // ================= Cognito（管理者のログイン） =================
    // 自分では登録できないユーザー一覧。ここに登録した人＝管理者（登録のしかたは docs/GUIDE.md）
    const adminPool = new UserPool(this, "AdminPool", {
      selfSignUpEnabled: false, // ★ true にすると、誰でも管理者になれてしまう
      signInAliases: { email: true },
      passwordPolicy: {
        minLength: 12,
        requireLowercase: true,
        requireDigits: true,
        requireUppercase: false,
        requireSymbols: false,
      },
      removalPolicy, // 消えても登録し直せばよいので、データ扱いにはしない
    });
    const adminClient = adminPool.addClient("Web", {
      authFlows: { userPassword: true },
      disableOAuth: true,
      preventUserExistenceErrors: true, // 登録済みのメールアドレスかどうかを、エラーから探られないようにする
      accessTokenValidity: Duration.hours(8),
    });

    // ================= Lambda（API の処理） =================
    // NodejsFunction は TypeScript を esbuild で自動的に JavaScript に変換・まとめてくれます
    const apiFunction = new NodejsFunction(this, "ApiFunction", {
      entry: join(ROOT, "api", "src", "lambda.ts"),
      handler: "handler",
      runtime: Runtime.NODEJS_24_X,
      architecture: Architecture.ARM_64, // Graviton。x86 より少し安い
      memorySize: 256,
      timeout: Duration.seconds(10),
      projectRoot: ROOT,
      depsLockFilePath: join(ROOT, "package-lock.json"),
      bundling: {
        format: OutputFormat.ESM,
        target: "node24",
        minify: true,
        sourceMap: true,
        // AWS SDK v3 は Lambda の実行環境に最初から入っているので、まとめる対象から外す
        externalModules: ["@aws-sdk/*"],
      },
      environment: {
        CHARACTERS_TABLE: characters.tableName,
        TAGS_TABLE: tags.tableName,
        LIKES_TABLE: likes.tableName,
        COMMENTS_TABLE: comments.tableName,
        IMAGES_BUCKET: imagesBucket.bucketName,
        USER_POOL_CLIENT_ID: adminClient.userPoolClientId,
        NODE_OPTIONS: "--enable-source-maps",
      },
      logGroup: new LogGroup(this, "ApiLogs", { retention: RetentionDays.ONE_MONTH, removalPolicy }),
    });

    // 「最小権限」: この Lambda に必要な操作だけを許可する（IAM ポリシーは CDK が自動で作る）
    for (const table of [characters, tags, likes, comments]) table.grantReadWriteData(apiFunction);
    imagesBucket.grantPut(apiFunction);
    imagesBucket.grantDelete(apiFunction);

    // ================= API Gateway（HTTP API） =================
    const apiIntegration = new HttpLambdaIntegration("ApiIntegration", apiFunction);
    const httpApi = new HttpApi(this, "Api", {
      description: `ちゅらキャラ図鑑 API${label}`,
      defaultIntegration: apiIntegration, // 下の adminRoutes 以外は、誰でも呼べる
    });
    // 管理者だけの経路。正しいトークンがないリクエストは、Lambda に届く前に API Gateway が 401 で断る。
    // api/src/app.ts の `admin: true` と同じ経路を書く
    const adminRoutes: [string, HttpMethod[]][] = [
      ["/api/characters", [HttpMethod.POST]],
      ["/api/characters/{id}", [HttpMethod.PUT, HttpMethod.DELETE]],
      ["/api/characters/{id}/comments/{commentId}", [HttpMethod.DELETE]],
      ["/api/uploads", [HttpMethod.POST]],
    ];
    const authorizer = new HttpUserPoolAuthorizer("AdminAuthorizer", adminPool, { userPoolClients: [adminClient] });
    for (const [path, methods] of adminRoutes) {
      httpApi.addRoutes({ path, methods, integration: apiIntegration, authorizer });
    }
    // 「エスケープハッチ」: L2 で設定できない項目は、元の CloudFormation リソース（L1）を直接いじる。
    // 秒間リクエスト数に上限を付けて、いたずらや無限ループで料金が膨らむのを防ぎます。
    const stage = httpApi.defaultStage?.node.defaultChild as CfnStage;
    stage.defaultRouteSettings = { throttlingRateLimit: 20, throttlingBurstLimit: 40 };

    // ================= CloudFront（配信の入口） =================
    const webDist = join(ROOT, "web", "dist");
    if (!existsSync(join(webDist, "index.html"))) {
      throw new Error("web/dist がありません。先にルートで `npm run build` を実行してください。");
    }

    const distribution = new Distribution(this, "Site", {
      comment: `ちゅらキャラ図鑑${label}`,
      defaultRootObject: "index.html",
      priceClass: PriceClass.PRICE_CLASS_200, // 日本を含む地域。全世界より少し安い
      defaultBehavior: {
        origin: S3BucketOrigin.withOriginAccessControl(webBucket),
        viewerProtocolPolicy: ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
        cachePolicy: CachePolicy.CACHING_OPTIMIZED,
        responseHeadersPolicy: ResponseHeadersPolicy.SECURITY_HEADERS,
      },
      additionalBehaviors: {
        "/api/*": {
          origin: new HttpOrigin(`${httpApi.apiId}.execute-api.${this.region}.amazonaws.com`),
          viewerProtocolPolicy: ViewerProtocolPolicy.HTTPS_ONLY,
          allowedMethods: AllowedMethods.ALLOW_ALL,
          cachePolicy: CachePolicy.CACHING_DISABLED, // API の結果はキャッシュしない
          originRequestPolicy: OriginRequestPolicy.ALL_VIEWER_EXCEPT_HOST_HEADER,
        },
        "/images/*": {
          origin: S3BucketOrigin.withOriginAccessControl(imagesBucket),
          viewerProtocolPolicy: ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
          cachePolicy: CachePolicy.CACHING_OPTIMIZED,
          responseHeadersPolicy: ResponseHeadersPolicy.SECURITY_HEADERS,
        },
      },
    });

    // web/dist の中身を S3 にアップロードし、CloudFront のキャッシュを消す
    new BucketDeployment(this, "DeployWeb", {
      sources: [Source.asset(webDist)],
      destinationBucket: webBucket,
      distribution,
      distributionPaths: ["/*"],
    });

    // ================= 出力（デプロイ後に表示される） =================
    new CfnOutput(this, "SiteUrl", { value: `https://${distribution.distributionDomainName}` });
    new CfnOutput(this, "AdminPoolId", { value: adminPool.userPoolId, description: "管理者を登録するときに使う" });
    new CfnOutput(this, "ApiDirectUrl", { value: httpApi.apiEndpoint, description: "デバッグ用（普段は SiteUrl/api を使う）" });
  }
}
