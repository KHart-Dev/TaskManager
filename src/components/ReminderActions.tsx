import { acknowledgeReminder, snoozeReminder, type Snooze } from '../data/store';
import type { Language } from '../types';
import { t } from '../i18n';

export default function ReminderActions({ id, lang }: { id: string; lang: Language }) {
  return (
    <span className="inline-form">
      <button onClick={() => acknowledgeReminder(id)}>{t(lang, 'acknowledge')}</button>
      <select aria-label={t(lang, 'snooze')} value="" onChange={(event) => {
        const delay = event.target.value as Snooze | '';
        if (delay) snoozeReminder(id, delay);
      }}>
        <option value="" disabled>{t(lang, 'snooze')}</option>
        <option value="10m">{t(lang, 'snooze10m')}</option>
        <option value="1h">{t(lang, 'snooze1h')}</option>
        <option value="tomorrow">{t(lang, 'snoozeTomorrow')}</option>
      </select>
    </span>
  );
}
