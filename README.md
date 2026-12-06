# TaskManager

個人開発者向けのタスク・プロジェクト・ナレッジ管理アプリケーション。

Notion、Quire、Trello、Linear、Obsidian の優れた機能を組み合わせ、特にゲーム開発、ゲームエンジン開発、ソフトウェア開発、技術調査、長期的なロードマップ管理に適した開発ワークスペースを目指す。単なる ToDo リストではなく、情報収集から計画立案、実装タスクへの分解、進捗管理までを一元化する。

## 現在の状態

- Web 版（Phase 0〜2 完了、Phase 3〜5 基本実装）が Muse 環境で動作している。
- 最終目標は Tauri 2 + React / TypeScript + Rust + SQLite による Windows デスクトップアプリ。
- 進捗の詳細は [docs/PROGRESS.md](docs/PROGRESS.md)、引き継ぎは [docs/HANDOFF.md](docs/HANDOFF.md) を参照。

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

## 環境構築・起動方法

Web 版は Muse 環境で動作しており、本リポジトリにはまだソースコードを配置していない。Tauri 版の環境構築手順は、プロジェクト初期化時にここへ追記する（未確定）。

## Git 運用

- `main`：安定版
- `develop`：開発統合ブランチ
- `feature/muse-機能名`：Muse の実装
- `feature/codex-機能名`：Codex の実装
- `fix/問題名`：不具合修正

同一ファイルや同一機能を両者が同時に編集しないよう、担当範囲を [docs/HANDOFF.md](docs/HANDOFF.md) に記録する。
