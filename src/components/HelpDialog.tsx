import { useMemo, useState } from 'react';
import type { Language } from '../types';

interface Section {
  id: string;
  titleJa: string;
  titleEn: string;
  itemsJa: string[];
  itemsEn: string[];
}

const SECTIONS: Section[] = [
  {
    id: 'start',
    titleJa: 'はじめに',
    titleEn: 'Getting started',
    itemsJa: [
      '左のサイドバーからプロジェクトを選ぶと、そのプロジェクトの画面が開きます。',
      '上部のタブでビュー（カンバン／ツリー／テーブル／タイムライン／カレンダー）を切り替えられます。どのビューでも同じタスクデータを表示します。',
      'タスクをクリックすると右側に詳細パネルが開き、画面を移動せずに編集できます。',
    ],
    itemsEn: [
      'Pick a project in the left sidebar to open it.',
      'Switch views (Kanban / Tree / Table / Timeline / Calendar) with the tabs at the top. Every view shows the same task data.',
      'Click a task to open its detail panel on the right and edit without leaving the screen.',
    ],
  },
  {
    id: 'add',
    titleJa: 'タスクの追加',
    titleEn: 'Adding tasks',
    itemsJa: [
      'キーボードの n キー、コマンドパレット（Ctrl+K）の「新しいタスクを追加」、カンバンのステータス列下部の「＋ タスク追加」ボタンから追加ウィンドウが開きます。',
      '追加ウィンドウではタスク名・プロジェクト・ステータス・優先度・開始日・終了日を設定できます。「今日」「今週」ボタンで日付をまとめて入れられます。',
      'Enterで追加、Escで閉じます。日本語入力の変換中のEnterでは追加されません。',
      '列のボタンから開くと、そのステータスが選択済みになります。',
    ],
    itemsEn: [
      'Open the add window with the n key, "New task" in the command palette (Ctrl+K), or the "+ Add task" button at the bottom of a Kanban column.',
      'Set title, project, status, priority, start and due dates. Today / This week presets fill dates at once.',
      'Enter adds, Esc closes. Enter during IME composition does not submit.',
      'Opening from a column preselects that status.',
    ],
  },
  {
    id: 'views',
    titleJa: 'ビューの使い分け',
    titleEn: 'Choosing a view',
    itemsJa: [
      'カンバン：ステータスごとの列で進捗を俯瞰。カードはドラッグ＆ドロップで移動でき、列見出しには平均進捗バーが表示されます。',
      'ツリー：親子関係の階層表示。大きなタスクを分解して管理するのに向いています。',
      'テーブル：期限・優先度・進捗を一覧で比較。並び替えやフィルターと組み合わせると便利です。',
      'タイムライン：開始日〜終了日のゲージで期間を可視化。日付が入っているタスクが表示されます。',
      'カレンダー：期限ベースで月表示。今日・明日の期限は相対表示（「今日」「明日」「3日後」など）でも確認できます。',
    ],
    itemsEn: [
      'Kanban: status columns at a glance, drag & drop cards, average progress per column.',
      'Tree: parent/child hierarchy for breaking down large tasks.',
      'Table: compare due dates, priority and progress in a list.',
      'Timeline: start-to-due bars for dated tasks.',
      'Calendar: month view by due date, with relative labels like Today / Tomorrow.',
    ],
  },
  {
    id: 'header',
    titleJa: 'プロジェクト見出しと付箋メモ',
    titleEn: 'Project header & sticky notes',
    itemsJa: [
      '各プロジェクト画面の上部には見出しと説明が表示されます。説明はクリックで編集でき、URLを書くと自動でリンクになります。',
      '「＋ メモを貼る」で付箋メモを追加できます。メモ内のURLもリンクになり、[表示名](URL) 記法で表示名付きリンクも埋め込めます。右上の✕で剥がせます。',
      'リポジトリや参考資料のリンク、週の重点などを貼っておくと、プロジェクトを開くたびに確認できます。',
      '「💡 アイデアハブから貼る」で情報・アイデアハブのドキュメントも付箋として貼れます。タイトルと抜粋が常に最新で表示され、クリックでそのドキュメントが開きます。アイデアハブ側の「📌 プロジェクトに貼る」からも貼れます。',
    ],
    itemsEn: [
      'Each project screen shows a header and description. Click the description to edit; URLs become links automatically.',
      'Pin sticky notes with "+ Add a note". URLs inside notes become links too; remove with the ×.',
      'Pin repository links, references, or this week\'s focus so they are visible every time you open the project.',
    ],
  },
  {
    id: 'palette',
    titleJa: 'コマンドパレットと検索',
    titleEn: 'Command palette & search',
    itemsJa: [
      'Ctrl+K（MacはCmd+K）でコマンドパレットが開きます。ビュー切替・プロジェクト移動・タスクを開く・新規タスクを検索して実行できます。',
      '十字キー（↑↓）で選択、Enterで実行、Escで閉じます。選択が見切れると自動でスクロールします。',
      '/ キーで上部の検索欄へ移動します。',
    ],
    itemsEn: [
      'Ctrl+K (Cmd+K on Mac) opens the command palette: switch views, jump to projects, open tasks, create tasks.',
      'Arrow keys move, Enter runs, Esc closes. The list auto-scrolls to keep the selection visible.',
      'Press / to jump to the search box.',
    ],
  },
  {
    id: 'docs',
    titleJa: '情報・アイデアハブ',
    titleEn: 'Info / Idea Hub',
    itemsJa: [
      'Markdown／HTMLのドキュメントをフォルダで整理して保存できます。',
      'ドキュメントはタスクとリンクでき、タスク詳細からも開けます。',
      '設計メモや調査結果など、タスクに収まらない情報の置き場所です。',
    ],
    itemsEn: [
      'Store Markdown/HTML documents in folders.',
      'Documents can be linked to tasks and opened from task details.',
      'A home for design notes and research that do not fit in a task.',
    ],
  },
  {
    id: 'sync',
    titleJa: 'アカウントと同期',
    titleEn: 'Account & sync',
    itemsJa: [
      'アカウントなしでもこの端末内だけで使えます。データは自動で保存されます。',
      'アカウントを作成・ログインすると、Windows版・ブラウザ版・スマートフォン間でデータが同期されます。',
      '左下のアカウントアイコンからいつでも設定できます。競合が起きた場合は確認ダイアログで選べます。',
    ],
    itemsEn: [
      'Works locally without an account; data saves automatically.',
      'Sign in to sync across Windows, browser and phone.',
      'Set it up anytime from the account icon at bottom left. Conflicts ask you to choose.',
    ],
  },
  {
    id: 'faq',
    titleJa: 'よくある質問',
    titleEn: 'FAQ',
    itemsJa: [
      'タスクが見つからない：フィルターが有効になっていないか、上部の「フィルター」ボタンで確認してください。検索（/ キー）でも探せます。',
      '期限の色が赤い：期限超過です。「⚠ 期限超過」と表示され、今日が期限のものは下線が付きます。',
      '間違えて削除した：削除前に確認ダイアログが出ます。バックアップは設定からエクスポートできます。',
      'ご意見・不具合報告：設定画面のご意見フォームから送れます。',
    ],
    itemsEn: [
      'Cannot find a task: check active filters, or search with the / key.',
      'Red due date means overdue; due today is underlined.',
      'Deletions ask for confirmation; export a backup from Settings.',
      'Feedback: use the feedback form in Settings.',
    ],
  },
];

const SHORTCUTS: Array<[string, string, string]> = [
  ['Ctrl + K', 'コマンドパレット', 'Command palette'],
  ['n', 'タスク追加ウィンドウ', 'New task window'],
  ['/', '検索欄へ移動', 'Jump to search'],
  ['1 – 6', 'ビュー切替', 'Switch view'],
  ['?', 'このヘルプ', 'This help'],
  ['Esc', '閉じる', 'Close'],
];

export default function HelpDialog({ lang, onClose }: { lang: Language; onClose: () => void }) {
  const ja = lang === 'ja';
  const [query, setQuery] = useState('');
  const [activeId, setActiveId] = useState(SECTIONS[0].id);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return SECTIONS;
    return SECTIONS.filter((section) => {
      const hay = [section.titleJa, section.titleEn, ...section.itemsJa, ...section.itemsEn]
        .join('\n')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [query]);

  const active = visible.find((s) => s.id === activeId) ?? visible[0];

  return (
    <div className="dialog-backdrop" onClick={onClose}>
      <div
        className="dialog help-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={ja ? 'ヘルプ' : 'Help'}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === 'Escape') onClose();
        }}
      >
        <div className="help-header">
          <h3>{ja ? 'ヘルプ' : 'Help'}</h3>
          <input
            autoFocus
            placeholder={ja ? 'ヘルプを検索' : 'Search help'}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <button className="icon-btn" title={ja ? '閉じる' : 'Close'} onClick={onClose}>✕</button>
        </div>
        <div className="help-body">
          <nav className="help-nav">
            {visible.map((section) => (
              <button
                key={section.id}
                className={active?.id === section.id ? 'help-nav-item active' : 'help-nav-item'}
                onClick={() => setActiveId(section.id)}
              >
                {ja ? section.titleJa : section.titleEn}
              </button>
            ))}
            <button
              className={activeId === 'shortcuts' && !query ? 'help-nav-item active' : 'help-nav-item'}
              onClick={() => { setQuery(''); setActiveId('shortcuts'); }}
            >
              {ja ? 'キーボードショートカット' : 'Keyboard shortcuts'}
            </button>
          </nav>
          <div className="help-content">
            {activeId === 'shortcuts' && !query ? (
              <>
                <h4>{ja ? 'キーボードショートカット' : 'Keyboard shortcuts'}</h4>
                <table className="shortcut-help-table">
                  <tbody>
                    {SHORTCUTS.map(([key, jaLabel, enLabel]) => (
                      <tr key={key}>
                        <td><kbd>{key}</kbd></td>
                        <td>{ja ? jaLabel : enLabel}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </>
            ) : active ? (
              <>
                <h4>{ja ? active.titleJa : active.titleEn}</h4>
                <ul>
                  {(ja ? active.itemsJa : active.itemsEn).map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </>
            ) : (
              <p className="muted">{ja ? '該当するヘルプがありません' : 'No matching help topics'}</p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
