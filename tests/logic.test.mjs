// 純粋ロジック（src/data/logic.ts）の単体テスト。実行: node tests/logic.test.mjs
import assert from 'node:assert';
import {
  acknowledgeCompletedTaskReminders,
  buildDuplicateTask,
  checkAttachmentLimits,
  decomposeLocally,
  MAX_ATTACHMENT_BYTES,
  MAX_TOTAL_ATTACHMENT_BYTES,
  propagateReschedule,
  readBackup,
  selfAndDescendantIds,
  wouldCreateDependencyCycle,
} from '../src/data/logic.ts';
import { emptyData } from '../src/types.ts';

let passed = 0;
const check = (name, fn) => {
  try {
    fn();
  } catch (error) {
    error.message = `${name}: ${error.message}`;
    throw error;
  }
  passed++;
};

const task = (id, patch = {}) => ({
  id, projectId: 'p1', parentId: null, title: id, description: '',
  statusId: 's1', priority: 'medium', startDate: null, dueDate: null,
  progress: 0, estimateHours: null, tagIds: [], sortOrder: 0,
  createdAt: '', updatedAt: '', ...patch,
});
const dep = (predecessorId, successorId) => ({ id: `${predecessorId}->${successorId}`, predecessorId, successorId });

// ---------- 依存関係の循環検出 ----------
check('cycle: self dependency', () => {
  const d = emptyData();
  assert.equal(wouldCreateDependencyCycle(d, 'a', 'a'), true);
});
check('cycle: direct and indirect', () => {
  const d = emptyData();
  d.dependencies = [dep('a', 'b'), dep('b', 'c')];
  assert.equal(wouldCreateDependencyCycle(d, 'b', 'a'), true);
  assert.equal(wouldCreateDependencyCycle(d, 'c', 'a'), true);
  assert.equal(wouldCreateDependencyCycle(d, 'a', 'c'), false);
  assert.equal(wouldCreateDependencyCycle(d, 'c', 'd'), false);
});

// ---------- 親子循環防止 ----------
check('descendants include nested children only', () => {
  const tasks = [task('a'), task('b', { parentId: 'a' }), task('c', { parentId: 'b' }), task('x')];
  assert.deepEqual([...selfAndDescendantIds(tasks, 'a')].sort(), ['a', 'b', 'c']);
});

// ---------- ガント自動再スケジュール ----------
check('reschedule: successor moves to day after predecessor due, duration kept', () => {
  const d = emptyData();
  d.tasks = [
    task('a', { startDate: '2026-12-01', dueDate: '2026-12-10' }),
    task('b', { startDate: '2026-12-05', dueDate: '2026-12-07' }),
  ];
  d.dependencies = [dep('a', 'b')];
  propagateReschedule(d, 'a');
  const b = d.tasks[1];
  assert.equal(b.startDate, '2026-12-11');
  assert.equal(b.dueDate, '2026-12-13');
  assert.equal(d.tasks[0].dueDate, '2026-12-10'); // root itself untouched
});
check('reschedule: chain propagation', () => {
  const d = emptyData();
  d.tasks = [
    task('a', { dueDate: '2026-12-10' }),
    task('b', { startDate: '2026-12-08', dueDate: '2026-12-09' }),
    task('c', { startDate: '2026-12-10', dueDate: '2026-12-12' }),
  ];
  d.dependencies = [dep('a', 'b'), dep('b', 'c')];
  propagateReschedule(d, 'a');
  assert.equal(d.tasks[1].startDate, '2026-12-11');
  assert.equal(d.tasks[1].dueDate, '2026-12-12');
  assert.equal(d.tasks[2].startDate, '2026-12-13');
  assert.equal(d.tasks[2].dueDate, '2026-12-15');
});
check('reschedule: no move when already after, dateless tasks skipped', () => {
  const d = emptyData();
  d.tasks = [
    task('a', { dueDate: '2026-12-10' }),
    task('b', { startDate: '2026-12-11', dueDate: '2026-12-12' }),
    task('c'),
  ];
  d.dependencies = [dep('a', 'b'), dep('a', 'c')];
  propagateReschedule(d, 'a');
  assert.equal(d.tasks[1].startDate, '2026-12-11');
  assert.equal(d.tasks[2].startDate, null);
});

// ---------- タスク複製 ----------
check('duplicate: fields inherited, tags copied not shared', () => {
  const original = task('a', { title: '設計', priority: 'high', tagIds: ['t1'], progress: 40 });
  const copy = buildDuplicateTask(original, 'b', ' のコピー', 3, '2026-12-07T00:00:00Z');
  assert.equal(copy.id, 'b');
  assert.equal(copy.title, '設計 のコピー');
  assert.equal(copy.priority, 'high');
  assert.equal(copy.progress, 40);
  assert.equal(copy.sortOrder, 3);
  copy.tagIds.push('t2');
  assert.deepEqual(original.tagIds, ['t1']);
});

// ---------- 添付の上限判定 ----------
check('attachment limits: per-file and total', () => {
  assert.equal(checkAttachmentLimits([], MAX_ATTACHMENT_BYTES), null);
  assert.equal(checkAttachmentLimits([], MAX_ATTACHMENT_BYTES + 1), 'tooLarge');
  const existing = [{ size: MAX_TOTAL_ATTACHMENT_BYTES - 10 }];
  assert.equal(checkAttachmentLimits(existing, 10), null);
  assert.equal(checkAttachmentLimits(existing, 11), 'totalTooLarge');
});

// ---------- バックアップ読み込み・旧形式移行 ----------
const baseBackup = () => ({
  version: 2, projects: [], tasks: [], statuses: [], dependencies: [],
  tags: [], milestones: [], reminders: [], folders: [], documents: [],
  docTaskLinks: [], settings: { theme: 'light', language: 'ja' },
});
check('backup: missing savedViews/attachments default to empty', () => {
  const d = readBackup(baseBackup());
  assert.deepEqual(d.savedViews, []);
  assert.deepEqual(d.attachments, []);
  assert.equal(d.settings.autoReschedule, true);
});
check('backup: v1 reminder notified flag migrates to status', () => {
  const backup = { ...baseBackup(), version: 1, reminders: [
    { id: 'r1', taskId: 'a', remindAt: '2026-12-07T09:00:00Z', notified: true },
    { id: 'r2', taskId: 'a', remindAt: '2026-12-08T09:00:00Z', notified: false },
  ] };
  const d = readBackup(backup);
  assert.equal(d.version, 2);
  assert.equal(d.reminders[0].status, 'acknowledged');
  assert.equal(d.reminders[1].status, 'scheduled');
  assert.equal(d.reminders[1].snoozeCount, 0);
});
check('backup: savedViews and attachments preserved, invalid entries dropped', () => {
  const backup = { ...baseBackup(),
    savedViews: [{ id: 'v1', name: '今週', scopeKind: 'all', view: 'kanban' }, { bad: true }],
    attachments: [
      { id: 'f1', taskId: 'a', fileName: 'x.png', dataBase64: 'AA==' },
      { id: 'f2', taskId: 'a' },
    ],
  };
  const d = readBackup(backup);
  assert.equal(d.savedViews.length, 1);
  assert.equal(d.savedViews[0].name, '今週');
  assert.equal(d.savedViews[0].filterPriority, null);
  assert.equal(d.attachments.length, 1);
  assert.equal(d.attachments[0].mimeType, 'application/octet-stream');
});
check('backup: invalid version and settings rejected', () => {
  assert.throws(() => readBackup({ ...baseBackup(), version: 3 }));
  assert.throws(() => readBackup({ ...baseBackup(), settings: { theme: 'blue', language: 'ja' } }));
  assert.throws(() => readBackup({ ...baseBackup(), tasks: 'nope' }));
});
check('backup: shared tags are split per project', () => {
  const backup = { ...baseBackup(),
    projects: [
      { id: 'p1', name: 'P1', description: '', color: '#000', favorite: false, sortOrder: 0, createdAt: '' },
      { id: 'p2', name: 'P2', description: '', color: '#000', favorite: false, sortOrder: 1, createdAt: '' },
    ],
    tasks: [
      task('a', { projectId: 'p1', tagIds: ['shared', 'only-p1'] }),
      task('b', { projectId: 'p2', tagIds: ['shared'] }),
    ],
    tags: [
      { id: 'shared', name: '共通', color: '#111' },
      { id: 'only-p1', name: 'P1のみ', color: '#222' },
      { id: 'unused', name: '未使用', color: '#333' },
    ],
  };
  const d = readBackup(backup);
  const byId = new Map(d.tags.map((t) => [t.id, t]));
  assert.equal(byId.get('shared').projectId, 'p1');
  assert.equal(byId.get('only-p1').projectId, 'p1');
  assert.equal(byId.get('unused').projectId, null);
  const clone = d.tags.find((t) => t.name === '共通' && t.projectId === 'p2');
  assert.ok(clone, 'p2 clone of shared tag exists');
  assert.deepEqual(d.tasks.find((t) => t.id === 'a').tagIds, ['shared', 'only-p1']);
  assert.deepEqual(d.tasks.find((t) => t.id === 'b').tagIds, [clone.id]);
  // 移行済みデータを再読み込みしても増殖しない
  const again = readBackup(JSON.parse(JSON.stringify(d)));
  assert.equal(again.tags.length, d.tags.length);
});
check('backup: round-trip through JSON', () => {
  const d = readBackup(baseBackup());
  d.projects.push({ id: 'p1', name: 'P', description: '', color: '#000', favorite: false, sortOrder: 0, createdAt: '' });
  const restored = readBackup(JSON.parse(JSON.stringify(d)));
  assert.equal(restored.projects[0].name, 'P');
});

// ---------- 完了タスクのリマインダー自動確認 ----------
check('completed task reminders auto-acknowledged (scheduled and notified)', () => {
  const d = emptyData();
  d.statuses = [{ id: 'done', projectId: 'p1', name: '完了', color: '', sortOrder: 0, isDone: true }];
  d.tasks = [task('a', { statusId: 'done' }), task('b')];
  const reminder = (id, taskId, status) => ({ id, taskId, remindAt: '2026-12-07T09:00:00Z',
    status, acknowledgedAt: null, snoozeCount: 0, missedWhileClosed: false });
  d.reminders = [reminder('r1', 'a', 'scheduled'), reminder('r2', 'a', 'notified'), reminder('r3', 'b', 'scheduled')];
  acknowledgeCompletedTaskReminders(d);
  assert.equal(d.reminders[0].status, 'acknowledged');
  assert.equal(d.reminders[1].status, 'acknowledged');
  assert.equal(d.reminders[2].status, 'scheduled');
});

// ---------- ローカル簡易分解 ----------
check('decompose: lines, bullets and estimate suffix', () => {
  const items = decomposeLocally('- 設計 (2h)\n・実装（3時間）\n\n1. テスト');
  assert.deepEqual(items, [
    { title: '設計', estimateHours: 2 },
    { title: '実装', estimateHours: 3 },
    { title: 'テスト', estimateHours: null },
  ]);
});

console.log(`logic tests: ${passed} passed`);
