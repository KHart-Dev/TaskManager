export interface Fingerprint {
  hash: string;
  modifiedAt: number;
}

export interface NoteBaseline {
  path: string;
  localHash: string;
  file: Fingerprint;
}

export function decideVaultNote(
  localHash: string, file: Fingerprint, sameContent: boolean, baseline?: NoteBaseline,
): 'record' | 'import' | 'export' | 'conflict' {
  if (!baseline) return sameContent ? 'record' : 'conflict';
  const localEdited = baseline.localHash !== localHash;
  // A timestamp-only change (Obsidian/Git touching the same bytes) needs no import.
  const fileEdited = baseline.file.hash !== file.hash;
  if (localEdited && fileEdited) return sameContent ? 'record' : 'conflict';
  if (localEdited) return 'export';
  return fileEdited && !sameContent ? 'import' : 'record';
}
