import { useRef, useState } from 'react';
import type { AppData } from '../../types';
import { useApp } from '../../store/AppStore';
import { clearStoredData, emptyData } from '../../lib/storage';
import { BackupTooLargeError, MAX_BACKUP_BYTES, parseBackupText } from '../../lib/backup';
import { buildSampleData } from '../../lib/sample';
import { clearPhotos, getAllPhotos, replaceAllPhotos } from '../../lib/photos';
import { todayStr } from '../../lib/dates';
import { CadenceNative, isNativePlatform, triggerFocusReset } from '../../lib/cadenceNative';
import { cancelNativeReminders } from '../../lib/nativeReminders';
import { Icon } from '../Icons';

interface Props {
  onError: (message: string) => void;
  onMessage: (message: string | null) => void;
}

interface PendingImport {
  data: AppData;
  photos: Record<string, string>;
  exportedAt: string | null;
}

const isNative = isNativePlatform();

function photoCount(photos: Record<string, unknown>): number {
  return Object.values(photos).filter((v) => typeof v === 'string' && v.startsWith('data:image/')).length;
}

export function DataPanel({ onError, onMessage }: Props) {
  const { data, dispatch, storageOk } = useApp();
  const [busy, setBusy] = useState(false);
  const [pendingImport, setPendingImport] = useState<PendingImport | null>(null);
  const [armedErase, setArmedErase] = useState(false);
  const [armedSample, setArmedSample] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const onExport = async () => {
    setBusy(true);
    onMessage(null);
    try {
      const photos = await getAllPhotos();
      const backup = {
        app: 'cadence' as const,
        exportedAt: new Date().toISOString(),
        data,
        photos,
      };
      const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `cadence-backup-${todayStr()}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1500);
      onMessage('Backup downloaded. Keep the file somewhere safe.');
    } catch {
      onError('Could not create the backup on this device.');
    } finally {
      setBusy(false);
    }
  };

  const onPickImport = async (file: File | undefined) => {
    if (!file) return;
    onMessage(null);
    setArmedErase(false);
    setArmedSample(false);
    try {
      if (file.size > MAX_BACKUP_BYTES) throw new BackupTooLargeError();
      const text = await file.text();
      setPendingImport(parseBackupText(text));
    } catch (err) {
      setPendingImport(null);
      onError(
        err instanceof BackupTooLargeError
          ? 'That backup is too large (32 MB limit).'
          : 'That file does not look like a Cadence backup.',
      );
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const confirmImport = async () => {
    if (!pendingImport) return;
    setBusy(true);
    try {
      await replaceAllPhotos(pendingImport.photos);
      dispatch({ type: 'replaceAll', data: pendingImport.data });
      setPendingImport(null);
      onMessage('Backup restored. Everything from the file is now on this device.');
    } catch {
      onError('Could not restore that backup.');
    } finally {
      setBusy(false);
    }
  };

  const loadSampleNow = async () => {
    setBusy(true);
    try {
      await clearPhotos();
      dispatch({ type: 'replaceAll', data: buildSampleData() });
      setArmedSample(false);
      setPendingImport(null);
      setArmedErase(false);
      onMessage('Sample data loaded. Have a look around — erase it whenever you like.');
    } finally {
      setBusy(false);
    }
  };

  const onLoadSample = async () => {
    if (!armedSample) {
      if (data.items.length === 0 && data.sessions.length === 0) {
        await loadSampleNow();
      } else {
        setArmedSample(true);
      }
      return;
    }
    await loadSampleNow();
  };

  const onErase = async () => {
    if (!armedErase) {
      setArmedErase(true);
      setArmedSample(false);
      return;
    }
    setBusy(true);
    let nativeCleared = true;
    try {
      // Android first: stop the running Focus session, clear every pending
      // completion, remove the timer notification, dismiss any lock overlay and
      // cancel scheduled reminders. Without this an active session could keep
      // blocking apps even after the web data reports "everything erased".
      if (isNative) {
        try {
          await cancelNativeReminders();
          await CadenceNative.clearFocusState();
          triggerFocusReset();
        } catch {
          nativeCleared = false;
        }
      }
      await clearPhotos();
      clearStoredData();
      try {
        localStorage.removeItem('cadence:timer:v1');
        localStorage.removeItem('cadence:timer:v2');
      } catch {
        /* ignore */
      }
      dispatch({ type: 'replaceAll', data: emptyData() });
      setArmedErase(false);
      setPendingImport(null);
      if (nativeCleared) {
        onMessage('Everything erased. You are back to a clean slate.');
      } else {
        onMessage(null);
        onError(
          'Cadence data was erased, but the Android focus session could not be cleared. Force-close Cadence and try again.',
        );
      }
    } finally {
      setBusy(false);
    }
  };

  const importedDate = pendingImport?.exportedAt
    ? new Date(pendingImport.exportedAt).toLocaleDateString('en-GB', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      })
    : null;

  return (
    <section className="settings-section">
      <h3 className="settings-heading">Your data</h3>
      <div className="settings-card">
        <button type="button" className="settings-action" onClick={() => void onExport()} disabled={busy}>
          <span className="settings-icon" aria-hidden="true">
            <Icon name="download" size={18} />
          </span>
          <span className="settings-text">
            <strong>Export backup</strong>
            <small>Download one file with everything, photos included.</small>
          </span>
          <Icon name="chevron" size={16} className="settings-chevron" />
        </button>

        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          className="visually-hidden"
          onChange={(e) => void onPickImport(e.target.files?.[0])}
        />
        <button
          type="button"
          className="settings-action"
          onClick={() => fileRef.current?.click()}
          disabled={busy}
        >
          <span className="settings-icon" aria-hidden="true">
            <Icon name="upload" size={18} />
          </span>
          <span className="settings-text">
            <strong>Import backup</strong>
            <small>Restore from a Cadence backup file.</small>
          </span>
          <Icon name="chevron" size={16} className="settings-chevron" />
        </button>

        {pendingImport ? (
          <div className="inline-confirm">
            <p>
              <strong>{importedDate ? `Backup from ${importedDate}` : 'Cadence backup'}:</strong>{' '}
              {pendingImport.data.items.length} items, {pendingImport.data.sessions.length} sessions,{' '}
              {photoCount(pendingImport.photos)} photos. This replaces everything currently on this device.
            </p>
            <div className="inline-confirm-actions">
              <button
                type="button"
                className="btn btn-ghost btn-small"
                onClick={() => setPendingImport(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-primary btn-small"
                onClick={() => void confirmImport()}
                disabled={busy}
              >
                Replace my data
              </button>
            </div>
          </div>
        ) : null}

        <button
          type="button"
          className={`settings-action${armedSample ? ' armed' : ''}`}
          onClick={() => void onLoadSample()}
          disabled={busy}
        >
          <span className="settings-icon" aria-hidden="true">
            <Icon name="sparkle" size={18} />
          </span>
          <span className="settings-text">
            <strong>{armedSample ? 'Tap again to replace with samples' : 'Load sample data'}</strong>
            <small>
              {armedSample
                ? 'Your current items and sessions will be replaced.'
                : 'A ready-made week to explore the app.'}
            </small>
          </span>
          <Icon name="chevron" size={16} className="settings-chevron" />
        </button>

        <button
          type="button"
          className={`settings-action settings-action-danger${armedErase ? ' armed' : ''}`}
          onClick={() => void onErase()}
          disabled={busy}
        >
          <span className="settings-icon" aria-hidden="true">
            <Icon name="trash" size={18} />
          </span>
          <span className="settings-text">
            <strong>{armedErase ? 'Tap again to erase everything' : 'Erase everything'}</strong>
            <small>
              {armedErase ? 'This cannot be undone.' : 'Delete all items, subjects, sessions and photos.'}
            </small>
          </span>
          {!armedErase ? <Icon name="chevron" size={16} className="settings-chevron" /> : null}
        </button>

        {!storageOk ? (
          <p className="settings-note settings-note-warn">
            Your browser refused to save just now — storage may be full. Export a backup to be safe.
          </p>
        ) : null}
      </div>
    </section>
  );
}
