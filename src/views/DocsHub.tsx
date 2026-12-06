import { useMemo, useState } from 'react';
import DOMPurify from 'dompurify';
import type { AppData, DocumentFormat, Id } from '../types';
import { t } from '../i18n';
import {
  createDocument,
  createFolder,
  deleteDocument,
  deleteFolder,
  linkDocTask,
  unlinkDocTask,
  updateDocument,
} from '../data/store';
import { markdownToHtml } from '../markdown';

interface Props {
  data: AppData;
  onSelectTask: (id: Id) => void;
}

export default function DocsHub({ data, onSelectTask }: Props) {
  const lang = data.settings.language;
  const [selectedDocId, setSelectedDocId] = useState<Id | null>(null);
  const [newFolderName, setNewFolderName] = useState('');
  const [newDocTitle, setNewDocTitle] = useState('');
  const [newDocFormat, setNewDocFormat] = useState<DocumentFormat>('markdown');
  const [newDocFolderId, setNewDocFolderId] = useState<string>('');
  const [mode, setMode] = useState<'edit' | 'preview' | 'split'>('split');
  const [linkTaskId, setLinkTaskId] = useState('');

  const doc = data.documents.find((d) => d.id === selectedDocId) ?? null;

  const previewHtml = useMemo(() => {
    if (!doc) return '';
    const raw = doc.format === 'markdown' ? markdownToHtml(doc.body) : doc.body;
    // Markdown変換結果・HTML本文のどちらも必ずDOMPurifyでサニタイズする。
    return DOMPurify.sanitize(raw);
  }, [doc]);

  const folders = [...data.folders].sort((a, b) => a.sortOrder - b.sortOrder);
  const docsIn = (folderId: Id | null) =>
    data.documents.filter((d) => d.folderId === folderId);

  const docButton = (id: Id, title: string, format: DocumentFormat) => (
    <button
      key={id}
      className={selectedDocId === id ? 'nav-item active block' : 'nav-item block'}
      onClick={() => setSelectedDocId(id)}
    >
      {title}
      <span className="muted small"> [{format === 'markdown' ? 'MD' : 'HTML'}]</span>
    </button>
  );

  const links = doc ? data.docTaskLinks.filter((l) => l.documentId === doc.id) : [];

  return (
    <div className="view docs-hub">
      <div className="docs-list">
        <div className="inline-form">
          <input
            value={newFolderName}
            placeholder="新規フォルダ"
            onChange={(e) => setNewFolderName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && newFolderName.trim()) {
                createFolder(newFolderName.trim());
                setNewFolderName('');
              }
            }}
          />
        </div>
        {folders.map((folder) => (
          <div key={folder.id} className="docs-folder">
            <div className="inline-row">
              <strong>{folder.name}</strong>
              <button
                className="icon-btn danger"
                title={t(lang, 'delete')}
                onClick={() => {
                  if (window.confirm(`フォルダ「${folder.name}」を削除しますか？中のドキュメントは未分類へ移動します。`)) {
                    deleteFolder(folder.id);
                  }
                }}
              >
                ✕
              </button>
            </div>
            {docsIn(folder.id).map((d) => docButton(d.id, d.title, d.format))}
          </div>
        ))}
        <div className="docs-folder">
          <strong>未分類</strong>
          {docsIn(null).map((d) => docButton(d.id, d.title, d.format))}
        </div>

        <div className="new-doc">
          <input
            value={newDocTitle}
            placeholder="新規ドキュメント名"
            onChange={(e) => setNewDocTitle(e.target.value)}
          />
          <select
            value={newDocFormat}
            onChange={(e) => setNewDocFormat(e.target.value as DocumentFormat)}
          >
            <option value="markdown">Markdown</option>
            <option value="html">HTML</option>
          </select>
          <select value={newDocFolderId} onChange={(e) => setNewDocFolderId(e.target.value)}>
            <option value="">未分類</option>
            {folders.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>
          <button
            disabled={!newDocTitle.trim()}
            onClick={() => {
              const id = createDocument(
                newDocFolderId || null,
                newDocTitle.trim(),
                newDocFormat,
              );
              setNewDocTitle('');
              setSelectedDocId(id);
            }}
          >
            {t(lang, 'create')}
          </button>
        </div>
      </div>

      <div className="docs-editor">
        {!doc ? (
          <div className="muted">
            ドキュメントを選択するか、新規作成してください。
          </div>
        ) : (
          <>
            <div className="inline-form">
              <input
                value={doc.title}
                onChange={(e) => updateDocument(doc.id, { title: e.target.value })}
              />
              <select
                value={doc.format}
                onChange={(e) =>
                  updateDocument(doc.id, { format: e.target.value as DocumentFormat })
                }
              >
                <option value="markdown">Markdown</option>
                <option value="html">HTML</option>
              </select>
              <select
                value={doc.folderId ?? ''}
                onChange={(e) => updateDocument(doc.id, { folderId: e.target.value || null })}
              >
                <option value="">未分類</option>
                {folders.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
              </select>
              <div className="view-tabs">
                <button className={mode === 'edit' ? 'tab active' : 'tab'} onClick={() => setMode('edit')}>
                  編集
                </button>
                <button className={mode === 'split' ? 'tab active' : 'tab'} onClick={() => setMode('split')}>
                  両方
                </button>
                <button className={mode === 'preview' ? 'tab active' : 'tab'} onClick={() => setMode('preview')}>
                  プレビュー
                </button>
              </div>
              <button
                className="danger-btn"
                onClick={() => {
                  if (window.confirm(`「${doc.title}」を削除しますか？`)) {
                    deleteDocument(doc.id);
                    setSelectedDocId(null);
                  }
                }}
              >
                {t(lang, 'delete')}
              </button>
            </div>
            <div className={mode === 'split' ? 'docs-split' : 'docs-single'}>
              {mode !== 'preview' && (
                <textarea
                  className="docs-textarea"
                  value={doc.body}
                  placeholder={
                    doc.format === 'markdown'
                      ? '# 見出し\n\nMarkdownで記述できます。'
                      : '<h1>見出し</h1>\n<p>HTMLで記述できます（プレビューはDOMPurifyでサニタイズされます）。</p>'
                  }
                  onChange={(e) => updateDocument(doc.id, { body: e.target.value })}
                />
              )}
              {mode !== 'edit' && (
                <div
                  className="docs-preview"
                  dangerouslySetInnerHTML={{ __html: previewHtml }}
                />
              )}
            </div>
            <div className="detail-section">
              <strong>関連タスク</strong>
              {links.map((l) => {
                const task = data.tasks.find((x) => x.id === l.taskId);
                return (
                  <div key={l.id} className="inline-row">
                    <button className="link-btn" onClick={() => onSelectTask(l.taskId)}>
                      {task?.title ?? '(削除済み)'}
                    </button>
                    <button className="icon-btn" onClick={() => unlinkDocTask(l.id)}>
                      ✕
                    </button>
                  </div>
                );
              })}
              <div className="inline-form">
                <select value={linkTaskId} onChange={(e) => setLinkTaskId(e.target.value)}>
                  <option value="">タスクを選択</option>
                  {data.tasks.map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.title}
                    </option>
                  ))}
                </select>
                <button
                  disabled={!linkTaskId}
                  onClick={() => {
                    linkDocTask(doc.id, linkTaskId);
                    setLinkTaskId('');
                  }}
                >
                  リンク
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
