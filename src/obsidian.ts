import type { AppData } from './types';
import { createDocument, createFolder, updateDocument } from './data/store';

/**
 * Obsidian Vault 連携。
 * アイデアハブのドキュメントとタスク一覧を Markdown として Vault フォルダへ書き出し、
 * Vault の .md ファイルを取り込む。frontmatter の lattice_id で同一ドキュメントを識別する。
 */

function safeName(name: string): string {
  return name.replace(/[\\/:*?"<>|]/g, '_').trim() || 'untitled';
}

function documentToMarkdown(data: AppData, docId: string): string {
  const doc = data.documents.find((d) => d.id === docId);
  if (!doc) return '';
  const folder = data.folders.find((f) => f.id === doc.folderId);
  const frontmatter = [
    '---',
    `lattice_id: ${doc.id}`,
    `lattice_folder: ${folder ? folder.name : ''}`,
    `lattice_format: ${doc.format}`,
    `updated: ${doc.updatedAt}`,
    '---',
    '',
  ].join('\n');
  return `${frontmatter}# ${doc.title}\n\n${doc.body}\n`;
}

function tasksToMarkdown(data: AppData): string {
  const lines: string[] = ['# Lattice タスク一覧', ''];
  for (const project of [...data.projects].sort((a, b) => a.sortOrder - b.sortOrder)) {
    lines.push(`## ${project.name}`, '');
    const tasks = data.tasks
      .filter((task) => task.projectId === project.id && task.parentId === null)
      .sort((a, b) => a.sortOrder - b.sortOrder);
    for (const task of tasks) {
      const status = data.statuses.find((s) => s.id === task.statusId);
      const done = status?.isDone ? 'x' : ' ';
      const due = task.dueDate ? ` 📅 ${task.dueDate}` : '';
      lines.push(`- [${done}] ${task.title}${due} (${status?.name ?? ''})`);
      const children = data.tasks
        .filter((child) => child.parentId === task.id)
        .sort((a, b) => a.sortOrder - b.sortOrder);
      for (const child of children) {
        const childStatus = data.statuses.find((s) => s.id === child.statusId);
        const childDone = childStatus?.isDone ? 'x' : ' ';
        lines.push(`  - [${childDone}] ${child.title} (${childStatus?.name ?? ''})`);
      }
    }
    lines.push('');
  }
  return lines.join('\n');
}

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
      await writeFile(dir, `${safeName(doc.title)}.md`, documentToMarkdown(data, doc.id));
    }
    await writeFile(latticeDir, 'タスク一覧.md', tasksToMarkdown(data));
    return 'folder';
  }
  const combined = data.documents
    .map((doc) => documentToMarkdown(data, doc.id))
    .join('\n---\n\n');
  downloadText('lattice-obsidian-export.md', `${combined}\n\n---\n\n${tasksToMarkdown(data)}`);
  return 'download';
}

interface ParsedNote {
  latticeId: string | null;
  folderName: string;
  title: string;
  body: string;
}

function parseNote(filename: string, text: string): ParsedNote {
  let latticeId: string | null = null;
  let folderName = '';
  let rest = text;
  const frontmatter = text.match(/^---\n([\s\S]*?)\n---\n?/);
  if (frontmatter) {
    for (const line of frontmatter[1].split('\n')) {
      const [key, ...valueParts] = line.split(':');
      const value = valueParts.join(':').trim();
      if (key.trim() === 'lattice_id') latticeId = value || null;
      if (key.trim() === 'lattice_folder') folderName = value;
    }
    rest = text.slice(frontmatter[0].length);
  }
  const heading = rest.match(/^#\s+(.+)\n?/);
  const title = heading ? heading[1].trim() : filename.replace(/\.md$/i, '');
  const body = (heading ? rest.slice(heading[0].length) : rest).replace(/^\n+/, '').trimEnd();
  return { latticeId, folderName, title, body };
}

/** Vault の .md ファイルを取り込む。lattice_id が一致すれば更新、なければ新規作成。 */
export async function importFromVault(
  data: AppData,
  files: FileList | File[],
): Promise<{ created: number; updated: number }> {
  let created = 0;
  let updated = 0;
  for (const file of Array.from(files)) {
    if (!/\.md$/i.test(file.name)) continue;
    const note = parseNote(file.name, await file.text());
    const existing = note.latticeId
      ? data.documents.find((doc) => doc.id === note.latticeId)
      : undefined;
    if (existing) {
      updateDocument(existing.id, { title: note.title, body: note.body });
      updated += 1;
    } else {
      let folderId: string | null = null;
      if (note.folderName) {
        const folder = data.folders.find((f) => f.name === note.folderName);
        folderId = folder ? folder.id : createFolder(note.folderName);
      }
      const id = createDocument(folderId, note.title, 'markdown');
      updateDocument(id, { body: note.body });
      created += 1;
    }
  }
  return { created, updated };
}
