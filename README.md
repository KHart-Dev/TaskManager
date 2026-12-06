# TaskManager

個人開発者向けのタスク・プロジェクト・ナレッジ管理アプリケーション。

Notion、Quire、Trello、Linear、Obsidian の優れた機能を組み合わせ、特にゲーム開発、ゲームエンジン開発、ソフトウェア開発、技術調査、長期的なロードマップ管理に適した開発ワークスペースを目指す。単なる ToDo リストではなく、情報収集から計画立案、実装タスクへの分解、進捗管理までを一元化する。

## 現在の状態

- Web 版ソース（React + TypeScript + Vite）を本リポジトリに配置済み。`npm run build`（tsc + vite build）の成功を確認済み。
- 最終目標は Tauri 2 + React / TypeScript + Rust + SQLite による Windows デスクトップアプリ（引き継ぎ H-001）。
- 進捗の詳細は [docs/PROGRESS.md](docs/PROGRESS.md)、引き継ぎは [docs/HANDOFF.md](docs/HANDOFF.md) を参照。

## 環境構築・起動方法

```bash
npm install
npm run dev     # 開発サーバー
npm run build   # 型チェック＋本番ビルド
```

データはブラウザの localStorage に永続化される（デスクトップ化時に SQLite へ移行予定）。データアクセスは `src/data/` に分離してある。サンプルデータはなく、空の状態から始まる。

## 実装済み

- プロジェクト管理、タスク CRUD、多階層サブタスク（循環防止）、カスタムステータス、優先度（色＋ラベル）、開始日・期限、進捗・見積もり、タグ
- カンバン（ドラッグ＆ドロップ）、ツリー、テーブル、ガント（依存線・マイルストーン・今日線）、カレンダー、ダッシュボード
- タスク依存関係（循環検出）、マイルストーン、リマインダー（アプリ内通知）
- 情報・アイデアハブ（フォルダ、Markdown/HTML 編集・プレビュー、タスク双方向リンク。HTML は DOMPurify でサニタイズ）
- グローバル検索、フィルター／ソート、右側詳細パネル
- ダーク／ライト切替、日本語／英語切替、JSON バックアップ書き出し／復元
- タスク分解（ローカル簡易分解。プレビュー→確認→一括作成）

## 未実装・未検証

- 未実装：AI プロバイダー接続・設定画面（タスク分解はローカル簡易分解のみ）、OS 通知、添付ファイル、右クリックメニュー／ショートカット拡充、ガント自動再スケジュール、Tauri 化、SavedView（型のみ）。Markdown 変換は最小実装（テーブル・ネストリスト等は未対応）。
- 未検証：ブラウザ上でのドラッグ＆ドロップのジェスチャ自体、インポートのファイル選択 UI の実操作、実ブラウザでの画面操作全般。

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
