(() => {
  const messages = {
    'meta.title': { 'zh-CN': 'Axum Agent | 电脑与 Android 编码代理工具箱', en: 'Axum Agent | Coding agent for desktop and Android', ja: 'Axum Agent | パソコンと Android のコーディングエージェント' },
    'meta.description': { 'zh-CN': 'Axum Agent 基于 Pi，集成任务规划、持久记忆、MCP 和 Web 工具。支持电脑及 Android/Termux，一条命令安装完整编码代理工具箱。', en: 'A coding agent powered by Pi, with planning, persistent memory, MCP and web tools. One-command setup for desktop and Android/Termux.', ja: 'Pi ベースのコーディングエージェント。タスク計画、永続メモリ、MCP、Web ツールをひとつに。パソコンや Android/Termux で、コマンドひとつから始められます。' },
    'meta.imageAlt': { 'zh-CN': 'Axum Agent：你的代码，你的下一位搭档。支持电脑与 Android/Termux。', en: 'Axum Agent: your code, your next partner. For desktop and Android/Termux.', ja: 'Axum Agent：あなたのコード、あなたの新しい相棒。パソコンと Android/Termux に対応。' },
    'skip': { 'zh-CN': '跳到主要内容', en: 'Skip to content', ja: '本文へ移動' },
    'home': { 'zh-CN': 'Axum Agent 首页', en: 'Axum Agent home', ja: 'Axum Agent ホーム' },
    'nav.label': { 'zh-CN': '主导航', en: 'Main navigation', ja: 'メインナビゲーション' },
    'nav.why': { 'zh-CN': '为什么 Axum', en: 'Why Axum', ja: 'Axum について' },
    'nav.tools': { 'zh-CN': '工具箱', en: 'Toolkit', ja: 'ツール' },
    'nav.start': { 'zh-CN': '开始使用', en: 'Get started', ja: '始める' },
    'hero.eyebrow': { 'zh-CN': '少一点折腾，多一点创造', en: 'Less setup. More making.', ja: '設定は少なく、創造はもっと。' },
    'hero.first': { 'zh-CN': '你的代码。', en: 'Your code.', ja: 'あなたのコード。' },
    'hero.prefix': { 'zh-CN': '你的', en: 'Your ', ja: 'あなたの' },
    'hero.partner': { 'zh-CN': '下一位搭档', en: 'next partner', ja: '新しい相棒' },
    'hero.suffix': { 'zh-CN': '。', en: '.', ja: '。' },
    'hero.description.first': { 'zh-CN': '把完整的编码代理工具箱，带进你的终端。', en: 'A complete coding toolkit, right in your terminal.', ja: 'コーディングの道具を、あなたのターミナルへ。' },
    'hero.description.second': { 'zh-CN': '从电脑到 Android，一条命令，然后开始创造。', en: 'From desktop to Android. One command, then create.', ja: 'パソコンから Android まで。ひとつのコマンドで始めよう。' },
    'hero.action': { 'zh-CN': '认识你的搭档', en: 'Meet your partner', ja: '相棒に会う' },
    'hero.docs': { 'zh-CN': '先看看文档', en: 'Read the docs', ja: 'ドキュメント' },
    'hero.note.first': { 'zh-CN': '想法在这里，', en: 'An idea starts here.', ja: 'ここにあるアイデアを、' },
    'hero.note.second': { 'zh-CN': '让它动起来。', en: 'Make it happen.', ja: '動くものに。' },
    'hero.pocket.first': { 'zh-CN': '也能装进', en: 'And yes, it fits', ja: 'ポケットにも' },
    'hero.pocket.second': { 'zh-CN': '你的口袋。', en: 'in your pocket.', ja: '入ります。' },
    'hero.caption': { 'zh-CN': '一个终端。一位搭档。还有你想做的任何事。', en: 'One terminal. One partner. Whatever you want to make.', ja: 'ひとつのターミナル、ひとりの相棒。あとは、あなたが作りたいもの。' },
    'demo.heading': { 'zh-CN': '一个想法，就从这里开始', en: 'Every idea starts somewhere', ja: 'アイデアは、ここから' },
    'demo.badge': { 'zh-CN': '交互演示', en: 'Interactive demo', ja: '操作デモ' },
    'demo.label': { 'zh-CN': '产品演示', en: 'Product demo', ja: '製品デモ' },
    'tab.chat': { 'zh-CN': '会话', en: 'Chat', ja: '会話' },
    'tab.tasks': { 'zh-CN': '任务规划', en: 'Planning', ja: 'タスク計画' },
    'tab.memory': { 'zh-CN': '记忆', en: 'Memory', ja: 'メモリ' },
    'chat.you': { 'zh-CN': '你', en: 'You', ja: 'あなた' },
    'chat.request': { 'zh-CN': '帮我把这个想法，做成一个真正的网站。', en: 'Help me turn this idea into a real website.', ja: 'このアイデアを、動く Web サイトにして。' },
    'chat.response': { 'zh-CN': '好，我们一步一步来。', en: 'Sure. One step at a time.', ja: 'もちろん。ひとつずつ進めましょう。' },
    'chat.detail': { 'zh-CN': '先看项目，再写页面。把复杂的事，拆成能完成的小事。', en: 'Explore the project, then build. Break big ideas into small, doable steps.', ja: 'まずプロジェクトを確認して、ページを作ります。大きなことを、小さなステップに。' },
    'chat.check.structure': { 'zh-CN': '检查项目结构', en: 'Explore the project', ja: 'プロジェクト構成を確認' },
    'chat.check.build': { 'zh-CN': '实现响应式页面', en: 'Build a responsive page', ja: 'レスポンシブなページを作成' },
    'chat.check.verify': { 'zh-CN': '验证，让想法上线', en: 'Verify and bring it to life', ja: '検証して、アイデアを公開' },
    'chat.prompt': { 'zh-CN': '接下来，我们做点什么？', en: 'What should we make next?', ja: '次は、何を作りましょう？' },
    'queue.heading': { 'zh-CN': '先规划，再动手。', en: 'Plan first. Build next.', ja: '計画してから、作ろう。' },
    'queue.pause': { 'zh-CN': '暂停演示', en: 'Pause demo', ja: 'デモを一時停止' },
    'queue.resume': { 'zh-CN': '继续演示', en: 'Resume demo', ja: 'デモを再開' },
    'queue.note': { 'zh-CN': '试试调整顺序。这只是演示，不会运行实际任务。', en: 'Try reordering. This demo does not run real tasks.', ja: '順番を変えてみてください。デモなので、実際のタスクは実行しません。' },
    'queue.pausedNote': { 'zh-CN': '演示已暂停。点击继续，即可调整任务顺序。', en: 'Demo paused. Resume to reorder tasks.', ja: 'デモを停止中です。再開すると順番を変えられます。' },
    'queue.moved': { 'zh-CN': '已将「{task}」移到最后。', en: 'Moved “{task}” to the end.', ja: '「{task}」を最後に移動しました。' },
    'queue.pending': { 'zh-CN': '待开始', en: 'Not started', ja: '未開始' },
    'queue.paused': { 'zh-CN': '已暂停', en: 'Paused', ja: '停止中' },
    'queue.move': { 'zh-CN': '移到最后', en: 'Move to end', ja: '最後に移動' },
    'queue.moveLabel': { 'zh-CN': '将{task}移到最后', en: 'Move {task} to the end', ja: '{task}を最後に移動' },
    'task.structure': { 'zh-CN': '理解项目与需求', en: 'Understand the project', ja: 'プロジェクトと要件を理解' },
    'task.build': { 'zh-CN': '把页面做出来', en: 'Build the page', ja: 'ページを作成' },
    'task.verify': { 'zh-CN': '检查每一个细节', en: 'Check every detail', ja: '細部まで確認' },
    'memory.heading': { 'zh-CN': '不必每次，都从自我介绍开始。', en: 'No need to start from scratch, every time.', ja: '毎回、自己紹介から始めなくても大丈夫。' },
    'memory.project': { 'zh-CN': '项目约定', en: 'Project rules', ja: 'プロジェクトの約束' },
    'memory.preference': { 'zh-CN': '你的偏好', en: 'Preferences', ja: 'あなたの好み' },
    'memory.rules': { 'zh-CN': '使用 TypeScript，保持简单，先写测试。', en: 'Use TypeScript. Keep it simple. Write tests first.', ja: 'TypeScript を使う。シンプルに。まずテストを書く。' },
    'memory.preferences': { 'zh-CN': '少一点样板代码，多一点直接的解决办法。', en: 'Less boilerplate. More straightforward solutions.', ja: '定型コードは少なく、解決策はわかりやすく。' },
    'memory.note.before': { 'zh-CN': '示例记忆 · 用 ', en: 'Example memories · Use ', ja: 'メモリの例 · ' },
    'memory.note.after': { 'zh-CN': ' 管理跨会话的项目上下文。', en: ' to keep project context across sessions.', ja: ' でセッションをまたいだ文脈を管理。' },
    'window.footer': { 'zh-CN': '你的终端，你的工作流', en: 'Your terminal. Your workflow.', ja: 'あなたのターミナル、あなたの進め方。' },
    'window.extensions': { 'zh-CN': 'Pi core + 12 个扩展', en: 'Pi core + 12 extensions', ja: 'Pi core + 12 の拡張' },
    'phone.label': { 'zh-CN': 'Android Termux 产品示意', en: 'Android Termux product illustration', ja: 'Android Termux の製品イメージ' },
    'buddy.alt': { 'zh-CN': '带着小天线的 Axum 搭档', en: 'Your Axum partner with a little antenna', ja: '小さなアンテナの Axum の相棒' },
    'phone.pocket': { 'zh-CN': '口袋里的', en: 'Pocket-sized', ja: 'ポケットの中の' },
    'phone.creativity': { 'zh-CN': '创造力。', en: 'creativity.', ja: '創造力。' },
    'phone.ready': { 'zh-CN': 'Android，准备好了。', en: 'Android. Ready to go.', ja: 'Android、準備完了。' },
    'why.eyebrow': { 'zh-CN': '少一点配置，更多心流', en: 'Less configuration. More flow.', ja: '設定よりも、夢中になれる時間を。' },
    'why.first': { 'zh-CN': '工具应该帮忙。', en: 'Tools should help.', ja: '道具は、助けになるもの。' },
    'why.second': { 'zh-CN': '而不是，成为另一件工作。', en: 'Not become another job.', ja: '新しい仕事を増やすものではなく。' },
    'why.description.first': { 'zh-CN': '不用到处找扩展，也不用从头拼一套工作流。', en: 'No extension hunt. No workflow to assemble from scratch.', ja: '拡張を探し回ったり、仕組みを一から組んだりしなくていい。' },
    'why.description.second': { 'zh-CN': '把时间留给真正值得做的事情。', en: 'Save your time for the things worth making.', ja: '本当に作りたいものに、時間を使おう。' },
    'feature.one.number': { 'zh-CN': '01 / 开箱就绪', en: '01 / READY TO GO', ja: '01 / すぐに使える' },
    'feature.one.first': { 'zh-CN': '一个安装。', en: 'One install.', ja: 'ひとつのインストール。' },
    'feature.one.second': { 'zh-CN': '一整个工具箱。', en: 'A whole toolkit.', ja: 'まるごとの道具箱。' },
    'feature.one.description': { 'zh-CN': 'Pi 编码代理，加上 12 个精选扩展。任务规划、Web 工具、持久记忆和快捷指令，同装同启。', en: 'The Pi coding agent, plus 12 curated extensions. Planning, web tools, persistent memory and shortcuts, installed and launched together.', ja: 'Pi コーディングエージェントと、厳選した 12 の拡張。タスク計画、Web ツール、永続メモリ、ショートカットを一緒に導入。' },
    'feature.one.link': { 'zh-CN': '打开工具箱', en: 'Open the toolkit', ja: '道具箱を開く' },
    'tools.web': { 'zh-CN': 'Web 工具', en: 'Web tools', ja: 'Web ツール' },
    'tools.label': { 'zh-CN': 'Pi 核心与工具一同打包的示意', en: 'Illustration of the Pi core and bundled tools', ja: 'Pi コアと同梱ツールのイメージ' },
    'tools.memory': { 'zh-CN': '持久记忆', en: 'Persistent memory', ja: '永続メモリ' },
    'tools.caption': { 'zh-CN': '都在这里，不用东拼西凑。', en: 'All here. No assembly required.', ja: '全部ここに。組み合わせる手間はなし。' },
    'feature.two.number': { 'zh-CN': '02 / 不限于书桌', en: '02 / BEYOND THE DESK', ja: '02 / デスクの外でも' },
    'feature.two.first': { 'zh-CN': '好想法，', en: 'Good ideas', ja: 'いいアイデアは、' },
    'feature.two.second': { 'zh-CN': '不只发生在电脑前。', en: 'happen anywhere.', ja: 'パソコンの前だけじゃない。' },
    'feature.two.description': { 'zh-CN': 'macOS、Linux、Windows，还有 Android / Termux。同样的工具，同样的命令，换个地方继续创造。', en: 'macOS, Linux, Windows, and Android / Termux. The same tools and commands. A different place to keep creating.', ja: 'macOS、Linux、Windows、そして Android / Termux。同じ道具、同じコマンドで、場所を変えても作り続けられる。' },
    'feature.two.aside': { 'zh-CN': 'Android 是一等支持，不是顺便兼容。', en: 'Android is first-class, not an afterthought.', ja: 'Android も正式サポート。おまけではありません。' },
    'device.computer': { 'zh-CN': '你的电脑', en: 'Your computer', ja: 'あなたのパソコン' },
    'device.phone': { 'zh-CN': '你的手机', en: 'Your phone', ja: 'あなたのスマートフォン' },
    'device.label': { 'zh-CN': '电脑与手机都可以运行 Axum', en: 'Axum runs on computers and phones', ja: 'パソコンでもスマートフォンでも使える Axum' },
    'feature.three.number': { 'zh-CN': '03 / 按你的方式', en: '03 / YOUR WAY', ja: '03 / あなたのやり方で' },
    'feature.three.first': { 'zh-CN': '模型你来选。', en: 'Your model.', ja: 'モデルは、あなたが選ぶ。' },
    'feature.three.second': { 'zh-CN': '节奏你来定。', en: 'Your rhythm.', ja: 'ペースは、あなたが決める。' },
    'feature.three.description': { 'zh-CN': '在本地 Web 界面配置 OpenAI 兼容的 Provider。用熟悉的 MCP 连接工具，让代理融入你的项目，而不是反过来。', en: 'Configure OpenAI-compatible providers in a local web UI. Connect tools with MCP. Make the agent fit your project, not the other way around.', ja: 'ローカルの Web 画面で OpenAI 互換の Provider を設定。MCP で道具をつなぎ、エージェントをあなたのプロジェクトに合わせよう。' },
    'feature.three.link': { 'zh-CN': '了解 Provider 配置', en: 'Configure your provider', ja: 'Provider の設定を見る' },
    'provider.heading': { 'zh-CN': '我的工作方式', en: 'My way of working', ja: '自分の進め方' },
    'provider.selected': { 'zh-CN': '你选择的服务', en: 'Your chosen service', ja: '選んだサービス' },
    'provider.tools': { 'zh-CN': '工具连接', en: 'Tool connections', ja: 'ツール接続' },
    'provider.next': { 'zh-CN': '下一步', en: 'Next step', ja: '次のステップ' },
    'provider.caption': { 'zh-CN': '不替你做决定，只替你省点事。', en: 'Fewer chores. Your decisions.', ja: '決めるのはあなた。手間は、こちらに。' },
    'toolkit.eyebrow': { 'zh-CN': '小工具，大用途', en: 'Little tools. Big possibilities.', ja: '小さな道具、大きな可能性。' },
    'toolkit.first': { 'zh-CN': '那些顺手的事，', en: 'The handy things,', ja: '便利なことは、' },
    'toolkit.second': { 'zh-CN': '已经替你想好了。', en: 'already thought through.', ja: 'もう用意してあります。' },
    'tool.plan.title': { 'zh-CN': '先把路想清楚', en: 'Find your next step', ja: 'まず、道筋を考える' },
    'tool.plan.before': { 'zh-CN': '用 ', en: 'Use ', ja: '' },
    'tool.plan.after': { 'zh-CN': ' 梳理任务，把下一步变得明确。', en: ' to organize tasks and make the next step clear.', ja: ' でタスクを整理し、次の一歩を明確に。' },
    'tool.memory.title': { 'zh-CN': '记得你在做什么', en: 'Keep the context', ja: '文脈を覚えておく' },
    'tool.memory.before': { 'zh-CN': '用 ', en: 'Use ', ja: '' },
    'tool.memory.after': { 'zh-CN': ' 保存项目上下文，跨会话继续。', en: ' to carry project context across sessions.', ja: ' でプロジェクトの文脈を保存。次の会話にも。' },
    'tool.web.title': { 'zh-CN': '需要的时候，查一查', en: 'Look it up', ja: '必要なときに、調べる' },
    'tool.web.description': { 'zh-CN': '搜索、网页提取与内容整理，Web 工具就在手边。', en: 'Search, extract pages and organize findings. Web tools are right at hand.', ja: '検索、ページの読み取り、情報の整理。Web ツールはすぐそばに。' },
    'tool.mcp.title': { 'zh-CN': '和现有工具合拍', en: 'Connect your tools', ja: 'いつもの道具とつながる' },
    'tool.mcp.before': { 'zh-CN': '用 ', en: 'Use ', ja: '' },
    'tool.mcp.after': { 'zh-CN': ' 接入项目需要的 MCP 服务。', en: ' to connect the MCP services your project needs.', ja: ' で必要な MCP サービスに接続。' },
    'tool.todo.title': { 'zh-CN': '进度不用猜', en: 'See what is happening', ja: '進み具合が見える' },
    'tool.todo.description': { 'zh-CN': '结构化 Todo，把任务和正在做的事清楚地列出来。', en: 'Structured todos show the tasks and what is in progress.', ja: '構造化された Todo で、タスクと今やっていることを見やすく。' },
    'tool.config.title': { 'zh-CN': '配置，不用翻文件', en: 'Configure without digging', ja: 'ファイルを探さず、設定' },
    'tool.config.description': { 'zh-CN': 'Provider、重试、提示词，在本地 Web 界面管理。', en: 'Manage providers, retries and prompts in a local web UI.', ja: 'Provider、リトライ、プロンプトをローカルの Web 画面で管理。' },
    'start.buddy': { 'zh-CN': 'Axum 搭档在等你', en: 'Your Axum partner is ready', ja: 'Axum の相棒が待っています' },
    'start.eyebrow': { 'zh-CN': '下一件好玩的事，从这里开始', en: 'Your next good idea starts here', ja: '次のおもしろいことは、ここから。' },
    'start.title': { 'zh-CN': '好了，动手吧。', en: 'All right. Let’s make.', ja: 'さあ、作ろう。' },
    'start.description': { 'zh-CN': '装好你的搭档。打开终端。剩下的，一起做。', en: 'Install your partner. Open a terminal. We’ll do the rest together.', ja: '相棒をインストールして、ターミナルを開こう。あとは、一緒に。' },
    'install.label': { 'zh-CN': '选择安装平台', en: 'Choose your platform', ja: 'インストール先を選択' },
    'install.desktop': { 'zh-CN': '在终端中安装。需要 Node.js ≥ 22.19.0 和 npm ≥ 9。', en: 'Install in your terminal. Requires Node.js ≥ 22.19.0 and npm ≥ 9.', ja: 'ターミナルでインストール。Node.js ≥ 22.19.0 と npm ≥ 9 が必要です。' },
    'install.windows': { 'zh-CN': '在 PowerShell 中安装。需要 Node.js ≥ 22.19.0 和 npm ≥ 9。', en: 'Install in PowerShell. Requires Node.js ≥ 22.19.0 and npm ≥ 9.', ja: 'PowerShell でインストール。Node.js ≥ 22.19.0 と npm ≥ 9 が必要です。' },
    'install.android': { 'zh-CN': '先安装 Termux，运行 pkg install nodejs，再复制下方命令。需要 Node.js ≥ 22.19.0。', en: 'Install Termux, run pkg install nodejs, then copy the command below. Requires Node.js ≥ 22.19.0.', ja: 'Termux を入れ、pkg install nodejs を実行してから下のコマンドをコピー。Node.js ≥ 22.19.0 が必要です。' },
    'install.node': { 'zh-CN': '安装 Node.js ↗', en: 'Get Node.js ↗', ja: 'Node.js を入手 ↗' },
    'install.termux': { 'zh-CN': '获取 Termux ↗', en: 'Get Termux ↗', ja: 'Termux を入手 ↗' },
    'install.next': { 'zh-CN': '然后，运行 ', en: 'Then run ', ja: '次に実行：' },
    'install.copy': { 'zh-CN': '复制安装命令', en: 'Copy installation command', ja: 'インストールコマンドをコピー' },
    'start.note.before': { 'zh-CN': '准备配置模型？运行 ', en: 'Ready to choose a model? Run ', ja: 'モデルを設定するには ' },
    'start.note.after': { 'zh-CN': '，添加你的 Provider。', en: ' and add your provider.', ja: ' を実行し、Provider を追加。' },
    'start.guide': { 'zh-CN': '完整安装指南 ↗', en: 'Full installation guide ↗', ja: 'インストールガイド ↗' },
    'footer.caption': { 'zh-CN': '为想做点什么的人，准备的工具。', en: 'Tools for people who want to make something.', ja: '何かを作りたい人のための道具。' },
    'footer.docs': { 'zh-CN': '文档 ↗', en: 'Docs ↗', ja: 'ドキュメント ↗' },
    'footer.license': { 'zh-CN': 'License ↗', en: 'License ↗', ja: 'ライセンス ↗' },
    'footer.made': { 'zh-CN': '基于 Pi，为你而造。', en: 'Built on Pi. Made for you.', ja: 'Pi を基に。あなたのために。' },
    'theme.light': { 'zh-CN': '切换到浅色主题', en: 'Switch to light theme', ja: 'ライトテーマに切り替え' },
    'theme.dark': { 'zh-CN': '切换到深色主题', en: 'Switch to dark theme', ja: 'ダークテーマに切り替え' },
    'theme.unavailable': { 'zh-CN': '（当前浏览器不支持保存主题）', en: ' (Theme cannot be saved in this browser)', ja: '（このブラウザーではテーマを保存できません）' },
    'copy.success': { 'zh-CN': '已复制。到终端粘贴，即可安装。', en: 'Copied. Paste into your terminal to install.', ja: 'コピーしました。ターミナルに貼り付けてインストール。' },
    'copy.error': { 'zh-CN': '浏览器未允许复制。已选中命令，请长按或按 Ctrl+C 复制。', en: 'Copy was not allowed. The command is selected; long-press or use Ctrl+C to copy.', ja: 'コピーが許可されませんでした。選択したコマンドを長押し、または Ctrl+C でコピーしてください。' },
  };
  const documents = {
    'zh-CN': { file: 'README.zh-CN.md', start: '快速开始', provider: '配置-provider', og: 'zh_CN' },
    en: { file: 'README.md', start: 'quick-start', provider: 'configure-a-provider', og: 'en_US' },
    ja: { file: 'README.ja.md', start: 'クイックスタート', provider: 'provider-の設定', og: 'ja_JP' },
  };
  let language;

  function resolveLanguage() {
    const pageLanguage = document.documentElement.dataset.pageLanguage;
    if (Object.hasOwn(documents, pageLanguage)) return pageLanguage;
    const preferences = navigator.languages?.length ? navigator.languages : [navigator.language];
    for (const preference of preferences) {
      const base = preference.toLowerCase().split('-')[0];
      if (base === 'zh') return 'zh-CN';
      if (base === 'en' || base === 'ja') return base;
    }
    return 'en';
  }

  function t(key, replacements = {}) {
    let translated = messages[key][language];
    for (const [name, value] of Object.entries(replacements)) {
      translated = translated.replaceAll(`{${name}}`, value);
    }
    return translated;
  }

  function applyLanguage() {
    const nextLanguage = resolveLanguage();
    if (nextLanguage === language) return;
    language = nextLanguage;
    document.documentElement.lang = language;
    for (const element of document.querySelectorAll('[data-i18n]')) {
      const translated = t(element.dataset.i18n);
      if (element.textContent !== translated) element.textContent = translated;
    }
    for (const attribute of ['aria-label', 'alt', 'title', 'content']) {
      for (const element of document.querySelectorAll(`[data-i18n-${attribute}]`)) {
        element.setAttribute(attribute, t(element.getAttribute(`data-i18n-${attribute}`)));
      }
    }
    const localizedDocument = documents[language];
    for (const link of document.querySelectorAll('[data-doc-link]')) {
      const section = link.dataset.docLink;
      const anchor = section === 'readme' ? '' : `#${localizedDocument[section]}`;
      link.href = `https://github.com/SakuraByteCore/AxumAgent/blob/main/${localizedDocument.file}${anchor}`;
    }
    document.querySelector('meta[property="og:locale"]').content = localizedDocument.og;
    const structuredData = document.getElementById('site-structured-data');
    if (structuredData) {
      const schema = JSON.parse(structuredData.textContent);
      const page = schema['@graph'].find(node => node['@type'] === 'WebPage');
      page.name = t('meta.title');
      page.description = t('meta.description');
      page.inLanguage = language;
      schema['@graph'].find(node => node['@type'] === 'SoftwareSourceCode').description = t('meta.description');
      structuredData.textContent = JSON.stringify(schema).replaceAll('<', '\\u003c');
    }
    window.dispatchEvent(new CustomEvent('axum-language-change', { detail: { language } }));
  }

  window.axumI18n = { t, applyLanguage, get language() { return language; } };
  applyLanguage();
  for (const event of ['languagechange', 'focus', 'pageshow']) window.addEventListener(event, applyLanguage);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') applyLanguage();
  });
})();
