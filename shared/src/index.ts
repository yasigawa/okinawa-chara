// 画面（web）と API（api）の両方から使う「共通の型」と「入力チェック」。
// 同じ型を両側で使うので、API の形を変えると画面側でも型エラーになって気づけます。
export * from "./types.ts";
export * from "./validation.ts";
