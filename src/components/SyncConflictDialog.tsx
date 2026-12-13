import type { Language } from '../types';
import { localeOf, t, tf } from '../i18n';
import { resolveConflict, useSyncState } from '../data/sync';

interface Props {
  lang: Language;
}

/** 同期競合時に、サーバーとこの端末のどちらを採用するか選ばせるダイアログ。 */
export default function SyncConflictDialog({ lang }: Props) {
  const sync = useSyncState();
  const conflict = sync.conflict;
  if (!conflict) return null;

  const formatTime = (iso: string | null) =>
    iso ? new Date(iso).toLocaleString(localeOf(lang)) : t(lang, 'syncUnknownTime');

  return (
    <div className="dialog-backdrop" role="presentation">
      <div className="dialog" role="alertdialog" aria-modal="true" aria-label={t(lang, 'syncConflictTitle')}>
        <h3>{t(lang, 'syncConflictTitle')}</h3>
        <p>{t(lang, 'syncConflictNote')}</p>
        {conflict.changedSinceReview && <p role="status">{t(lang, 'syncConflictUpdated')}</p>}
        <div className="conflict-options">
          <section className="panel">
            <h4>{t(lang, 'syncServerData')}</h4>
            <p className="muted">
              {tf(lang, 'syncUpdatedAt', { time: formatTime(conflict.serverUpdatedAt) })}
              <br />
              {tf(lang, 'syncTaskCount', { count: conflict.serverTaskCount })}
            </p>
            <button disabled={sync.status === 'syncing'} onClick={() => void resolveConflict('server')}>
              {t(lang, 'useServerData')}
            </button>
          </section>
          <section className="panel">
            <h4>{t(lang, 'syncLocalData')}</h4>
            <p className="muted">
              {tf(lang, 'syncUpdatedAt', { time: formatTime(conflict.localUpdatedAt) })}
              <br />
              {tf(lang, 'syncTaskCount', { count: conflict.localTaskCount })}
            </p>
            <button disabled={sync.status === 'syncing'} onClick={() => void resolveConflict('local')}>
              {t(lang, 'useLocalData')}
            </button>
          </section>
        </div>
        {sync.errorMessage && <p className="error-box" role="alert">{sync.errorMessage}</p>}
      </div>
    </div>
  );
}
