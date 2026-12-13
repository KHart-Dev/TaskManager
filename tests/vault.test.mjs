import assert from 'node:assert/strict';
import { test } from 'node:test';
import { emptyData, UNCLASSIFIED_PROJECT_ID } from '../src/types.ts';
import { decideVaultNote } from '../src/data/vaultDecision.ts';
import { parseNote, parseTaskRequest, setFrontmatterField, taskRequestTarget, tasksToMarkdown } from '../src/vaultMarkdown.ts';

test('a self-write or timestamp-only touch never imports the same bytes', () => {
  const file = { hash: 'written', modifiedAt: 1 };
  const baseline = { path: 'note.md', localHash: 'saved', file };
  assert.equal(decideVaultNote('saved', file, false, baseline), 'record');
  assert.equal(decideVaultNote('saved', { ...file, modifiedAt: 2 }, false, baseline), 'record');
  assert.equal(decideVaultNote('local-edit', file, false, baseline), 'export');
});

test('both edits or divergent first sync require an explicit choice', () => {
  const file = { hash: 'external', modifiedAt: 2 };
  const baseline = { path: 'note.md', localHash: 'saved', file: { hash: 'written', modifiedAt: 1 } };
  assert.equal(decideVaultNote('saved', file, false, baseline), 'import');
  assert.equal(decideVaultNote('local-edit', file, false, baseline), 'conflict');
  assert.equal(decideVaultNote('local-edit', file, false), 'conflict');
  assert.equal(decideVaultNote('local-edit', file, true, baseline), 'record');
});

test('links a nested CRLF note without losing Obsidian metadata', () => {
  const text = '\uFEFF---\r\ntags: [muse]\r\n---\r\n\r\n# Idea\r\n\r\nBody\r\n';
  const linked = setFrontmatterField(text, 'lattice_id', 'doc-id');
  assert.match(linked, /tags: \[muse\]/);
  assert.deepEqual(parseNote('idea.md', linked, 'A/B'), {
    latticeId: 'doc-id', folderName: 'A/B', title: 'Idea', body: 'Body', format: undefined,
  });
});

test('reads a task, acknowledges it and rejects invalid calendar dates', () => {
  const text = "---\r\ntype: task-request\r\nproject: 'ZERO DISTRICT'\r\nstatus: todo\r\npriority: normal\r\ndue: 2026-12-20\r\n---\r\n\r\nTask title\r\n\r\nDetails";
  const task = parseTaskRequest(text);
  assert.equal(task.title, 'Task title');
  assert.equal(task.description, 'Details');
  assert.equal(task.project, 'ZERO DISTRICT');
  assert.equal(task.priority, 'medium');
  assert.equal(task.dueDate, '2026-12-20');
  assert.equal(parseTaskRequest(task.acknowledged), null);
  assert.throws(() => parseTaskRequest(text.replace('2026-12-20', '2026-02-30')), /due date/);
});

test('an unknown project routes to a real unclassified task group without creating a project', () => {
  const data = emptyData();
  const target = taskRequestTarget(data, 'Missing', 'todo');
  assert.equal(target.projectId, UNCLASSIFIED_PROJECT_ID);
  assert.equal(target.unclassified, true);
  assert.equal(data.projects.length, 0);
  data.tasks.push({ title: 'Unclassified', projectId: target.projectId, parentId: null, statusId: target.statusId });
  assert.match(tasksToMarkdown(data), /## 未分類\n\n- \[ \] Unclassified/);
});
