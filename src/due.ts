// 期限の相対表示と状態判定。色だけに頼らず文字でも判別できるようにする。
export interface DueInfo {
  /** 相対表示（今日 / 明日 / 3日後 / 2日超過 など） */
  relative: string;
  overdue: boolean;
  today: boolean;
}

export function dueInfo(dueDate: string, lang: 'ja' | 'en', done = false): DueInfo {
  const todayStr = new Date().toLocaleDateString('en-CA'); // YYYY-MM-DD（ローカル）
  const diff = Math.round(
    (Date.parse(`${dueDate}T00:00:00`) - Date.parse(`${todayStr}T00:00:00`)) / 86400000,
  );
  const ja = lang === 'ja';
  let relative: string;
  if (diff === 0) relative = ja ? '今日' : 'Today';
  else if (diff === 1) relative = ja ? '明日' : 'Tomorrow';
  else if (diff === -1) relative = ja ? '昨日' : 'Yesterday';
  else if (diff > 1) relative = ja ? `${diff}日後` : `in ${diff}d`;
  else relative = ja ? `${-diff}日超過` : `${-diff}d overdue`;
  return { relative, overdue: diff < 0 && !done, today: diff === 0 && !done };
}
