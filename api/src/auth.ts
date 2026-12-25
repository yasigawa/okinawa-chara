import { randomUUID } from "node:crypto";
import {
  CognitoIdentityProviderClient,
  InitiateAuthCommand,
  InvalidPasswordException,
  NotAuthorizedException,
  RespondToAuthChallengeCommand,
  TooManyRequestsException,
  UserNotFoundException,
  type AuthenticationResultType,
} from "@aws-sdk/client-cognito-identity-provider";
import type { LoginInput, LoginResult } from "@chara/shared";

/** ログインできなかった理由。app.ts が画面向けのエラーに変えます。 */
export type LoginFailure = { status: "wrongCredentials" | "weakPassword" | "tooManyRequests" };

/** 管理者ログインの約束ごと。本番は Cognito、ローカルとテストは決め打ちのユーザー。 */
export interface Auth {
  login(input: LoginInput): Promise<LoginResult | LoginFailure>;
}

/**
 * Amazon Cognito でログインする。パスワードの保管と照合は Cognito の仕事で、こちらには保存しません。
 * 受け取ったトークンを後のリクエストに付けると、API Gateway（JWT オーソライザー）が本物か確かめます。
 */
export class CognitoAuth implements Auth {
  constructor(
    private readonly clientId: string,
    private readonly cognito: CognitoIdentityProviderClient = new CognitoIdentityProviderClient({}),
  ) {}

  async login({ email, password, newPassword }: LoginInput): Promise<LoginResult | LoginFailure> {
    try {
      const res = await this.cognito.send(
        new InitiateAuthCommand({
          ClientId: this.clientId,
          AuthFlow: "USER_PASSWORD_AUTH",
          AuthParameters: { USERNAME: email, PASSWORD: password },
        }),
      );
      if (res.ChallengeName !== "NEW_PASSWORD_REQUIRED") return toResult(res.AuthenticationResult);

      // 仮パスワードでの最初のログイン。本人が決めた新しいパスワードに変えてもらう
      if (!newPassword) return { status: "newPasswordRequired" };
      const changed = await this.cognito.send(
        new RespondToAuthChallengeCommand({
          ClientId: this.clientId,
          ChallengeName: "NEW_PASSWORD_REQUIRED",
          Session: res.Session,
          ChallengeResponses: {
            USERNAME: res.ChallengeParameters?.USER_ID_FOR_SRP ?? email,
            NEW_PASSWORD: newPassword,
          },
        }),
      );
      return toResult(changed.AuthenticationResult);
    } catch (err) {
      if (err instanceof NotAuthorizedException || err instanceof UserNotFoundException) return { status: "wrongCredentials" };
      if (err instanceof InvalidPasswordException) return { status: "weakPassword" };
      if (err instanceof TooManyRequestsException) return { status: "tooManyRequests" };
      throw err;
    }
  }
}

function toResult(auth: AuthenticationResultType | undefined): LoginResult {
  if (!auth?.AccessToken) throw new Error("Cognito からトークンが返りませんでした");
  return { status: "ok", token: auth.AccessToken, expiresIn: auth.ExpiresIn ?? 3600 };
}

/** ローカル開発とテスト用。AWS では使いません。 */
export class LocalAuth implements Auth {
  static readonly EMAIL = "admin@example.com";
  static readonly PASSWORD = "local-admin";
  private readonly tokens = new Set<string>();

  async login({ email, password }: LoginInput): Promise<LoginResult | LoginFailure> {
    if (email !== LocalAuth.EMAIL || password !== LocalAuth.PASSWORD) return { status: "wrongCredentials" };
    const token = randomUUID();
    this.tokens.add(token);
    return { status: "ok", token, expiresIn: 3600 };
  }

  /** Authorization ヘッダーを確かめる（本番では API Gateway の仕事） */
  isAdmin(authorization: string | undefined): boolean {
    return this.tokens.has(authorization?.replace(/^Bearer /, "") ?? "");
  }
}
