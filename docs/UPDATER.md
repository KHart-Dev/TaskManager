# UPDATER — アプリ内アップデートの設定とリリース手順

Windows版のアプリ内アップデートは Tauri 公式の updater プラグインを使い、
GitHub Releases の `latest.json` をエンドポイントにします。
フロントエンド実装は `src/data/updater.ts` と設定画面の「アップデート」セクションです。
ブラウザ版では無効で、常に最新版が表示されます。

## 仕組み

- 起動時に自動チェックし、更新があればバナーと設定画面に表示します。
- 設定画面から「ダウンロードしてインストール」→ 完了後に再起動で反映されます。
- 更新ファイルは署名検証され、署名が一致しないものはインストールされません。

## 開発者 / Codex が行う作業

### 1. 署名鍵の生成（初回のみ）

```powershell
npm run tauri signer generate -- -w $HOME\.tauri\lattice.key
```

- 公開鍵（`.key.pub` の内容）を下記 `tauri.conf.json` の `pubkey` に設定します。
- **秘密鍵は絶対にリポジトリへ入れないでください。** ローカルに安全に保管し、
  CI でビルドする場合は GitHub Secrets に登録します。
- **秘密鍵を紛失すると、既存ユーザーへ更新を配信できなくなります**
  （新しい鍵で署名した更新は、旧公開鍵を持つアプリが受け付けません）。
  バックアップを必ず取ってください。

### 2. Rust 側の変更（src-tauri）

`src-tauri/Cargo.toml` の依存に追加:

```toml
tauri-plugin-updater = "2"
tauri-plugin-process = "2"
```

`src-tauri/src/lib.rs` の Builder にプラグインを登録:

```rust
.plugin(tauri_plugin_updater::Builder::new().build())
.plugin(tauri_plugin_process::init())
```

`src-tauri/capabilities/default.json` の permissions に追加:

```json
"updater:default",
"process:allow-restart"
```

### 3. tauri.conf.json の設定

```json
{
  "bundle": {
    "createUpdaterArtifacts": true
  },
  "plugins": {
    "updater": {
      "endpoints": [
        "https://github.com/KHart-Dev/TaskManager/releases/latest/download/latest.json"
      ],
      "pubkey": "（生成した公開鍵の内容をここに貼る）",
      "windows": {
        "installMode": "passive"
      }
    }
  }
}
```

`installMode: "passive"` は、進捗バーだけ表示して自動でインストールする方式です。

## リリース手順

1. バージョン番号を上げる。`package.json`、`src-tauri/tauri.conf.json`、
   `src-tauri/Cargo.toml` の3か所をそろえる（例: 0.1.0 → 0.1.1）。
2. 署名用の環境変数を設定してビルドする。

   ```powershell
   $env:TAURI_SIGNING_PRIVATE_KEY = Get-Content $HOME\.tauri\lattice.key -Raw
   $env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD = "（鍵生成時に設定したパスワード）"
   npm run tauri build
   ```

3. 生成物を確認する。NSIS の場合、`src-tauri/target/release/bundle/nsis/` に
   インストーラー（`Lattice_x.y.z_x64-setup.exe`）、アップデート用アーカイブ
   （`Lattice_x.y.z_x64-setup.nsis.zip`）とその署名（`.nsis.zip.sig`）ができます。
4. `latest.json` を作成する。`signature` には `.sig` ファイルの中身をそのまま入れ、
   `url` は Release 添付ファイルのダウンロードURLにします。

   ```json
   {
     "version": "0.1.1",
     "notes": "変更点の説明",
     "pub_date": "2026-12-07T00:00:00Z",
     "platforms": {
       "windows-x86_64": {
         "signature": "（.nsis.zip.sig の中身）",
         "url": "https://github.com/KHart-Dev/TaskManager/releases/download/v0.1.1/Lattice_0.1.1_x64-setup.nsis.zip"
       }
     }
   }
   ```

5. GitHub Release（タグ `v0.1.1`）を作成し、インストーラー、`.nsis.zip`、
   `.sig`、`latest.json` を添付して公開する。
   エンドポイントは `releases/latest/download/latest.json` なので、
   最新 Release に `latest.json` が含まれていれば自動で参照されます。

## 注意

- アプリ内アップデートが効くのは、updater 対応ビルドをインストール済みの
  ユーザーからです。それ以前のバージョンのユーザーは、最後に一度だけ
  手動でインストーラーを実行する必要があります。
- インストーラー自体は未署名（コード署名なし）のため、SmartScreen 警告は
  従来通り出る場合があります。updater の署名はそれとは別の仕組みです。
