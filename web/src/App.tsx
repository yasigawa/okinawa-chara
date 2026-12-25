import { usePageTitle } from "./page-title.ts";
import { DetailPage } from "./pages/DetailPage.tsx";
import { EditPage } from "./pages/EditPage.tsx";
import { ListPage } from "./pages/ListPage.tsx";
import { LoginPage } from "./pages/LoginPage.tsx";
import { NewPage } from "./pages/NewPage.tsx";
import { useView, type View } from "./route.ts";
import { endSession, useIsAdmin } from "./session.ts";

export function App() {
  const view = useView();
  const isAdmin = useIsAdmin();
  return (
    <>
      <header className="site-header">
        <a className="logo" href="#/">
          <span className="logo-mark" aria-hidden="true" />
          <span>ちゅらキャラ図鑑</span>
        </a>
        {isAdmin && (
          <a className="button primary" href="#/new">
            ＋ キャラを投稿
          </a>
        )}
      </header>
      <main id="app" className="container">
        <CurrentPage view={view} />
      </main>
      <footer className="site-footer">
        <p>ここに載っているキャラクターはすべて架空です。TypeScript × AWS 学習用サイト</p>
        {isAdmin ? (
          <button className="link" type="button" onClick={endSession}>
            ログアウト
          </button>
        ) : (
          <a href="#/login">管理者ログイン</a>
        )}
      </footer>
    </>
  );
}

function CurrentPage({ view }: { view: View }) {
  // key を変えると、React は「別の画面」とみなして状態を最初から作り直します。
  // （これがないと、キャラ A から B に移ったときに A のコメントなどが残ってしまう）
  // switch で全部の種類を書かないと、最後の `never` の行で型エラーになる（書き忘れ防止）
  switch (view.name) {
    case "list":
      return <ListPage key={view.tag ?? ""} tag={view.tag} />;
    case "detail":
      return <DetailPage key={view.id} id={view.id} />;
    case "edit":
      return <EditPage key={view.id} id={view.id} />;
    case "new":
      return <NewPage />;
    case "login":
      return <LoginPage />;
    case "notFound":
      return <NotFoundPage />;
    default: {
      const unreachable: never = view;
      return unreachable;
    }
  }
}

function NotFoundPage() {
  usePageTitle();
  return (
    <>
      <p>ページが見つかりません。</p>
      <a href="#/">トップへ</a>
    </>
  );
}
