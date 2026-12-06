// Markdown → HTML 変換（見出し・強調・打ち消し・コード・リンク・画像・
// リスト（ネスト／番号付き／チェックリスト）・テーブル・引用・水平線・コードブロック）。
// 生 HTML はエスケープする。生成した HTML は必ず DOMPurify でサニタイズして表示すること。
// 完全な CommonMark 実装ではない（参照リンク・Setext見出し・HTMLブロック等は未対応）。

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}


function inline(s: string): string {
  // コードスパン内は変換しないよう先に退避する
  const codeSpans: string[] = [];
  let out = s.replace(/`([^`]+)`/g, (_m, code: string) => {
    codeSpans.push(`<code>${escapeHtml(code)}</code>`);
    return `\u0000${codeSpans.length - 1}\u0000`;
  });
  out = escapeHtml(out);
  // 画像 ![alt](url)（http/https のみ）
  out = out.replace(
    /!\[([^\]]*)\]\((https?:[^)\s]+)\)/g,
    '<img src="$2" alt="$1" />',
  );
  // リンク [text](url)（http/https/mailto のみ。javascript: 等は無効化）
  out = out.replace(
    /\[([^\]]+)\]\(((?:https?:|mailto:)[^)\s]+)\)/g,
    '<a href="$2" target="_blank" rel="noreferrer">$1</a>',
  );
  out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  out = out.replace(/__([^_]+)__/g, '<strong>$1</strong>');
  out = out.replace(/\*([^*]+)\*/g, '<em>$1</em>');
  out = out.replace(/~~([^~]+)~~/g, '<del>$1</del>');
  out = out.replace(/\u0000(\d+)\u0000/g, (_m, i: string) => codeSpans[Number(i)]);
  return out;
}

interface ListItem {
  indent: number;
  ordered: boolean;
  text: string;
  checked: boolean | null; // チェックリストの場合のみ
}

function parseListItem(line: string): ListItem | null {
  const m = line.match(/^(\s*)([-*+]|\d+[.)])\s+(.*)$/);
  if (!m) return null;
  const indent = m[1].replace(/\t/g, '  ').length;
  const ordered = /^\d/.test(m[2]);
  let text = m[3];
  let checked: boolean | null = null;
  const check = text.match(/^\[([ xX])\]\s+(.*)$/);
  if (check && !ordered) {
    checked = check[1].toLowerCase() === 'x';
    text = check[2];
  }
  return { indent, ordered, text, checked };
}

/** インデントに基づくネストリストを HTML 化する。 */
function renderList(items: ListItem[]): string {
  let html = '';
  const stack: Array<{ indent: number; ordered: boolean }> = [];
  const closeTo = (indent: number) => {
    while (stack.length > 0 && stack[stack.length - 1].indent > indent) {
      html += stack.pop()?.ordered ? '</ol>' : '</ul>';
    }
  };
  for (const item of items) {
    closeTo(item.indent);
    const top = stack[stack.length - 1];
    if (!top || top.indent < item.indent) {
      stack.push({ indent: item.indent, ordered: item.ordered });
      html += item.ordered ? '<ol>' : '<ul>';
    } else if (top.ordered !== item.ordered) {
      html += top.ordered ? '</ol>' : '</ul>';
      stack[stack.length - 1] = { indent: item.indent, ordered: item.ordered };
      html += item.ordered ? '<ol>' : '<ul>';
    }
    if (item.checked !== null) {
      html += `<li class="task-list-item"><input type="checkbox" disabled${item.checked ? ' checked' : ''} /> ${inline(item.text)}</li>`;
    } else {
      html += `<li>${inline(item.text)}</li>`;
    }
  }
  closeTo(-1);
  return html;
}

function splitTableRow(line: string): string[] {
  let s = line.trim();
  if (s.startsWith('|')) s = s.slice(1);
  if (s.endsWith('|')) s = s.slice(0, -1);
  return s.split('|').map((c) => c.trim());
}

function isTableSeparator(line: string): boolean {
  const cells = splitTableRow(line);
  return cells.length > 0 && cells.every((c) => /^:?-{1,}:?$/.test(c));
}

function tableAlign(cell: string): string {
  if (cell.startsWith(':') && cell.endsWith(':')) return ' style="text-align:center"';
  if (cell.endsWith(':')) return ' style="text-align:right"';
  return '';
}

export function markdownToHtml(md: string): string {
  const lines = md.split(/\r?\n/);
  const html: string[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    // コードブロック
    if (/^\s*```/.test(line)) {
      const buf: string[] = [];
      i++;
      while (i < lines.length && !/^\s*```/.test(lines[i])) {
        buf.push(lines[i]);
        i++;
      }
      i++; // 閉じフェンス（無ければ末尾で終了）
      html.push(`<pre><code>${escapeHtml(buf.join('\n'))}</code></pre>`);
      continue;
    }

    if (line.trim() === '') {
      i++;
      continue;
    }

    // 見出し
    const heading = line.match(/^(#{1,6})\s+(.*?)\s*#*\s*$/);
    if (heading) {
      const level = heading[1].length;
      html.push(`<h${level}>${inline(heading[2])}</h${level}>`);
      i++;
      continue;
    }

    // 水平線
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) {
      html.push('<hr />');
      i++;
      continue;
    }

    // テーブル（ヘッダー行＋区切り行）
    if (line.includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1])) {
      const headers = splitTableRow(line);
      const aligns = splitTableRow(lines[i + 1]).map(tableAlign);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim() !== '' && lines[i].includes('|')) {
        rows.push(splitTableRow(lines[i]));
        i++;
      }
      const head = headers
        .map((h, idx) => `<th${aligns[idx] ?? ''}>${inline(h)}</th>`)
        .join('');
      const body = rows
        .map(
          (row) =>
            '<tr>' +
            headers
              .map((_, idx) => `<td${aligns[idx] ?? ''}>${inline(row[idx] ?? '')}</td>`)
              .join('') +
            '</tr>',
        )
        .join('');
      html.push(`<table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`);
      continue;
    }

    // 引用（連続行をまとめ、内部を再帰変換）
    if (/^\s*>\s?/.test(line)) {
      const buf: string[] = [];
      while (i < lines.length && /^\s*>\s?/.test(lines[i])) {
        buf.push(lines[i].replace(/^\s*>\s?/, ''));
        i++;
      }
      html.push(`<blockquote>${markdownToHtml(buf.join('\n'))}</blockquote>`);
      continue;
    }

    // リスト（ネスト含む連続行）
    if (parseListItem(line)) {
      const items: ListItem[] = [];
      while (i < lines.length) {
        const item = parseListItem(lines[i]);
        if (!item) break;
        items.push(item);
        i++;
      }
      html.push(renderList(items));
      continue;
    }

    // 段落（連続行を <br> でつなぐ）
    const buf: string[] = [line.trim()];
    i++;
    while (
      i < lines.length &&
      lines[i].trim() !== '' &&
      !/^\s*```/.test(lines[i]) &&
      !/^(#{1,6})\s+/.test(lines[i]) &&
      !/^\s*>\s?/.test(lines[i]) &&
      !parseListItem(lines[i]) &&
      !/^\s*([-*_])(\s*\1){2,}\s*$/.test(lines[i]) &&
      !(lines[i].includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1]))
    ) {
      buf.push(lines[i].trim());
      i++;
    }
    html.push(`<p>${buf.map(inline).join('<br />')}</p>`);
  }

  return html.join('\n');
}

