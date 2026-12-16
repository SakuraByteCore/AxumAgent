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
- **ワンキーでバックグラウンドエージェント** —— 有効化すると、`/spawn`（独立タスク）・`/scout`（独立調査）・`/blueprint`（プランモード）で進捗を表示し、完了後に結果を自動で返します。
- **セッション横断の永続メモリ** —— `pi-memory` が単一 JSON ファイルにメモリを永続化、ネイティブ依存ゼロ（/memory save|find|recall|clear）。
- **MCP 同梱** —— `axum mcp add` で追加するだけ；設定形式は Cursor・Claude Code・Codex と共通。
- **Web 設定 + セーフモード** —— provider・リトライ・システムプロンプトの設定はローカル Web UI で完結；壊れた拡張はスキップし、Pi 本体だけを起動可能。

- **Hooks** —— `axum web` → **Hooks** でグローバルのライフサイクル設定と Hook ファイルの追加・編集・削除を行えます。既定の設定は `~/.axumAgent/agent/hooks.json`、ファイルは `~/.axumAgent/agent/hooks/` に置きます。既存の `PI_CODING_AGENT_DIR` 指定が優先されます。信頼済みプロジェクトの `.axumAgent/hooks.json` と `.axumAgent/hooks.local.json` は引き続き実行できますが、Web には表示しません。対応する新設定がない場合のみ旧 `.pi` 設定を読み込みます。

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
  - `npm run code` では入力欄の左端にある `✦` をクリックするか、`Alt+O` を押すと、現在のモデルで未送信のプロンプトを改善します。メインタスクの実行中や入力がキューにある場合も利用できます。改善中は編集、貼り付け、履歴、補完、送信をロックします。`■` のクリックまたは `Esc` で改善を中止し、元の文章を保持します。成功時は草稿のみを置き換え、自動送信せず、1 回の取り消しで元に戻せます。失敗時や 60 秒のタイムアウト時も草稿を保持します。Codex と classic の両方に対応し、既存の `Alt+O` 割り当てを優先します。
- `pi-companion`（pi-shortcuts + pi-guard を統合: ショートカット /plan /clear /ralph /rules /claude /plugin-create-mode + レスポンスガード + アドバイザリウォッチャー + 同梱 claude-driver スキル）
  - `axum code` / `npm run code` の端末入力欄で `Alt+C` を押すと、ユーザーメッセージを入力せずに現在のタスクを続行できます。未送信の草稿は保持され、非表示の制御メッセージで次の処理を開始します（元のセッション記録には残ります）。処理中、入力待ちキューあり、タスクなし、計画モードの場合は続行しません。計画は既存のレビュー手順で承認してください。
  - 最終出力の下に右揃えで、各送信からアイドル状態までの合計時間を表示します。キュー、ツール、再試行、復旧、確認待ちを含みます。キュー内の送信は個別に計測し、続行操作は別表示します。中断・失敗の状態と完了済み計測はセッション再開後も保持され、モデルの文脈やプロンプト履歴には入りません。ローカルコマンドや取り消し・未配信の入力は完了したモデル処理に数えません。
- `@narumitw/pi-goal`（すべての `/goal` プロンプト（開始・目標更新・再開・自動継続・アクティブな目標のシステムプロンプト）で、コード変更時のリグレッション防止ルールを共有：既存機能を維持し、影響範囲の既存テストを実行し、アサーションの削除・弱体化を禁止し、失敗は修正してから納品し、リスク・検証・復旧計画を報告）。同じ入口で、`backend` を省略した場合も含めてモデルによる `dispatch_agent backend="controlled-pi"` の呼び出しを禁止するプロンプト規則を追加します。作業はメインスレッドで完了し、別のツール・別名・外部プロセスによる迂回を禁止します。ツール登録やユーザーの明示的なコマンドは変更しません
  - Axum はモデル応答数と反復出力のチェックポイントから既定で自動再開します。これらは費用のハード上限ではありません。各チェックポイントで有効な継続プロンプトを一度だけ送信します。Agent ディレクトリの `pi-goal.json` で `"autoResumeOnContinuationLimit": false` または `"autoResumeOnNoProgress": false` を設定すると、対応するチェックポイントで一時停止できます。設定は保存・再読み込み後も保持されます。変更後は拡張を再読み込みするか新しいセッションを開始してください。token 予算とプロバイダー使用上限による停止は変更しません。
- `pi-web-access`（Web 検索・抽出・キュレーションツール: /websearch, /curator, /google-account, /search）
- `pi-hashline-edit-pro`
- `@gamaraan/todos-tool`（構造化 todo トラッキング: todo ツールがエディタ上部に計画チェックリストをライブ HUD 表示、/todo と /todos-configure コマンド付き）
- `pi-agent`（@giladbarnea/pi-user-agents からの同梱フォーク）：明示的な有効化で、進捗を表示するバックグラウンド処理、`/spawn`・`/scout`・`/blueprint` のプリセット、`/dispatch` と `dispatch_agent` による一括起動を利用できます。
- `/agent` は無効です。`dispatch_agent` の明示的な `fullTools` モードは引き続き親の承認経路を使用します。結果検証、履歴、11 種類の読み取り専用 LSP 操作、`ast`/`ast_grep`、ローカル `code_search`（キーワード順位付けまたは LSP シンボル検索。ベクトル埋め込みではありません）、Node Inspector の詳細は [pi-agent](plugin/pi-agent/README.md) を参照してください。
- 子エージェント生成のモデル用入口は `dispatch_agent` のみ。`manage_agent` による待機・中断・継続管理は維持し、旧 `pi-subagents` と supervisor ツールは無効化。
- `pi-memory`（単一 JSON ファイルに永続化されるセッション横断メモリ: /memory save|list|find|remove|recall|clear、ネイティブ依存ゼロ）
- `pi-remote-control`（显式 `/remote on` 绑定当前会话，配合腾讯 OpenClaw 微信插件远程执行；[配置说明](docs/features/wechat-openclaw-control.md)）
- `@ff-labs/pi-fff`（デスクトップ限定: フリークエンシー付き FFF ファイル検索。Android と Windows では除外）

セッション内のプロンプトやリマインダーの登録・確認・取消には `CronCreate`、`CronList`、`CronDelete` を使います。繰り返しタスクは 7 日で期限切れになり、有効なタスクは元のセッションを再開すると復元されます。

## 要件

- **Node.js** >= 22.19.0
- **npm** >= 9
- macOS・Linux・Windows のターミナル。Android/Termux も対応。
- OpenAI 互換の API キー（または Web UI で設定する任意の provider）。

## クイックスタート

main ブランチの tarball から Axum をグローバルインストール:

```bash
npm install -g https://sakurabytecore.github.io/AxumAgent/downloads/axum-latest.tgz
```

グローバルインストールは npm のグローバル実行ファイルディレクトリに `pi` も登録します。Magpie などのツールは、Axum の初回起動前でも `PATH` から検出できます。`pi [args...]` は `axum code [args...]` と同じ入口を使い、Axum の既定設定・同梱拡張・設定ディレクトリ・セッションを共有します。`pi --version` は同梱 Pi のバージョン、`axum --version` は Axum のバージョンを表示します。

外部ツールの `PATH` に npm のグローバル実行ファイルディレクトリを含めてください。インストール前から開いていたツールは再起動してください。同じ npm prefix で別のパッケージが `pi` を所有する場合、npm は `EEXIST` を返します。パッケージをアンインストールするか、別の prefix を使い、強制上書きは避けてください。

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

Web と通常の `axum code` / `npm run code` セッションでは、同じ `PI_CODING_AGENT_DIR` を使用してください。保存した接続設定、API 形式、モデルの上限と思考設定は現在のモデルに反映され、アイドル時に既存の状態表示が更新されます。次のリクエストから新しい設定を使用し、送信済みのリクエストは中断・再送しません。追加・複製・インポート・削除後はモデルレジストリも自動更新されます。明示的な `--thinking` と一時的なモデル選択は維持され、**デフォルトに設定**しても実行中のセッションは切り替わりません。選択中のモデルを削除した場合は、プロバイダーを復元するか、利用可能なモデルを明示的に選び直してください。同名の内蔵プロバイダーの認証情報へ自動的に切り替わることはありません。`--safe` では伴随拡張とそのモデル設定更新を読み込みません。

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

## グローバル Hooks

`axum web` の **Hooks** を開きます。まず `task-summary.md` などのファイルを追加して内容を保存し、名前付きの `TaskCompleted` prompt Hook を追加してそのファイルを選択します。Web はグローバルの定義とファイルだけを管理し、読み込み元と保存先の実際のパスを表示します。ファイルの追加で Hook が有効になることはなく、コマンドの保存でも実行されません。

`Stop` は引き続き終了前のコマンド確認です。`TaskCompleted` は Axum の正常な最終終了・待機イベントで、Claude Code のタスク完了マークや JSON プロンプト評価とは異なります。復旧と待機中のユーザー入力が優先され、プロンプトは現在のセッションで順番に実行されます。Hook 自身の終了で再実行は始まりません。開始メッセージは名前だけを表示し、結果・ツール・承認は通常どおり表示します。

バックグラウンドの拡張メッセージだけで始まった実行では `TaskCompleted` は発火しません。`Alt+C` でタスクを再開した場合や、その実行中にユーザーの追加入力が処理された場合は、正常終了時に発火します。

↑ / ↓ ボタンで同じライフサイクル内の Hook を移動すると、その都度保存されます。一覧は無効な項目も含む設定順です。実行時は有効で条件に一致する Hook が、設定元（グローバル → 信頼済みプロジェクト → プロジェクトローカル）、group、group 内の handler の順に実行されます。グループをまたいで移動しても元の matcher とグループのメタデータを保持し、異なるライフサイクル間の並べ替えはできません。

最初の `TaskCompleted` プロンプトを送る前は最新の保存順を使います。開始済みのチェーンは元の順序を保ち、移動だけを理由に重複や実行漏れが起きることはありません。次のタスクには新しい順序が適用されます。送信前には無効化・削除・変更された定義を引き続き確認します。未保存の編集がある場合は破棄確認をキャンセルすると保持され、古い版からの保存は競合を通知して新しい設定を上書きしません。

```json
{"hooks":{"TaskCompleted":[{"hooks":[{"type":"prompt","name":"作業の要約","promptFile":"hooks/task-summary.md"}]}]}}
```

`promptFile` は実際に選択された設定ルートからの相対パスです。インライン `prompt` は代替で、同時には指定しません。既定は `~/.axumAgent/agent/hooks.json` とその `hooks/` ディレクトリで、既存の `PI_CODING_AGENT_DIR` が両方に優先します。対応する新設定が旧 `.pi` より優先され、不正な新設定では旧設定に戻りません。Web は旧読み込み元ではなく新しい場所に保存します。旧定義を保存する前に、表示された保存先に参照ファイルを作成してください。

全体の無効化は **Hook 設定を保存**、個別の無効化は `enabled: false` で行います。Web の新しい定義は既定で無効です。保存時に明示的に有効にしてください。ファイル保存では同時変更を検出します。定義の削除はファイルを残し、参照中のプロンプトファイルは参照を外すまで削除できません。任意の shell コマンドの間接参照は証明できないため、command 定義がある間は拡張子にかかわらずファイル削除を保守的に拒否します。編集対象は管理下の `.md`、`.js`、`.sh`、`.ps1` のみで、任意のパスやディレクトリの再帰削除には対応しません。

参照ファイルがない場合や空の場合は明示的に失敗します。変更は次の送信から適用し、送信済みプロンプトは変更しません。名前は表示用で、全文はモデルに送られ、生のセッション記録に保存されることがあります。書き込み・Git・公開の権限は追加されません。

## provider の設定

「クイックスタート」の `axum web` から Provider tab で保存します。

入力項目:

- **API 形式**。`openai-completions`（既定）は OpenAI 互換プロトコルで、該当するエンドポイントならどこでも使えます。`anthropic-messages` は Anthropic ネイティブプロトコルです（base URL は `/v1` のない `https://api.anthropic.com`）。この形態にはモデル一覧エンドポイントがないため、プリセット候補から選ぶかモデル ID を手動入力してください。
- **Base URL**。例: `https://api.moonshot.cn/v1`
- **API Key**
- **Model**。`/models` がない provider は手入力できます。
- **リクエスト転送方式**。Responses プロバイダーは「プロバイダー → 環境設定」で **Stream**（HTTP SSE、既定）または **WebSocket** を選択できます。保存後の次のリクエストから適用され、このバージョンで実行中のセッションは再起動不要です。WebSocket に対応するエンドポイントが必要です。
- **コンテキスト長**は最大出力トークン数とは別です。プロバイダーページでモデルごとに編集・保存すると、実行中の通常の `axum code` / `npm run code` セッションで現在のモデルと既存の状態表示が更新されます。再起動や `/reload` は不要です。手動で変更しない場合は、保存済みの値、`/models` のメタデータ、内蔵カタログの完全一致、選択したプリセット、128000 トークンの順で適用します。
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

`/plan <要件>` や `/build <要件>` などのプロンプトコマンドは、展開されたテンプレートではなく、コマンドと入力した要件を表示します。プロンプト履歴には元の入力だけを保存し、生成されたテンプレートは追加しません。

- 計画が完成すると、ターミナルに確認メニューが開きます。`/plan review` で再表示できます。フィードバックを送ると計画を修正でき、以前の提案は無効になります。
- **Approve and implement** を選ぶ、`/plan approve` を実行する、または後続のユーザー入力で `[approval][/approval]` をインデントせず単独の行に書くと、準備済みの現在の計画を通常のツール権限で実装します。長い入力の中にも記述できますが、周囲の文章は計画を置き換えません。ユーザーからの直接入力で、セッションが待機中かつ保留メッセージがない場合のみ有効です。計画が未準備または処理中の場合は読み取り専用を維持し、引用、コード例、拡張からのメッセージでは承認しません。`/plan cancel` は実装せずに終了します。
- 計画中はファイルを調べられますが、編集、大半のシェルコマンド、許可リスト外のツールは実行できません。定期実行のプロンプトは計画モードが終わるまで待機します。セッションを再開すると計画状態も復元されます。

読み取り専用の制限はモデルのツール呼び出しに適用され、手動で実行するコマンドには適用されません。`/blueprint` は別途計画を引き継ぎ、`/build` は従来のプロンプト手順を維持します。

`/plan` をカスタマイズするには、ローカルの `~/.pi/agent/plan-prompt.md` を編集してください。`{{requirement}}` プレースホルダーが必要です。このファイルを取り除くと、内蔵テンプレートに戻ります。

## ワンキー・バックグラウンドエージェント

子エージェントの起動は既定で無効です。通常の作業と `/quick` は既定では親エージェントだけで実行し、`manage_agent` での照会は引き続き使えます。以下の起動コマンドを使うには、Pi の起動前に環境変数 `AXUM_SUBAGENT_DISPATCH=1` を設定してください。

バックグラウンドタスクには 3 つのプリセットがあります。

```text
/spawn fix the login bug
/scout why does the build fail
/blueprint add dark mode
```

- `/spawn <タスク>` —— 独立した一回限りのタスクを起動し、完了時に結果を自動でこの会話へ返します。必要な情報はタスクに明記してください。
- `/scout <タスク>` —— 会話履歴を引き継がずに独立した調査を行います。
- `/blueprint <タスク>` —— バックグラウンドでプランモードを実行し、完成したプランをそのまま（要約せず）返します。

プリセットは `/spawn -m gpt-5 …` のように追加フラグを指定できます。`/agent` は無効であることを表示するだけで、タスクを起動しません。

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

main から生成された公開 GitHub Pages のパッケージで npm グローバルを再インストールします。ソースリポジトリへのアクセスや GitHub の認証情報は不要です。通常は初回セットアップを繰り返す必要はありません。

> 古いソースアーカイブから導入したクライアントは GitHub のソース URL を使うため、次のコマンドで移行してください。ソースアーカイブの配布は終了し、公開リポジトリにはサイト、利用文書、再ビルドした実行パッケージのみを保存します。開発ソースと履歴は非公開です。

> ```bash
> npm install -g https://sakurabytecore.github.io/AxumAgent/downloads/axum-latest.tgz
> ```

`axum versions` で公開配布されたタグを一覧表示し、`axum update 0.1.31`（`v0.1.31` も可）で指定版をインストールします。main のパッケージと一覧は Pages のデプロイ成功と CDN キャッシュの更新後に反映されます。

## License

Axum Agent は **FSL-1.1-ALv2** ライセンスで公開されています: Functional Source License, Version 1.1, ALv2 Future License。将来のライセンス付与は Apache License 2.0 です。詳しくは [LICENSE](./LICENSE) を参照してください。

## 翻訳

- [English](./README.md)
- [日本語](./README.ja.md)（現在）
- [中文](./README.zh-CN.md)
