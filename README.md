# Lattice

個人開発者向けのタスク・プロジェクト・ナレッジ管理アプリケーション。名前は「格子」を意味する Lattice（ラティス）。カンバンの列、ツリーの階層、タスク依存関係の網目という格子状の構造に由来する。

Notion、Quire、Trello、Linear、Obsidian の優れた機能を組み合わせ、特にゲーム開発、ゲームエンジン開発、ソフトウェア開発、技術調査、長期的なロードマップ管理に適した開発ワークスペースを目指す。単なる ToDo リストではなく、情報収集から計画立案、実装タスクへの分解、進捗管理までを一元化する。

## 現在の状態

- Web 版ソース（React + TypeScript + Vite）を本リポジトリに配置済み。`npm run build`（tsc + vite build）の成功を確認済み。
- Windows 版は Tauri 2 で同じ画面を表示し、Rust 経由で SQLite に保存する（引き継ぎ H-001）。
- 進捗の詳細は [docs/PROGRESS.md](docs/PROGRESS.md)、引き継ぎは [docs/HANDOFF.md](docs/HANDOFF.md) を参照。

## 環境構築・起動方法

```bash
npm install
npm run dev     # 開発サーバー
npm run build   # 型チェック＋本番ビルド
```

Web 版のデータはブラウザの localStorage に保存される。

### Windows 版

Rust の MSVC ツールチェーン、Visual Studio の C++ ビルドツールと Windows SDK、WebView2 が必要。リポジトリ直下で実行する。

```powershell
npm ci
npm run tauri -- dev
npm run tauri -- build --bundles nsis
```

インストーラーの出力先は `src-tauri/target/release/bundle/nsis/`。Web 版からデータを移すには、Web 版の設定で JSON バックアップを書き出し、Windows 版の設定で復元する。

Windows 通知を利用するには、インストーラーでスタートメニューのショートカットを作成する。アプリが起動している間は期限を通知し、起動時には終了中に期限を過ぎた分を一件にまとめる。Windows の設定で通知が無効の場合はアプリ内一覧で確認できる。

## 実装済み

- プロジェクト管理、タスク CRUD、多階層サブタスク（循環防止）、カスタムステータス、優先度（色＋ラベル）、開始日・期限、進捗・見積もり、タグ
- カンバン（ドラッグ＆ドロップ）、ツリー、テーブル、ガント（依存線・マイルストーン・今日線）、カレンダー、ダッシュボード
- タスク依存関係（循環検出）、マイルストーン、リマインダー（アプリ内および Windows 通知、延期、確認済み履歴）
- 情報・アイデアハブ（フォルダ、Markdown/HTML 編集・プレビュー、タスク双方向リンク。HTML は DOMPurify でサニタイズ）
- グローバル検索、フィルター／ソート、右側詳細パネル
- ダーク／ライト切替、日本語／英語切替、JSON バックアップ書き出し／復元
- タスク分解（簡易分解、Windows 版の OpenAI・Anthropic・ローカル Ollama。プレビュー→確認→一括作成）

## 未実装

- 未実装：アプリ完全終了中の定刻通知、Markdown 変換は参照リンク等の一部記法が未対応。

### AI 接続（Windows）

設定でプロバイダー、モデル、クラウド用 API キーを保存します。Ollama は起動済みのローカルモデルとループバックの OpenAI 互換エンドポイントを指定します。接続テストは固定のテキストを送信します。タスク分解は送信先と送信項目を表示し、送信ボタンを押したときにだけ通信します。候補は確認してから一括作成できます。設定は Windows 資格情報マネージャーに保存され、JSON バックアップには含まれません。

## 開発体制

本プロジェクトは Muse と OpenAI Codex の共同開発で進める。

- Muse：技術調査、要件定義、アプリケーション設計、UI/UX 設計、初期実装、基本機能の実装、コードレビュー、改善案の提示。
- Codex：高度な機能の実装、アーキテクチャの改善、複雑な不具合の修正、パフォーマンス改善、Windows アプリケーションとしての完成度向上。

可能な範囲で Muse 側の実装を進め、Codex の使用量を必要以上に消費しない。

## ドキュメント

- [AGENTS.md](AGENTS.md)：共通開発ルール
- [docs/REQUIREMENTS.md](docs/REQUIREMENTS.md)：機能要件
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)：アーキテクチャ
- [docs/DATABASE.md](docs/DATABASE.md)：データベース設計
- [docs/UI_DESIGN.md](docs/UI_DESIGN.md)：UI/UX 設計
- [docs/ROADMAP.md](docs/ROADMAP.md)：開発ロードマップ
- [docs/PROGRESS.md](docs/PROGRESS.md)：実装状況
- [docs/HANDOFF.md](docs/HANDOFF.md)：AI 間の引き継ぎ
- [docs/KNOWN_ISSUES.md](docs/KNOWN_ISSUES.md)：既知の問題
- [docs/DECISIONS.md](docs/DECISIONS.md)：設計上の意思決定
- [CHANGELOG.md](CHANGELOG.md)：変更履歴

## Git 運用

- `main`：安定版
- `develop`：開発統合ブランチ
- `feature/muse-機能名`：Muse の実装
- `feature/codex-機能名`：Codex の実装
- `fix/問題名`：不具合修正

同一ファイルや同一機能を両者が同時に編集しないよう、担当範囲を [docs/HANDOFF.md](docs/HANDOFF.md) に記録する。

## ライセンス

利用は自由です（個人利用・商用利用とも無償）。複製・改変・再配布は許可していません。詳細は [LICENSE](LICENSE) を参照してください。
