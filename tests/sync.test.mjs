// アカウント同期の判定ロジック（src/data/syncLogic.ts）の単体テスト。
// 実行: node tests/sync.test.mjs
import assert from 'node:assert/strict';
import { accountSnapshot, decideSyncAction, hashString, isEmptyData } from '../src/data/syncLogic.ts';
import { readBackup } from '../src/data/logic.ts';
import { emptyData } from '../src/types.ts';

let passed = 0;
function check(name, fn) {
  fn();
  passed += 1;
  console.log(`ok - ${name}`);
}

const server = (revision, hash) => ({
  revision,
  updatedAt: '2026-12-07T00:00:00.000Z',
  taskCount: 3,
  hash,
});
const base = {
  hasMeta: true,
  localDirty: false,
  localEmpty: false,
  localHash: 'aaa',
  server: server(2, 'aaa'),
  metaServerRevision: 2,
};

check('サーバーが空ならアップロード', () => {
  assert.equal(decideSyncAction({ ...base, server: null }), 'upload');
  assert.equal(decideSyncAction({ ...base, hasMeta: false, localEmpty: true, server: null }), 'upload');
});

check('初回ログイン: ローカル空ならダウンロード', () => {
  assert.equal(
    decideSyncAction({ ...base, hasMeta: false, localEmpty: true, metaServerRevision: null }),
    'download',
  );
});

check('初回ログイン: 両方に異なるデータがあれば競合', () => {
  assert.equal(
    decideSyncAction({
      ...base,
      hasMeta: false,
      localHash: 'bbb',
      metaServerRevision: null,
    }),
    'conflict',
  );
});

check('初回ログイン: 内容が同じなら同期済み', () => {
  assert.equal(
    decideSyncAction({ ...base, hasMeta: false, metaServerRevision: null }),
    'upToDate',
  );
});

check('ローカルだけ変更されていればアップロード', () => {
  assert.equal(decideSyncAction({ ...base, localDirty: true, localHash: 'bbb' }), 'upload');
});

check('変更がなければ同期済み', () => {
  assert.equal(decideSyncAction(base), 'upToDate');
});

check('サーバーだけ進んでいればダウンロード', () => {
  assert.equal(
    decideSyncAction({ ...base, server: server(3, 'ccc') }),
    'download',
  );
});

check('両方進んでいれば競合', () => {
  assert.equal(
    decideSyncAction({ ...base, localDirty: true, localHash: 'bbb', server: server(3, 'ccc') }),
    'conflict',
  );
});

check('サーバーが進んでいても内容が同じなら同期済み', () => {
  assert.equal(
    decideSyncAction({ ...base, localDirty: true, server: server(3, 'aaa') }),
    'upToDate',
  );
});

check('isEmptyData', () => {
  assert.equal(isEmptyData({ projects: [], tasks: [], documents: [] }), true);
  assert.equal(isEmptyData({ projects: [{}], tasks: [], documents: [] }), false);
  assert.equal(isEmptyData({ projects: [], tasks: [{}], documents: [] }), false);
});

check('hashString は決定的で内容により変わる', () => {
  assert.equal(hashString('lattice'), hashString('lattice'));
  assert.notEqual(hashString('lattice'), hashString('lattice2'));
  assert.notEqual(hashString(''), hashString('a'));
});

check('旧 Vault プロファイルの移行で同期停止フラグを除去し、受領記録を保持する', () => {
  const legacy = emptyData();
  legacy.settings.vaultLocalOnly = true;
  legacy.settings.vaultTaskReceipts = ['local receipt'];
  const migrated = readBackup(legacy);
  assert.equal('vaultLocalOnly' in migrated.settings, false);
  assert.deepEqual(migrated.settings.vaultTaskReceipts, ['local receipt']);
});

check('アカウント同期にはメモとタスクを含め、Vault の端末内メタデータを除く', () => {
  const local = emptyData();
  local.documents.push({ id: 'vault-note' });
  local.tasks.push({ id: 'muse-task' });
  local.settings.vaultLocalOnly = true;
  local.settings.vaultTaskReceipts = ['local receipt'];
  const payload = accountSnapshot(local);
  assert.deepEqual(payload.documents, local.documents);
  assert.deepEqual(payload.tasks, local.tasks);
  assert.deepEqual(payload.settings, { theme: 'light', language: 'ja' });
  assert.deepEqual(local.settings.vaultTaskReceipts, ['local receipt']);
});

console.log(`\n${passed} tests passed`);
