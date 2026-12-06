import { acknowledgeReminder, snoozeReminder, type Snooze } from '../data/store';
import type { Language } from '../types';

export default function ReminderActions({ id, lang }: { id: string; lang: Language }) {
  const ja = lang === 'ja';
  return (
    <span className="inline-form">
      <button onClick={() => acknowledgeReminder(id)}>{ja ? '確認済み' : 'Acknowledge'}</button>
      <select aria-label={ja ? '延期' : 'Snooze'} value="" onChange={(event) => {
        const delay = event.target.value as Snooze | '';
        if (delay) snoozeReminder(id, delay);
      }}>
        <option value="" disabled>{ja ? '延期' : 'Snooze'}</option>
        <option value="10m">{ja ? '10分後' : 'In 10 minutes'}</option>
        <option value="1h">{ja ? '1時間後' : 'In 1 hour'}</option>
        <option value="tomorrow">{ja ? '明日9時' : 'Tomorrow at 9 AM'}</option>
      </select>
    </span>
  );
}
