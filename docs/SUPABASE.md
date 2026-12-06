# SUPABASE — アカウント同期の設定手順

Lattice のアカウント同期は Supabase（認証＋Postgres）を使います。
環境変数が未設定のビルドでは同期は無効で、従来通り端末内保存のみで動作します。

## 仕組み

- ユーザーごとに `snapshots` テーブルへ1件、アプリ全体のスナップショット（JSON）を保存します。
- `revision` の照合付き更新（楽観ロック）で、他端末の更新を検出します。
- ローカルとサーバーの両方に未同期の変更がある場合は競合ダイアログを表示し、
  ユーザーが採用する側を選びます。自動で上書きはしません。
- ログインしない場合・未設定の場合は、データは端末内（ブラウザの localStorage /
  Windows版の SQLite）にのみ保存されます。

## 開発者の設定手順

### 1. Supabase プロジェクトを作成

1. https://supabase.com でアカウントを作成し、新規プロジェクトを作成します（無料枠で可）。
2. プロジェクトの **Settings → API** で以下を控えます。
   - Project URL（`https://xxxx.supabase.co`）
   - anon public key

> anon key はブラウザに埋め込んで公開してよいキーです。ただし後述の RLS（行単位
> セキュリティ）が必須です。RLS が無いと、anon key を知る誰でも全ユーザーの
> データを読めてしまいます。service_role key は絶対に埋め込まないでください。

### 2. テーブルと RLS ポリシーを作成

Supabase ダッシュボードの **SQL Editor** で以下を実行します。

```sql
create table public.snapshots (
  user_id uuid primary key references auth.users (id) on delete cascade,
  revision bigint not null default 1,
  payload jsonb not null,
  updated_at timestamptz not null default now()
);

alter table public.snapshots enable row level security;

create policy "users can read own snapshot"
  on public.snapshots for select
  using (auth.uid() = user_id);

create policy "users can insert own snapshot"
  on public.snapshots for insert
  with check (auth.uid() = user_id);

create policy "users can update own snapshot"
  on public.snapshots for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);
```

削除ポリシーは不要です（アプリは行を削除しません。アカウント削除時は
`on delete cascade` で一緒に消えます）。

### 3. 認証の設定

**Authentication → Providers** で Email が有効になっていることを確認します。

- メール確認（Confirm email）を有効にすると、新規登録後に確認メールの
  リンクを開く必要があります。アプリ側はその旨を表示します。
- パスワードリセットのリンク先は、アプリを開いている URL に戻ります。
  **Authentication → URL Configuration** の Site URL と Redirect URLs に
  公開サイトの URL（例: `https://khart-dev.github.io/TaskManager/app/`）を
  登録してください。

### 4. 環境変数の設定

アプリはビルド時に次の環境変数を読みます。

| 変数 | 内容 |
| --- | --- |
| `VITE_SUPABASE_URL` | Project URL |
| `VITE_SUPABASE_ANON_KEY` | anon public key |

- **GitHub Pages（ブラウザ版）**: リポジトリの **Settings → Secrets and
  variables → Actions → Variables** に上記2つを登録し、Pages ワークフローの
  ビルドステップで `env:` として渡します。
- **Windows版**: ビルドする環境で同じ環境変数を設定してから
  `npm run tauri build` を実行します（ビルド成果物に埋め込まれます）。
  接続先を変更する場合は、`src-tauri/tauri.conf.json` の `csp` と `devCsp` にある
  `connect-src` の Supabase オリジンを新しい HTTPS オリジンに変更してください。
- **ローカル開発**: `.env.local` に記載します（コミットしないでください）。

未設定のままビルドした場合は、設定画面に「同期は未設定です」と表示され、
従来通りローカル保存のみで動作します。

## プライバシーについて

- ログインして同期を有効にした場合、タスク・プロジェクト・ドキュメント・
  添付ファイル（base64）を含むスナップショット全体が Supabase 上の
  データベースに保存されます。
- RLS により、読み書きできるのは本人の行のみです。
- ログインしない場合は、データが外部に送信されることはありません。
