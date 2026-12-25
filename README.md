# ちゅらキャラ図鑑 

沖縄の**架空キャラクター**を投稿して、タグで探して、いいね・コメントできるサイトです。
TypeScript と AWS を学ぶための教材として、画面・API・インフラ・CI/CD をすべて TypeScript で書いています。

```
ブラウザ ──▶ CloudFront ─┬─ /*         ─▶ S3（画面: HTML/JS/CSS）
                         ├─ /images/*  ─▶ S3（投稿画像）
                         └─ /api/*     ─▶ API Gateway ─▶ Lambda ─▶ DynamoDB
                                        └ 管理者のログインは Cognito

GitHub に push ─▶ GitHub Actions（型チェック・テスト・ビルド）─▶ CDK で AWS に自動デプロイ
```

## できること

- キャラの投稿（名前・ふりがな・地域・紹介文・タグ・画像）…**管理者だけ**
- キャラの編集・削除、コメントの削除 …**管理者だけ**
- タグで検索（`#シーサー` → シーサーのキャラ一覧）
- いいね（1ブラウザ1回、取り消し可）…一覧でも詳細でも
- コメント …一覧でも詳細でも

## フォルダ構成

| フォルダ | 中身 | 主な技術 |
|---|---|---|
| `shared/` | 画面と API で共通の**型**と**入力チェック** | TypeScript |
| `api/` | API 本体。Lambda で動く | Lambda, DynamoDB, S3, Cognito |
| `web/` | 画面（TypeScript で書いた React） | React, Vite |
| `infra/` | AWS の構成をコードで書いたもの | AWS CDK |
| `.github/workflows/` | 自動テスト・自動デプロイ | GitHub Actions |
| `docs/GUIDE.md` | **手順書（ここから読む）** | |

## よく使うコマンド

```bash
npm install          # 最初に1回
npm run dev          # ローカルで起動（AWS 不要）→ http://localhost:5173
npm run typecheck    # 型チェック
npm test             # テスト
npm run deploy       # ビルドして本番環境にデプロイ（AWS の準備が必要）
npm run deploy:stg   # ビルドして検証環境にデプロイ
```

手順の詳細は [docs/GUIDE.md](docs/GUIDE.md) を見てください。
