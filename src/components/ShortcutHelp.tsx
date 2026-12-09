import type { Language } from '../types';
import { t } from '../i18n';

/** `?` キーで表示するショートカット一覧パネル。Esc・外側クリックで閉じる（App側で制御）。 */
export default function ShortcutHelp({
  lang,
  onClose,
}: {
  lang: Language;
  onClose: () => void;
}) {
  const rows: Array<[string, string]> = [
    ['Ctrl + K', lang === 'ja' ? 'コマンドパレット' : 'Command palette'],
    ['n', t(lang, 'shortcutNewTask')],
    ['/', t(lang, 'shortcutSearch')],
    ['1 – 6', t(lang, 'shortcutSwitchView')],
    ['Esc', t(lang, 'shortcutClose')],
    ['?', t(lang, 'shortcutHelp')],
  ];
  return (
    <div className="shortcut-help-backdrop" onClick={onClose}>
      <div
        className="shortcut-help panel"
        role="dialog"
        aria-label={t(lang, 'shortcuts')}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="shortcut-help-header">
          <strong>{t(lang, 'shortcuts')}</strong>
          <button className="icon-btn" title={t(lang, 'close')} onClick={onClose}>
            ✕
          </button>
        </div>
        <table className="shortcut-help-table">
          <tbody>
            {rows.map(([key, label]) => (
              <tr key={key}>
                <td>
                  <kbd>{key}</kbd>
                </td>
                <td>{label}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
