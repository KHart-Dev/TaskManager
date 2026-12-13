import type { AppData } from './types';
import { getData, putVaultNote, uid } from './data/store';
import { documentToMarkdown, parseNote, safeName, tasksToMarkdown } from './vaultMarkdown';

interface DirectoryHandleLike {
  getDirectoryHandle: (name: string, options?: { create?: boolean }) => Promise<DirectoryHandleLike>;
  getFileHandle: (name: string, options?: { create?: boolean }) => Promise<{
    createWritable: () => Promise<{ write: (data: string) => Promise<void>; close: () => Promise<void> }>;
  }>;
}

async function writeFile(dir: DirectoryHandleLike, name: string, content: string): Promise<void> {
  const handle = await dir.getFileHandle(name, { create: true });
  const writable = await handle.createWritable();
  await writable.write(content);
  await writable.close();
}

function downloadText(filename: string, content: string): void {
  const blob = new Blob([content], { type: 'text/markdown' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

/**
 * Vault フォルダへ書き出す。フォルダ選択が使える環境では
 * 「Lattice/アイデアハブ/<フォルダ名>/<タイトル>.md」と「Lattice/タスク一覧.md」を作る。
 * 使えない環境では結合した1ファイルをダウンロードする。
 */
export async function exportToVault(data: AppData): Promise<'folder' | 'download'> {
  const picker = (window as unknown as {
    showDirectoryPicker?: () => Promise<DirectoryHandleLike>;
  }).showDirectoryPicker;
  if (picker) {
    const root = await picker();
    const latticeDir = await root.getDirectoryHandle('Lattice', { create: true });
    const docsDir = await latticeDir.getDirectoryHandle('アイデアハブ', { create: true });
    for (const doc of data.documents) {
      const folder = data.folders.find((f) => f.id === doc.folderId);
      const dir = folder
        ? await docsDir.getDirectoryHandle(safeName(folder.name), { create: true })
        : docsDir;
      await writeFile(dir, `${safeName(doc.title)}.md`, documentToMarkdown(data, doc));
    }
    await writeFile(latticeDir, 'タスク一覧.md', tasksToMarkdown(data));
    return 'folder';
  }
  const combined = data.documents
    .map((doc) => documentToMarkdown(data, doc))
    .join('\n---\n\n');
  downloadText('lattice-obsidian-export.md', `${combined}\n\n---\n\n${tasksToMarkdown(data)}`);
  return 'download';
}

/** Vault の .md ファイルを取り込む。lattice_id が一致すれば更新、なければ新規作成。 */
export async function importFromVault(
  files: FileList | File[],
): Promise<{ created: number; updated: number }> {
  let created = 0;
  let updated = 0;
  for (const file of Array.from(files)) {
    if (!/\.md$/i.test(file.name)) continue;
    const { format: _format, ...note } = parseNote(file.name, await file.text());
    const existing = getData().documents.find((doc) => doc.id === note.latticeId);
    putVaultNote(note, existing?.id ?? uid(), false);
    if (existing) updated += 1;
    else created += 1;
  }
  return { created, updated };
}
