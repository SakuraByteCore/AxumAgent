# Axum Agent

<p align="center">
  <a href="./LICENSE"> <img src="https://img.shields.io/badge/license-FSL--1.1--ALv2-blue?style=flat-square" alt="License"> </a>
  <a href="https://nodejs.org"> <img src="https://img.shields.io/badge/node-%3E%3D22.19.0-green?style=flat-square" alt="Node"> </a>
  <a href="#要件"> <img src="https://img.shields.io/badge/runs%20on-Android%20%2F%20Termux-3ddc84?style=flat-square" alt="Runs on Android/Termux"> </a>
</p>

<div align="center">
  <h1>Axum Agent</h1>
  <p>1 コマンドで揃うフルコーディングエージェント：Pi 本体 + 厳選 12 拡張を同梱して同時起動。macOS・Linux・Windows に加え、Android/Termux も第一級対応。</p>
</div>

> main ブランチの tarball から `npm install -g` 1 本で全部揃います：clone 不要、build 不要、拡張選びも不要。

- **1 コマンドでフルセット** —— Pi 本体と 12 の同梱拡張（ショートカット・バックグラウンドエージェント・永続メモリ・todo・Web ツール）を一緒にインストール・起動。自己完結ランタイムはユーザーキャッシュに保存され、再インストールでも first-run setup は繰り返しません。
- **スマホでも動く** —— Android/Termux を第一級サポート：同じ 1 行で Termux がコーディングエージェントに。
- **ワンキーでバックグラウンドエージェント** —— `/spawn`（セッション継承）・`/scout`（空コンテキスト）・`/blueprint`（プランモード）のワンキー起動で、ライブ進捗ウィジェット付きのバックグラウンドエージェントが走り、結果は自動で返却。
- **セッション横断の永続メモリ** —— `pi-memory` が単一 JSON ファイルにメモリを永続化、ネイティブ依存ゼロ（/memory save|find|recall|clear）。
- **MCP 同梱** —— `axum mcp add` で追加するだけ；設定形式は Cursor・Claude Code・Codex と共通。
- **Web 設定 + セーフモード** —— provider・リトライ・システムプロンプトの設定はローカル Web UI で完結；壊れた拡張はスキップし、Pi 本体だけを起動可能。

- **コマンド Hook** —— `~/.pi/agent/hooks.json`、`.pi/hooks.json`、`.pi/hooks.local.json` の `hooks` を設定します。セッション・入力・ツール・停止・圧縮イベントの同期コマンドに対応し、プロジェクト設定には信頼が必要です。`disableAllHooks: true` で無効化します。

## 目次

- [同梱ランタイム](#同梱ランタイム)
- [要件](#要件)
- [クイックスタート](#クイックスタート)
- [provider の設定](#provider-の設定)
- [リトライ設定](#リトライ設定)
- [System Prompt の編集](#system-prompt-の編集)
- [Doctor](#doctor)
- [更新](#更新)
- [License](#license)
- [翻訳](#翻訳)

## 同梱ランタイム

本配布版には以下のパッケージが同梱され、1 回のインストールで全て揃います:

- `@earendil-works/pi-coding-agent`
- `pi-bar`（AxumAgent 同梱フォーク、旧 pi-header を統合）。Codex スタイルのステータスバーは Sub2API または New API を自動照会し、`/balance` で手動更新できます。New API は現在の API トークンの残りクォータ（無制限は `∞`）を表示し、サイトが `user_quota` の照会を許可する場合はアカウント残高を表示します。provider 名の設定は不要です。未対応のエンドポイントや権限拒否の場合は残高を非表示にします。
  - 上記のエンドポイントが未対応の場合、旧 One API の `/v1/dashboard/billing/subscription` と `/v1/dashboard/billing/usage` にフォールバックします。米ドルの上限からセント単位の使用量を差し引きます。無制限トークンの識別値は `∞` と表示され、アカウント残高ではありません。`/balance` はトークンクォータと明示します。
  - コンテキストの割合はストリーミングの各差分で更新し、プロバイダーの使用量が届くまでは推定値を使います。UA ラベルは最初の `/` より前だけを表示し、`/` がなければ全文を保持します。端末幅が不足する場合だけ切り詰めます。
- `pi-companion`（pi-shortcuts + pi-guard を統合: ショートカット /plan /clear /ralph /loop /rules /claude /plugin-create-mode + レスポンスガード + アドバイザリウォッチャー + 同梱 claude-driver スキル）
- `@narumitw/pi-goal`（すべての `/goal` プロンプト（開始・目標更新・再開・自動継続・アクティブな目標のシステムプロンプト）で、コード変更時のリグレッション防止ルールを共有：既存機能を維持し、影響範囲の既存テストを実行し、アサーションの削除・弱体化を禁止し、失敗は修正してから納品し、リスク・検証・復旧計画を報告）。同じ入口で、`backend` を省略した場合も含めてモデルによる `dispatch_agent backend="controlled-pi"` の呼び出しを禁止するプロンプト規則を追加します。作業はメインスレッドで完了し、別のツール・別名・外部プロセスによる迂回を禁止します。ツール登録やユーザーの明示的なコマンドは変更しません
  - Axum はモデル応答数と反復出力のチェックポイントから既定で自動再開します。これらは費用のハード上限ではありません。各チェックポイントで有効な継続プロンプトを一度だけ送信します。Agent ディレクトリの `pi-goal.json` で `"autoResumeOnContinuationLimit": false` または `"autoResumeOnNoProgress": false` を設定すると、対応するチェックポイントで一時停止します。設定は保存・再読み込み後も保持されます。変更後は拡張を再読み込みするか新しいセッションを開始してください。token 予算とプロバイダー使用上限による停止は変更しません。
- `pi-web-access`（Web 検索・抽出・キュレーションツール: /websearch, /curator, /google-account, /search）
- `pi-hashline-edit-pro`
- `@gamaraan/todos-tool`（構造化 todo トラッキング: todo ツールがエディタ上部に計画チェックリストをライブ HUD 表示、/todo と /todos-configure コマンド付き）
- `pi-agent`（@giladbarnea/pi-user-agents からの同梱フォーク: 目標に応じた自発的な並列委譲 + ライブ進捗ウィジェット（小さなタスクは直接実行、専用コマンド不要）。`/agent -P/--plan` によるプランモードのバックグラウンド実行、ワンキー起動プリセット `/spawn` `/scout` `/blueprint` に対応。さらに `/dispatch` コマンドと `dispatch_agent` ツールによるエージェント主導のバッチ分散に対応)
- `/agent` は親の承認経路で有効な全ツールを継承。`outputSchema` による結果検証、再起動後の `history` 照会、`lsp` 診断・定義・参照・ホバーに対応。一括並列起動・役割プリセット、実行時間制限の撤廃、AST 編集、Node Inspector デバッグも対応。詳細は [pi-agent](plugin/pi-agent/README.md)。
- 子エージェント生成のモデル用入口は `dispatch_agent` のみ。`manage_agent` による待機・中断・継続管理は維持し、旧 `pi-subagents` と supervisor ツールは無効化。
- `pi-memory`（単一 JSON ファイルに永続化されるセッション横断メモリ: /memory save|list|find|remove|recall|clear、ネイティブ依存ゼロ）
- `pi-remote-control`（显式 `/remote on` 绑定当前会话，配合腾讯 OpenClaw 微信插件远程执行；[配置说明](docs/features/wechat-openclaw-control.md)）
- `@ff-labs/pi-fff`（デスクトップ限定: フリークエンシー付き FFF ファイル検索。Android と Windows では除外）

`/loop <プロンプト>` は、セッションがアイドルのときに同じプロンプトを繰り返し実行し、モデルが受け入れ条件を満たしたと確認した場合に自動で停止します。次回までの待機時間は 1 分～1 時間で指定でき、指定がなければ、セッションがアイドルになり次第すぐに次の回を実行します。途中で止めるには `/loop cancel <id|all>` を使います。動的ループは 7 日で期限切れになり、再起動後は再開しません。

## 要件

- **Node.js** >= 22.19.0
- **npm** >= 9
- macOS・Linux・Windows のターミナル。Android/Termux も対応。
- OpenAI 互換の API キー（または Web UI で設定する任意の provider）。

## クイックスタート

main ブランチの tarball から Axum をグローバルインストール:

```bash
npm install -g https://github.com/SakuraByteCore/AxumAgent/archive/refs/heads/main.tar.gz
```

グローバルインストールは npm のグローバル実行ファイルディレクトリに `pi` も登録します。Magpie などのツールは、Axum の初回起動前でも `PATH` から検出できます。`pi [args...]` は `axum code [args...]` と同じ入口を使い、Axum の既定設定・同梱拡張・設定ディレクトリ・セッションを共有します。`pi --version` は同梱 Pi のバージョン、`axum --version` は Axum のバージョンを表示します。

外部ツールの `PATH` に npm のグローバル実行ファイルディレクトリを含めてください。インストール前から開いていたツールは再起動してください。同じ npm prefix で別のパッケージが `pi` を所有する場合、npm は `EEXIST` を返します。そのパッケージをアンインストールするか、別の prefix を使い、強制上書きは避けてください。

そのままエージェントを起動:

```bash
axum
```

Provider と System Prompt を Web で設定します:

```bash
axum web
```

利用できるモデルがある場合は、Axum で `/skill:add-provider` を実行し、API キーを除いた OpenAI 互換の cURL の例、または Base URL とモデル ID を入力します。スキルはローカル設定に項目を追加し、プロジェクトのコードは変更しません。モデルの登録と認証情報の利用可否は別々に確認します。キーの環境変数は Axum を起動する環境で設定してください。起動済みのセッションには後から実行した `export` は反映されません。利用できるモデルがまだない場合は、先に `axum web` を使ってください。

プロバイダーを保存しても、全体のデフォルトのプロバイダー、モデル、思考レベルは切り替わりません。最初に追加したプロバイダーだけが自動でデフォルトになります。変更するには、一覧の**デフォルトに設定**を押してください。

`axum web` の**インポート / エクスポート**タブで JSON バックアップのダウンロードや読み込みができます。バックアップにはすべてのプロバイダーと、グローバルおよびプロジェクト別のプロンプト履歴が含まれます。セッションを含めるには、事前に**セッション**タブで選択してください。インポート時は一致するプロバイダー、セッション、プロンプト履歴グループを上書きします。保存済みプロバイダーの**エクスポート**では、そのプロバイダーだけを保存します。セッションやプロンプト履歴は含まれません。現在のデフォルトを個別にエクスポートすると、デフォルト選択も保存します。ファイルには API キーが含まれる場合があるため公開しないでください。

同梱の pi-web UI でブラウザチャット（provider とセッションは `axum code` と共有）:

```bash
axum chat
```

エージェントを起動します:

```bash
axum code
```

> ヒント: リポジトリのチェックアウト内では、`npm run` のラッパーを経由せずに `node bin/axum.js code`（またはグローバルの `code` コマンド）を実行すると、起動時間を約 0.2 秒短縮できます。

拡張が壊れて起動できない場合は、bundled extensions を一切読み込まないセーフモードで起動できます:

```bash
axum code --safe
```

状態確認:

```bash
axum --version
axum doctor
```

デスクトップペットは既定で非表示です。対話端末で `/pet` を実行すると表示されます。再読み込みやセッションの切り替え後に表示するには、再度 `/pet` を実行してください。`AXUM_DESKTOP_PET=0` を設定すると、このコマンドを無効にできます。

## 追加拡張のインストール

```bash
axum install npm:pi-foo@1.0.0
axum uninstall pi-foo
```

`install` は bundled set と同じキャッシュパイプラインで指定した npm パッケージを取得し、`~/.axum/packages.json` に記録して（`AXUM_USER_PACKAGES_FILE` で上書き可能）、拡張のエントリポイントをコンパイルします。次回の `axum code` 起動時に読み込まれます。bundled set と同名のパッケージは拒否され、それらのバージョンは Axum が管理します。インストール途中で失敗した場合はマニフェストを以前の状態へ戻します。Windows ではローカルの `tsc` ではなく内蔵ストリッパーを使うため、デコレータや enum などストリッパーが処理できない構文を含まない strip-safe な TypeScript 拡張を推奨します。パッケージの `pi.extensions` リストの最初のエントリのみが読み込まれます。

## provider の設定

「クイックスタート」の `axum web` から Provider tab で保存します。

入力項目:

- **API 形式**。`openai-completions`（既定）は OpenAI 互換プロトコルで、該当するエンドポイントならどこでも使えます。`anthropic-messages` は Anthropic ネイティブプロトコルです（base URL は `/v1` のない `https://api.anthropic.com`）。この形態にはモデル一覧エンドポイントがないため、プリセット候補から選ぶかモデル ID を手動入力してください。
- **Base URL**。例: `https://api.moonshot.cn/v1`
- **API Key**
- **Model**。`/models` がない provider は手入力できます。
- **コンテキスト長**は最大出力トークン数とは別です。プロバイダーページでモデルごとに編集・保存し、新しい `axum code` プロセスで読み込みます。現在のセッションに即時反映するには `/ctx <tokens>` を使います。手動で変更しない場合は、保存済みの値、`/models` のメタデータ、内蔵カタログの完全一致、選択したプリセット、128000 トークンの順で適用します。
- **プリセット**（任意）。Anthropic（`https://api.anthropic.com`、ネイティブ形式）と OpenAI Chat（`https://api.openai.com/v1`）のワンクリック テンプレート。API 形式・base URL・provider 名・トークン上限・モデル候補をベンダー既定値で埋めます。API キーを入力し、モデルを選択すれば保存できます。

保存先:

- `~/.pi/agent/models.json`
- `~/.pi/agent/axum.json`

保存後、エージェントを再起動:

```bash
axum code
```

互換性のため、`openai-completions` 形式の provider は `supportsDeveloperRole=false` / `supportsReasoningEffort=false` を既定にします（`anthropic-messages` 形式の互換性は pi-ai に委ねます）。

**Codex Responses のゲートウェイ互換性。** `axum code` と `axum chat` のすべての `openai-responses` / `openai-codex-responses` アダプタ入口で、空でないトップレベルの `prompt_cache_key` を送信します。優先順位は `axum.json` のルート設定 > SDK `sessionId` > 一時 UUID v4 です。SDK のセッション ID と UUID バージョンを維持し、複数ターン・リトライ・セッション再開ではキーを再利用します。new/reset の新規セッションではキーが変わりますが、固定値の設定時は例外です。`cacheRetention: "none"` でもルーティングを固定するキーを保持します。これはゲートウェイ互換性の修正であり、公開 OpenAI Responses API 全般の必須項目ではありません。実際のオンラインゲートウェイでは未検証です。

任意のルート項目を `${PI_CODING_AGENT_DIR}/axum.json`（既定 `~/.pi/agent/axum.json`）へマージし、`axum code` / `axum chat` を再起動して読み込みます。`prompt_cache_key` を省略すると自動でセッションキーを使用します。例ではルートを明示的に固定します：

```json
{
  "prompt_cache_key": "my-gateway-route",
  "userAgent": "my-client/1.0",
  "codexHeaders": {
    "originator": "codex_cli_rs"
  }
}
```

ヘッダーの優先順位はリクエストの `options.headers` > `model.headers` > ルートの `codexHeaders` > 既定値です。User-Agent の選択順は `AXUM_USER_AGENT` > ルートの `userAgent` > `codex_cli_rs/0.125.0 (OS version; arch) TERM` で、既定値には実際の OS バージョン・アーキテクチャ・端末識別子を使います。既定の `originator` は `codex_cli_rs` です。`codexHeaders` は `OpenAI-Beta` にも対応します。HTTP は旧値 `responses=experimental` を既定で強制せず、WebSocket は SDK のプロトコル Beta を保持します。設定または優先順位の高いヘッダーで上書きできます。

## リトライ設定

`axum web` のリトライ tab で、API リクエスト失敗時の自動リトライ戦略を設定します（起動方法は「クイックスタート」参照）。

設定項目:

- **リトライ有効化** —— 既定は無効。Pi 本体の既定は有効だが、Axum は明示的な有効化を要求する。
- **最大リトライ回数** —— 既定 `3`。
- **基底バックオフ遅延 (ms)** —— 既定 `2000`。指数バックオフ: `baseDelayMs * 2^(attempt-1)`。

リトライ対象は過負荷・レート制限・サーバーエラー。コンテキスト超過はリトライ対象外（圧縮で処理）。

保存先:

- `~/.pi/agent/settings.json`

## System Prompt の編集

`axum web` の System Prompt tab で編集します（起動方法は「クイックスタート」参照）。

既定:

```text
~/.pi/agent/SYSTEM.md
```

対象:

- **グローバル `SYSTEM.md`** —— 既定。標準 prompt を置換。
- **グローバル `APPEND_SYSTEM.md`** —— 標準 prompt に追記。
- **プロジェクト `APPEND_SYSTEM.md`** —— `<cwd>/.pi/APPEND_SYSTEM.md`。
- **プロジェクト `SYSTEM.md`** —— `<cwd>/.pi/SYSTEM.md`。

保存前に diff を表示します。ファイルが外部で変更されていた場合は保存を拒否します。

## 計画モード

`/plan` を入力すると、モデルを呼び出さずに読み取り専用モードに入ります。その後、タスクを入力してください。`/plan <要件>` なら、計画モードに入り、テンプレートを使って要件を送信できます。

- 計画が完成すると、ターミナルに確認メニューが開きます。`/plan review` で再表示できます。フィードバックを送ると計画を修正でき、以前の提案は無効になります。
- **Approve and implement** を選ぶか `/plan approve` を実行すると、通常のツール権限で現在の計画を実装します。`/plan cancel` は実装せずに終了します。
- 計画中はファイルを調べられますが、編集、大半のシェルコマンド、許可リスト外のツールは実行できません。`/loop` の定期実行は計画モードが終わるまで待機します。セッションを再開すると計画状態も復元されます。

読み取り専用の制限はモデルのツール呼び出しに適用され、手動で実行するコマンドには適用されません。`/blueprint` は別途計画を引き継ぎ、`/build` は従来のプロンプト手順を維持します。

`/plan` のテンプレート `~/.pi/agent/plan-prompt.md` も同じ System Prompt タブから編集できます（モードを `plan-prompt.md` に切り替え）。`{{requirement}}` プレースホルダーが必須で、「内蔵テンプレートに戻す」ボタンでファイルを削除して内蔵 `/plan` prompt に戻せます。

## ワンキー・バックグラウンドエージェント

3 つのプリセットコマンドが `/agent` のよく使うフラグ組み合わせを内蔵しており、バックグラウンド起動時のフラグ判断は不要です:

```text
/spawn fix the login bug        # = /agent -s fix the login bug
/scout why does the build fail  # = /agent -i why does the build fail
/blueprint add dark mode        # = /agent -P -s add dark mode
```

- `/spawn <タスク>` —— 現在の会話コンテキストを継承し、完了時に結果を自動でこの会話へ返します。
- `/scout <タスク>` —— 空白コンテキストで隔離起動し、セッションを継承しません。
- `/blueprint <タスク>` —— バックグラウンドでプランモードを実行し、完成したプランをそのまま（要約せず）返します。

追加フラグも併用可能です（例: `/spawn -m gpt-5 …`）。プリセットは共通の `/agent` パーサ・ウィジェット・ライフサイクルへの接頭辞にすぎず、従来の `/agent [options] <タスク>` の挙動は変わりません。

## `/usemodel` でモデルを切り替える

`/usemodel` は `~/.pi/agent/models.json` に設定されたモデルを読み取り、全プロバイダの全モデルを一覧する対話型セレクタを開き、現在のデフォルトに印を付けます：

```text
/usemodel            # モデルセレクタを開く
```

各エントリは `provider/model` の形式で表示され、デフォルトには `  (default)` が付きます。任意のモデルを選ぶと即座に切り替わります。
切り替えは現在のセッションを開いている間だけ有効です。モデルや思考レベルのデフォルトは変更しません。新規セッションは既存のデフォルトを使い、セッションの再開や分岐では一時的な選択を引き継ぎません。過去の応答は履歴に残ります。デフォルトモデルを変更するには `/model` のデフォルトに設定する操作を使ってください。

画像対応モデルは `models.json` に `"input": ["text", "image"]` を指定します。プロバイダの編集時にも宣言を保持し、入力とツール呼び出しの前に能力を更新します。画像は現在のモデルへ直接渡し、`/vision` の代替ルーティングは廃止しました。

## Doctor

```bash
axum doctor
```

`doctor` は bundled Pi cache と entrypoint を確認します。

セーフモード（`axum code --safe`）は、上記の同梱拡張を読み込まずに Pi 本体のみを起動します。


Bundled Pi ランタイムは npm の global package ディレクトリではなく、ユーザーキャッシュに保存されます。そのため、Axum を再インストールしても通常は `axum code` の first-run setup を繰り返しません。

## 更新

```bash
axum update
```

GitHub の main ブランチの tarball で npm グローバルを再インストールします。通常は first-run setup の再実行不要です。

## License

Axum Agent は **FSL-1.1-ALv2** ライセンスで公開されています: Functional Source License, Version 1.1, ALv2 Future License。将来のライセンス付与は Apache License 2.0 です。詳しくは [LICENSE](./LICENSE) を参照してください。

## 翻訳

- [English](./README.md)
- [日本語](./README.ja.md)（現在）
- [中文](./README.zh-CN.md)
