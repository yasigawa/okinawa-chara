# 手順書: TypeScript × AWS で「ちゅらキャラ図鑑」を公開する

全体は7ステップです。**ステップ1〜2は AWS なしで進められる**ので、まずは手元で動かして TypeScript に慣れてください。

| ステップ | やること | 目安 |
|---|---|---|
| 0 | 道具をそろえる | 30分 |
| 1 | ローカルで動かす・TypeScript を触る | 1〜2時間 |
| 2 | GitHub に上げる（CI が動く） | 30分 |
| 3 | AWS の準備（安全設定・予算アラート・ログイン） | 30分 |
| 4 | 手元から AWS にデプロイ | 30分 |
| 5 | GitHub Actions から自動デプロイ（CD） | 30分 |
| 6 | AWS の中を見て回る | 好きなだけ |
| 7 | 片付け・次の一歩 | |

---

## 0. 道具をそろえる

| 道具 | 確認コマンド | 入手先 |
|---|---|---|
| Node.js 24（LTS） | `node -v` → v24.x | https://nodejs.org/ |
| Git | `git --version` | https://git-scm.com/ |
| GitHub アカウント | | https://github.com/ |
| AWS CLI v2（2.32.0 以上） | `aws --version` | https://docs.aws.amazon.com/cli/latest/userguide/getting-started-install.html |
| VS Code（おすすめ） | | https://code.visualstudio.com/ |

> VS Code は TypeScript の型エラーを赤線で教えてくれます。変数にマウスを乗せると型が見えるので、学習にとても便利です。

---

## 1. ローカルで動かす

```bash
cd okinawa-chara
npm install
npm run dev
```

ブラウザで http://localhost:5173 を開くと、サンプルのキャラが3体表示されます。
いいね・コメント・タグ検索を試してみてください（データはメモリ上なので、止めると消えます）。
投稿・編集・削除は管理者だけができます。画面下の「管理者ログイン」から、次のローカル専用ユーザーで入れます。

- メールアドレス: `admin@example.com`
- パスワード: `local-admin`

裏では2つのサーバーが動いています。

- `web`（Vite, ポート5173）… 画面。`/api` へのアクセスを api に転送
- `api`（ポート8787）… `api/src/local-server.ts`。本番の Lambda と**同じ API 本体（`app.ts`）**を呼んでいる

### 読む順番（TypeScript の学習ポイント）

| 順番 | ファイル | ここで学べること |
|---|---|---|
| 1 | `shared/src/types.ts` | `interface`、`as const` とユニオン型、ジェネリクス `Page<T>` |
| 2 | `shared/src/validation.ts` | `unknown` を安全に扱う、型ガード `v is Area`、`Result<T>`（判別可能なユニオン） |
| 3 | `api/src/repository.ts` | `interface` で「約束」だけ決める。`Omit<>` などのユーティリティ型 |
| 4 | `api/src/memory-repository.ts` | `implements` でインターフェースを実装する |
| 5 | `api/src/app.ts` | 依存性の注入（`Deps`）、`class extends Error`、`satisfies` |
| 6 | `web/src/api.ts` | `fetch` を包んだ `request<T>()` |
| 7 | `web/src/App.tsx`・`route.ts` | React の入口。`switch` と `never` で「書き忘れ」を型エラーにする |
| 8 | `web/src/components/LikeButton.tsx` | React の基本。`useState` で状態を持ち、変わると画面が自動で更新される |
| 9 | `web/src/pages/DetailPage.tsx` | `useEffect` で API から読み込み、部品（コンポーネント）を組み合わせて画面を作る |
| 10 | `web/src/App.test.tsx` | 画面のテスト。API を偽物に差し替えて「押したらどうなるか」を確かめる |
| 11 | `api/src/dynamo-repository.ts` | DynamoDB の読み書き（ステップ4以降に読むと分かりやすい） |

### 練習: わざと壊してみる

型の便利さは「間違えたときにすぐ教えてくれる」ことです。試してみてください。

1. `shared/src/types.ts` の `Character` の `likeCount` を `likes` に名前変更 → `npm run typecheck`
   → API と画面の**両方**でエラーが出ます（共通の型を使っている効果）。
2. `AREAS` に `"久米島"` を足す → 投稿フォームの選択肢に自動で増えます。
3. `web/src/route.ts` の `View` に `| { name: "about" }` を足す → `web/src/App.tsx` の `switch` の `never` の行でエラーになります。

確認できたら元に戻しましょう（`git checkout .` でも戻せます。ステップ2の後なら）。

```bash
npm run typecheck   # 型チェック（tsc）
npm test            # テスト（vitest）。api/test/app.test.ts と shared/src/validation.test.ts
```

---

## 2. GitHub に上げる

1. GitHub で新しいリポジトリを作る（名前は `okinawa-chara` など）
   - **Public** にすると GitHub Actions が無料・無制限です。Private でも無料枠内で収まります。
   - 「Add a README」などのチェックは**付けない**（空のリポジトリにする）
2. 手元で:

```bash
cd okinawa-chara
git init
git add .
git commit -m "最初のコミット"
git branch -M main
git remote add origin https://github.com/<あなたのユーザー名>/okinawa-chara.git
git push -u origin main
```

3. GitHub のリポジトリの **Actions** タブを開くと「CI/CD」が動いています。
   - `型チェック・テスト・ビルド` が緑になれば CI 成功 🎉
   - `AWS にデプロイ` はまだ **スキップ**されます（ステップ5で有効になります）

> **CI（継続的インテグレーション）**: push のたびに自動で型チェック・テストを走らせ、壊れたコードに早く気づく仕組み。
> **CD（継続的デリバリー）**: テストが通ったら自動で本番に反映する仕組み。
> 設定は `.github/workflows/ci-cd.yml` に書いてあります。

---

## 3. AWS の準備

### 3-1. 安全設定（必ず）

1. ルートユーザー（メールアドレスでログインするユーザー）に **MFA（多要素認証）** を設定する
   - コンソール右上のアカウント名 → 「セキュリティ認証情報」→ MFA を割り当て
2. ルートユーザーの**アクセスキーは作らない**
3. 普段使い用の **IAM ユーザー**を作る（おすすめ）
   - IAM → ユーザー → ユーザーの作成 → 「コンソールへのアクセスを提供」にチェック
   - 権限: `AdministratorAccess`（学習用。慣れたら絞る）
   - このユーザーにも MFA を設定

### 3-2. 予算アラート（必ず）

想定外の課金に早く気づくための設定です。

- コンソールで **Billing and Cost Management → 予算（Budgets）→ 予算を作成**
- テンプレート「月次コスト予算」、金額は例えば **5 USD**、通知先に自分のメールアドレス

> 2025年7月以降に作ったアカウントの「無料プラン」は、作成から6か月かクレジットを使い切るかの早いほうで終わります。
> 作成日を確認しておき、続けるなら期限前に有料プランへ切り替えてください（このサイトの規模なら月数十円〜数百円程度です）。

### 3-3. ターミナルから AWS にログイン

アクセスキーを作らずに、コンソールのログインをそのまま CLI で使えます。

```bash
aws login
# ブラウザが開くので、3-1 で作った IAM ユーザーでログイン
# リージョンを聞かれたら ap-northeast-1（東京）

aws sts get-caller-identity   # 自分のアカウント ID が表示されれば OK
```

> うまくいかない場合や古い CLI の場合は、IAM Identity Center + `aws configure sso` でも同じことができます。

---

## 4. 手元から AWS にデプロイ

### 4-1. CDK の初期設定（アカウント・リージョンごとに最初の1回だけ）

```bash
cd okinawa-chara
npm run build   # CDK は web/dist を必要とするので先にビルド
npx --workspace infra cdk bootstrap aws://<アカウントID>/ap-northeast-1
```

`CDKToolkit` というスタックが作られます（CDK がファイルを置く S3 バケットやデプロイ用のロール）。

### 4-2. デプロイ

```bash
npm run deploy
```

1. `web/` がビルドされて `web/dist` ができる
2. CDK が `infra/lib/site-stack.ts` を読んで CloudFormation テンプレートを作る
3. 作られる IAM 権限の一覧が表示されて「Do you wish to deploy these changes (y/n)?」→ `y`
4. 5〜10分ほど待つ（CloudFront の作成に時間がかかります）

最後にこう表示されます。

```
Outputs:
OkinawaCharaStack.SiteUrl = https://dxxxxxxxxxxxx.cloudfront.net
```

この URL を開けば公開完了です 🎉 スマホからも見られます。

### 4-3. 管理者を登録する（環境ごとに1回）

投稿できるのは管理者だけです。最初は誰も登録されていないので、自分を登録します。
検証と本番ではユーザーも別なので、**それぞれで**行ってください。

1. ユーザープールの ID を調べる（検証は `OkinawaCharaStack-stg`、本番は `OkinawaCharaStack`）

```bash
aws cloudformation describe-stacks --stack-name OkinawaCharaStack-stg --query "Stacks[0].Outputs[?OutputKey=='AdminPoolId'].OutputValue" --output text
```

2. 自分のメールアドレスを登録する（仮パスワードがメールで届きます）

```bash
aws cognito-idp admin-create-user --user-pool-id <1のID> --username <メールアドレス> --user-attributes Name=email,Value=<メールアドレス> Name=email_verified,Value=true --desired-delivery-mediums EMAIL
```

3. サイトの一番下の「管理者ログイン」を開き、仮パスワードでログインする。続けて新しいパスワードを決める

> 仮パスワードの期限は7日です。切れたら 2 のコマンドの最後に `--message-action RESEND` を付けて送り直します。
> パスワードを忘れたら `aws cognito-idp admin-set-user-password --user-pool-id <ID> --username <メールアドレス> --password <仮パスワード>` で仮パスワードを付け直してください。
> 管理者をやめさせるときは `aws cognito-idp admin-delete-user --user-pool-id <ID> --username <メールアドレス>` です。ただし、ログイン中の人は最長8時間そのまま使えます。

> **CDK って何？** AWS の構成（S3・Lambda・DynamoDB など）を TypeScript で書くと、CloudFormation という AWS の設定ファイルに変換して、まとめて作ってくれる道具です。
> 画面でポチポチ作るのと違い、何を作ったかがコードに残り、消すのも作り直すのも1コマンドです。
>
> デプロイ前に差分を見たいときは `npm run diff --workspace infra`。

---

## 5. GitHub Actions から自動デプロイ（CD）

push するたびに自動でデプロイされるようにします。環境は2つあります。

| ブランチ | デプロイ先 | スタック名 |
|---|---|---|
| `develop` | 検証環境 | `OkinawaCharaStack-stg` |
| `main` | 本番環境 | `OkinawaCharaStack` |
| それ以外・プルリクエスト | デプロイしない（チェックだけ） | — |

アクセスキーは使わず、**OIDC** という仕組みで「このリポジトリの main・develop ブランチからの実行だけ」に AWS の権限を貸します。

> 検証と本番は CloudFront・S3・DynamoDB がすべて別物です（URL もデータも別）。そのぶん AWS の料金も約2倍になります。
> 検証環境を使わない期間は `npm run destroy:stg --workspace infra` で消しておけます（develop に push すればまた作られます）。

### 5-1. リポジトリ名を設定

`infra/cdk.json` の `githubRepo` を自分のリポジトリに書き換えます。

```json
"githubRepo": "あなたのユーザー名/okinawa-chara",
```

### 5-2. GitHub 用のロールを作る（最初の1回だけ）

```bash
npm run deploy:oidc --workspace infra
```

最後に表示される `GithubOidcStack.DeployRoleArn = arn:aws:iam::123456789012:role/okinawa-chara-github-deploy` をコピーします。

> 「GitHub の OIDC プロバイダーが既に存在する」というエラーが出たら、以前に別の用途で作ったものがあります。
> `infra/lib/github-oidc-stack.ts` の `new OidcProviderNative(...)` を
> `OidcProviderNative.fromOidcProviderArn(this, "GitHubProvider", "arn:aws:iam::<アカウントID>:oidc-provider/token.actions.githubusercontent.com")` に置き換えてください。

### 5-3. GitHub に登録

リポジトリの **Settings → Secrets and variables → Actions → Variables タブ → New repository variable**

| Name | Value |
|---|---|
| `AWS_ROLE_ARN` | 5-2 でコピーした ARN |
| `AWS_REGION` | `ap-northeast-1`（省略可） |

> ARN は秘密情報ではないので Variables で OK です（キーやパスワードは Secrets に入れます）。

### 5-4. 試す

`web/src/pages/ListPage.tsx` のキャッチコピーを変えてコミット & push してみましょう。

```bash
git add . && git commit -m "キャッチコピーを変更" && git push
```

Actions タブで `型チェック・テスト・ビルド` → `AWS にデプロイ` の順に進み、数分後にサイトに反映されます。

### おすすめの開発の流れ

```bash
git switch develop
git switch -c feature/xxx      # develop からブランチを切る
# ...変更...
git push -u origin feature/xxx # GitHub で develop 向けのプルリクエストを作る → CI だけ動く
# CI が緑なら develop にマージ → 検証環境に自動デプロイ → 検証環境の URL で動作確認
# 問題なければ develop → main のプルリクエストを作ってマージ → 本番環境に自動デプロイ
```

> develop ブランチは最初に1回だけ作ります: `git switch -c develop` → `git push -u origin develop`
> GitHub の Settings → General → Default branch を `develop` にしておくと、プルリクエストの向き先を毎回選ばずに済みます。

---

## 6. AWS の中を見て回る

コンソール右上のリージョンが **東京（ap-northeast-1）** になっていることを確認してから見てください。

| サービス | 見るところ |
|---|---|
| CloudFormation | `OkinawaCharaStack` → 「リソース」タブ。CDK が作ったもの全部 |
| DynamoDB | テーブル → 項目を探索。投稿すると `Characters`・`Tags` に行が増える |
| Cognito | ユーザープール → ユーザー。管理者の一覧 |
| Lambda | `ApiFunction` → モニタリング。呼ばれた回数・時間 |
| CloudWatch Logs | Lambda のログ。エラーのときはまずここ（`console.error` の出力） |
| S3 | `WebBucket`（画面）、`ImagesBucket`（投稿画像） |
| CloudFront | ビヘイビアタブ。`/api/*`・`/images/*`・その他 の振り分け |
| API Gateway | `Api` → スロットリング（秒間20リクエストの上限）、Authorization（管理者だけの経路） |
| Billing | 「請求書」と「Cost Explorer」で今月の料金 |

### DynamoDB の設計

DynamoDB は「どう検索するか」を先に決めてからテーブルを作ります。

| 検索したいこと | 使うテーブル・キー |
|---|---|
| 新しい順に全部 | `Characters` の GSI `byCreatedAt`（feed="ALL" / createdAt） |
| タグで探す | `Tags`（tag / createdAt#id）→ id で `Characters` を BatchGet |
| いいね済みか | `Likes`（characterId / clientId） |
| コメント一覧 | `Comments`（characterId / createdAt#id） |

いいね・コメントは「明細の追加」と「件数の +1」を**トランザクション**で同時に行っています（`dynamo-repository.ts`）。

> `feed="ALL"` に全件を集める方法は、投稿が数万件規模になるまでは問題ありません。もっと大きくするなら月ごとに分けるなどの工夫をします。

---

## 7. 片付け・次の一歩

### 料金の目安

学習で使う程度のアクセスなら、DynamoDB・Lambda・API Gateway・S3・CloudFront はほぼ0円〜数十円/月です。
API Gateway のスロットリング（秒間20リクエスト）で、いたずらによる急な課金も抑えています。

### 全部消すとき

```bash
npm run destroy:stg --workspace infra   # 検証環境（データ・画像も消えます）
npx --workspace infra cdk destroy GithubOidcStack
```

**本番環境は、間違えて消さないように保護してあります。**

| 守るもの | 設定 |
|---|---|
| スタック | 削除保護。`npm run destroy --workspace infra` は拒否されます |
| 投稿データ（DynamoDB） | テーブルの削除保護 ＋ 直近35日間の好きな時点に復元できる（PITR） |
| 画像（S3） | スタックを消しても残る ＋ 消した画像も30日間は戻せる |

本当に本番も消すときは、次の順に行います。

1. CloudFormation の画面で `OkinawaCharaStack` の「削除保護」を無効にする
2. `npm run destroy --workspace infra` を実行する（テーブル4つと画像バケットは残ります）
3. 残ったテーブルの「削除保護」をオフにして削除し、画像バケットを空にして削除する（**ここで消したデータは戻せません**）

`CDKToolkit` スタック（bootstrap）は残ります。不要なら CloudFormation の画面から削除し、残った `cdk-...-assets-...` バケットも削除してください。

### 公開するときの注意

投稿・画像アップロード・編集・削除は管理者だけに限っています。いいねとコメントは誰でもできます。
困ったコメントは、管理者でログインすると詳細画面から消せます。

制限は2か所で確かめています。API Gateway（トークンが本物か）と、`api/src/app.ts` の `admin: true`（その経路が管理者用か）です。
画面のボタンを隠すだけでは、API を直接呼ばれたときに防げません。

### 次の一歩（難易度順）

1. **画面を育てる**: 並び替え（いいね順）、地域で絞り込み、自分の投稿だけ表示
2. **テストを増やす**: `api/test/app.test.ts` を真似して、コメントのページ送りのテストを書く
3. **ログインを広げる**: 今は管理者だけ。一般の人もログインして投稿できるようにする（承認してから公開、など）
4. **独自ドメイン**: Route 53 でドメインを取り、ACM（us-east-1）で証明書を作って CloudFront に設定
5. **画像のサムネイル**: S3 に画像が置かれたら Lambda で縮小（S3 イベント通知）
6. **通報ボタン**: 困ったコメントを見た人が知らせられるように
7. **ステージング環境**: CDK のスタックを `dev` / `prod` で分け、プルリクエストごとに確認環境を作る

---

## 困ったとき

| 症状 | 原因と対処 |
|---|---|
| `npm run dev` で `EADDRINUSE` | ポート5173/8787が使用中。別のターミナルで動いているものを止める |
| `web/dist がありません` | 先に `npm run build`（`npm run deploy` なら自動） |
| `cdk deploy` で `This stack uses assets... bootstrap` | ステップ4-1 の bootstrap をしていない／リージョン違い |
| CDK で認証エラー | `aws login` し直す。`aws sts get-caller-identity` で確認 |
| Actions で `Not authorized to perform sts:AssumeRoleWithWebIdentity` | `cdk.json` の `githubRepo` の綴り、main・develop ブランチからの実行か、`AWS_ROLE_ARN` を確認。develop 追加前に GithubOidcStack を作った場合は `npm run deploy:oidc --workspace infra` をやり直す。実際に届いた値は CloudTrail の `AssumeRoleWithWebIdentity` イベントの userName（`repo:…:ref:…`）で確認できる |
| サイトが古いまま | CloudFront のキャッシュ。ブラウザで強制再読み込み（数分で反映） |
| API が 500 エラー | CloudWatch Logs の `ApiFunction` のログを見る |
| 管理者ログインで「違います」と出る | その環境（検証／本番）に登録したか確認（4-3）。間違いが続くと、しばらくログインできなくなります |
| 画像アップロード失敗 | 4MB 以下の PNG/JPEG/WebP か確認（上限は `shared/src/types.ts` の `MAX_IMAGE_MB`） |
