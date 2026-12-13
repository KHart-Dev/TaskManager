import { UNCLASSIFIED_PROJECT_ID, type AppData, type AppDocument, type DocumentFormat, type Priority } from './types.ts';

export const NOTES = 'アイデアハブ';
export const TASKS = 'タスク一覧.md';
export const INBOX = 'inbox';

export function safeName(name: string): string {
  const cleaned = name.replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').trim().replace(/[. ]+$/, '');
  if (/^(con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(cleaned)) return `_${cleaned}`;
  return cleaned || 'untitled';
}

function scalar(value: string) {
  return /[\r\n"#]|^\s|\s$/.test(value) ? JSON.stringify(value) : value;
}

export function documentToMarkdown(data: AppData, doc: AppDocument): string {
  const folder = data.folders.find((item) => item.id === doc.folderId);
  return [
    '---',
    `lattice_id: ${scalar(doc.id)}`,
    `lattice_folder: ${scalar(folder?.name ?? '')}`,
    `lattice_format: ${doc.format}`,
    `updated: ${doc.updatedAt}`,
    '---',
    `# ${doc.title}`,
    '',
    doc.body,
    '',
  ].join('\n');
}

export function parseFrontmatter(text: string) {
  const normalized = text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
  const match = normalized.match(/^---\n((?:[\s\S]*?\n)?)---(?:\n|$)/);
  const header = match?.[1].slice(0, -1) ?? '';
  const fields = new Map<string, string>();
  for (const line of header.split('\n')) {
    const field = line.match(/^([\w-]+):\s*(.*)$/);
    if (!field) continue;
    let value = field[2].trim();
    if (value.startsWith('"') && value.endsWith('"')) {
      try { value = JSON.parse(value) as string; } catch { /* Keep the original scalar. */ }
    } else if (value.startsWith("'") && value.endsWith("'")) {
      value = value.slice(1, -1).replace(/''/g, "'");
    }
    fields.set(field[1], value);
  }
  return { fields, body: normalized.slice(match?.[0].length ?? 0), header };
}

export function setFrontmatterField(text: string, key: string, value: string) {
  const { body, header } = parseFrontmatter(text);
  const lines = header.split('\n').filter((line) => line && !line.startsWith(`${key}:`));
  return ['---', ...lines, `${key}: ${scalar(value)}`, '---', body].join('\n');
}

export function noteWithExistingMetadata(markdown: string, existing: string) {
  const { header } = parseFrontmatter(existing);
  const extra = header.split('\n').filter((line) => !/^(lattice_id|lattice_folder|lattice_format|updated):/.test(line));
  return header ? markdown.replace(/^---\n/, `---\n${extra.join('\n')}\n`) : markdown;
}

export function parseNote(filename: string, text: string, pathFolder = '') {
  const { fields, body } = parseFrontmatter(text);
  const rest = body.replace(/^\n+/, '');
  const heading = rest.match(/^#[ \t]+([^\n]*)\n?/);
  const rawFormat = fields.get('lattice_format');
  const format: DocumentFormat | undefined = rawFormat === 'html' || rawFormat === 'markdown' ? rawFormat : undefined;
  return {
    latticeId: fields.get('lattice_id') || null,
    folderName: fields.get('lattice_folder') ?? pathFolder,
    title: heading ? heading[1].trim() : filename.replace(/\.md$/i, ''),
    body: (heading ? rest.slice(heading[0].length) : rest).replace(/^\n+/, '').trimEnd(),
    format,
  };
}

export function parseTaskRequest(text: string) {
  const { fields, body } = parseFrontmatter(text);
  if (fields.get('type') !== 'task-request') throw new Error('type: task-request');
  if (fields.get('imported') === 'true') return null;
  const content = body.trim();
  const [first, ...rest] = content.split('\n');
  const title = first.replace(/^#\s+/, '').trim();
  if (!title) throw new Error('Missing task title / タスク名がありません');
  const rawPriority = fields.get('priority') || 'normal';
  const priority = rawPriority === 'normal' ? 'medium' : rawPriority;
  if (priority !== 'low' && priority !== 'medium' && priority !== 'high' && priority !== 'urgent') {
    throw new Error(`Unknown priority: ${rawPriority}`);
  }
  const taskPriority: Priority = priority;
  const dueDate = fields.get('due') || null;
  if (dueDate) {
    const date = new Date(dueDate);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dueDate) || !Number.isFinite(+date) || date.toISOString().slice(0, 10) !== dueDate) {
      throw new Error(`Invalid due date: ${dueDate}`);
    }
  }
  return {
    title, description: rest.join('\n').trim(), priority: taskPriority, dueDate,
    project: fields.get('project') ?? '',
    status: fields.get('status') || 'todo',
    acknowledged: setFrontmatterField(text, 'imported', 'true'),
  };
}

export function taskRequestTarget(data: AppData, projectName: string, statusName: string) {
  const matches = data.projects.filter((project) => project.name.trim().toLowerCase() === projectName.toLowerCase());
  const project = matches.length === 1 ? matches[0] : undefined;
  const projectId = project?.id ?? UNCLASSIFIED_PROJECT_ID;
  const statuses = data.statuses.filter((status) => status.projectId === projectId).sort((a, b) => a.sortOrder - b.sortOrder);
  const aliases = [
    ['todo', 'not started', '未着手'],
    ['in progress', '進行中'],
    ['review', 'レビュー'],
    ['done', '完了'],
  ];
  const normalized = statusName.trim().toLowerCase().replace(/[_-]/g, ' ');
  const aliasIndex = aliases.findIndex((group) => group.includes(normalized));
  const matching = statuses.find((status) => status.name.trim().toLowerCase() === normalized)
    ?? statuses.find((status) => aliases[aliasIndex]?.includes(status.name.trim().toLowerCase()));
  const status = matching ?? (normalized === 'todo' ? statuses.find((status) => !status.isDone) : undefined);
  const statusId = status?.id ?? (!project && aliasIndex >= 0 ? `${UNCLASSIFIED_PROJECT_ID}:${aliasIndex}` : undefined);
  if (!statusId) throw new Error(`Unknown task status: ${statusName}`);
  return { projectId, statusId, unclassified: !project };
}

export function tasksToMarkdown(data: AppData): string {
  const lines: string[] = ['# Lattice タスク一覧', ''];
  const groups: Array<{ id: string; name: string }> = [...data.projects].sort((a, b) => a.sortOrder - b.sortOrder);
  if (data.tasks.some((task) => task.projectId === UNCLASSIFIED_PROJECT_ID)) {
    groups.push({ id: UNCLASSIFIED_PROJECT_ID, name: '未分類' });
  }
  for (const project of groups) {
    lines.push(`## ${project.name}`, '');
    const tasks = data.tasks
      .filter((task) => task.projectId === project.id && task.parentId === null)
      .sort((a, b) => a.sortOrder - b.sortOrder);
    for (const task of tasks) {
      const status = data.statuses.find((item) => item.id === task.statusId);
      const done = status?.isDone ? 'x' : ' ';
      const due = task.dueDate ? ` 📅 ${task.dueDate}` : '';
      lines.push(`- [${done}] ${task.title}${due} (${status?.name ?? ''})`);
      const children = data.tasks.filter((child) => child.parentId === task.id).sort((a, b) => a.sortOrder - b.sortOrder);
      for (const child of children) {
        const childStatus = data.statuses.find((item) => item.id === child.statusId);
        const childDone = childStatus?.isDone ? 'x' : ' ';
        lines.push(`  - [${childDone}] ${child.title} (${childStatus?.name ?? ''})`);
      }
    }
    lines.push('');
  }
  return lines.join('\n');
}
