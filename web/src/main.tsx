import "./style.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";

const root = document.querySelector("#root");
if (!root) throw new Error("#root が見つかりません");

// StrictMode は開発中だけ働くチェック役。わざと2回描画して、書き方の間違いを見つけやすくします。
// （そのため npm run dev のときは API も2回呼ばれます。公開したサイトでは1回です）
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
