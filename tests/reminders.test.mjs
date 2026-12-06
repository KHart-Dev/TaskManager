import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createServer } from 'vite';

test('old backups, offline recovery, snoozing, and automatic acknowledgement', async () => {
  const cache = new Map();
  globalThis.localStorage = {
    getItem: (key) => cache.get(key) ?? null,
    setItem: (key, value) => cache.set(key, value),
  };
  const server = await createServer({ server: { middlewareMode: true, watch: null }, appType: 'custom' });
  try {
    const store = await server.ssrLoadModule('/src/data/store.ts');
    const projectId = store.createProject('Test', '#123456');
    const taskId = store.createTask({ projectId, parentId: null, title: 'Test task' });
    const time = new Date('2026-12-06T02:00:00Z');
    const old = JSON.parse(store.exportJson());
    old.version = 1;
    old.reminders = [
      { id: 'old-read', taskId, remindAt: time.toISOString(), notified: true },
      { id: 'old-pending', taskId, remindAt: time.toISOString(), notified: false },
    ];
    assert.equal(store.importJson(JSON.stringify(old)), true);
    assert.equal(JSON.parse(store.exportJson()).version, 2);
    assert.equal(store.getData().reminders[0].status, 'acknowledged');
    const missed = store.collectDueReminders(time.getTime(), true);
    assert.equal(missed.length, 1);
    assert.equal(missed[0].missedWhileClosed, true);
    assert.deepEqual(store.collectDueReminders(time.getTime(), true), []);

    store.snoozeReminder(missed[0].id, '10m', time);
    const snoozed = store.getData().reminders[1];
    assert.equal(snoozed.status, 'scheduled');
    assert.equal(snoozed.missedWhileClosed, false);
    assert.equal(snoozed.snoozeCount, 1);
    assert.equal(Date.parse(snoozed.remindAt), time.getTime() + 600_000);
    assert.deepEqual(store.collectDueReminders(time.getTime(), false), []);
    assert.equal(store.collectDueReminders(time.getTime() + 600_000, false).length, 1);
    store.acknowledgeReminder(snoozed.id);
    assert.ok(store.getData().reminders[1].acknowledgedAt);

    store.createReminder(taskId, time.toISOString());
    assert.equal(store.collectDueReminders(time.getTime(), false).length, 1);
    store.createReminder(taskId, time.toISOString());
    const done = store.getData().statuses.find((status) => status.isDone);
    assert.ok(done);
    store.moveTask(taskId, done.id, null);
    assert.ok(store.getData().reminders.every(({ status }) => status === 'acknowledged'));
    const backup = store.exportJson();
    const invalid = JSON.parse(backup);
    invalid.reminders[0].status = 'invalid';
    assert.equal(store.importJson(JSON.stringify(invalid)), false);
    assert.equal(store.exportJson(), backup);
    assert.equal(store.importJson(backup), true);
    assert.equal(cache.get('lattice-data-v2'), JSON.stringify(JSON.parse(backup)));
  } finally {
    await server.close();
  }
});

test('opening a legacy browser store migrates data and retains the old key', async () => {
  const legacy = JSON.stringify({
    version: 1, projects: [], tasks: [],
    reminders: [{ id: 'legacy', taskId: 'old-task', remindAt: '2026-12-06T02:00:00Z', notified: false }],
  });
  const cache = new Map([['taskmanager-data-v1', legacy]]);
  globalThis.localStorage = {
    getItem: (key) => cache.get(key) ?? null,
    setItem: (key, value) => cache.set(key, value),
  };
  const server = await createServer({ server: { middlewareMode: true, watch: null }, appType: 'custom' });
  try {
    const store = await server.ssrLoadModule('/src/data/store.ts');
    await store.initializeStore();
    assert.equal(JSON.parse(cache.get('lattice-data-v2')).reminders[0].status, 'scheduled');
    assert.equal(cache.get('taskmanager-data-v1'), legacy);
  } finally {
    await server.close();
  }
});
