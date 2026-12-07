# CHANGELOG

## Unreleased

## 0.1.2

- Windows 版に署名検証付きのアプリ内アップデートを追加。

- Windows 版のカンバンで、カードのステータス間移動と並び替えのドラッグ＆ドロップを修正。
- タスク詳細の幅を調整できるようにし、カンバンカード内に直下のサブタスクのチェックボックスを追加。

## 0.1.1

### Added

- Windows 版に Supabase アカウント同期を取り込み、設定の最上部からログインと同期を利用できるようにした。
- Google Material Icons のインライン SVG を使った UI を Windows 版に取り込んだ。

### Fixed

- Windows 版の WebView から、ビルドに設定した Supabase プロジェクトへ HTTPS 接続できるようにした。

## 0.1.0

### Fixed

- Windows 通知の対象を解決するための SQLite エントリーを発行から90日で削除する。

- Windows の通知履歴から、アプリ再起動後もタスクを開き、確認済み・10分延期を実行できるようにした。要約通知と対象不明の通知は通知一覧を開く。
- 完了タスクでは通知待ちと通知済みのリマインダーを確認済みにする。Windows の DB ファイルを `lattice.sqlite3` に統一し、旧 DB のデータを移行する。

### Added

- 利用マニュアル（docs/MANUAL.md）と自動テスト拡充（npm test）を追加。

- Windows 版に OpenAI・Anthropic・ローカル Ollama の設定と接続テストを追加。タスク分解の送信前確認、応答検証、Windows 資格情報マネージャーへの保存に対応。

- 添付ファイル管理（詳細パネルから添付・一覧・ダウンロード・削除、画像サムネイル、1ファイル5MB・合計20MB上限）を追加。英語UIの翻訳を全画面に拡充。

- SavedView（保存済みビュー）、タグ／期限範囲フィルター、ガントの自動再スケジュール（設定でオン/オフ可）を追加。Markdown変換をテーブル・ネストリスト・チェックリスト・コードブロック・引用等に対応。

- タスクの右クリックメニュー（詳細を開く、ステータス／優先度変更、サブタスク追加、複製、削除）とキーボードショートカット（n、/、1〜6、Esc、?）を追加。

- アプリ名を TaskManager から Lattice に変更（2026-12-06）。localStorage の旧キーは読み取り時に移行する。
- Tauri 2 の Windows アプリ構成、SQLite によるローカル保存、NSIS インストーラー設定を追加。Web 版からは JSON バックアップで移行できる。
- Windows リマインダー通知、確認済みと延期、再起動時の不在通知の要約を追加。旧リマインダーを移行し、バックアップを v2 形式で書き出す。

- Web版ソース（React + TypeScript + Vite）をリポジトリ直下に配置。プロジェクト管理、タスクCRUD、多階層サブタスク、カンバン、ツリー／テーブル／ガント／カレンダー、情報・アイデアハブ、ローカル簡易タスク分解、JSONバックアップ・復元、テーマと言語の切り替え、localStorage永続化。npm run build 成功を確認済み。

- Phase 0 設計ドキュメント一式（README、AGENTS、docs/REQUIREMENTS、ARCHITECTURE、DATABASE、UI_DESIGN、ROADMAP、PROGRESS、HANDOFF、KNOWN_ISSUES、DECISIONS）を追加。
- Web 版（Phase 0〜2 完了、Phase 3〜5 基本実装）を Muse 環境で実装。プロジェクト管理、タスク CRUD、多階層サブタスク、カンバン、ツリー／テーブル／ガント／カレンダー、情報・アイデアハブ、AI タスク分解、JSON バックアップ・復元、テーマと言語の切り替え、データ永続化。
