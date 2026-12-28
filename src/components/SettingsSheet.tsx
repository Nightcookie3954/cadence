import { useCallback, useEffect, useState } from 'react';
import { isNativePlatform } from '../lib/cadenceNative';
import { Icon } from './Icons';
import { BlockingPanel } from './settings/BlockingPanel';
import { CalendarSyncPanel } from './settings/CalendarSyncPanel';
import { DataPanel } from './settings/DataPanel';
import { RemindersPanel } from './settings/RemindersPanel';

interface Props {
  onClose: () => void;
}

function isStandalone(): boolean {
  const mq = typeof window !== 'undefined' && window.matchMedia('(display-mode: standalone)').matches;
  const ios = (navigator as unknown as { standalone?: boolean }).standalone === true;
  return Boolean(mq || ios);
}

const isNative = isNativePlatform();

export function SettingsSheet({ onClose }: Props) {
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const standalone = isStandalone();

  const onMessage = useCallback((text: string | null) => {
    setMessage(text);
    setError(null);
  }, []);

  const onError = useCallback((text: string) => {
    setError(text);
    setMessage(null);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [onClose]);

  return (
    <div
      className="sheet-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="sheet" role="dialog" aria-modal="true" aria-label="Settings">
        <div className="sheet-grabber" aria-hidden="true" />
        <div className="sheet-head">
          <h2 className="sheet-title">Settings</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
            <Icon name="close" size={20} />
          </button>
        </div>

        {message ? (
          <div className="notice" role="status">
            <Icon name="check" size={16} strokeWidth={2.6} />
            <span>{message}</span>
          </div>
        ) : null}
        {error ? (
          <div className="notice notice-error" role="alert">
            <Icon name="bell" size={16} />
            <span>{error}</span>
          </div>
        ) : null}

        <RemindersPanel onError={onError} onMessage={onMessage} />

        {isNative ? <CalendarSyncPanel onError={onError} onMessage={onMessage} /> : null}

        {isNative ? <BlockingPanel onError={onError} onMessage={onMessage} /> : null}

        <section className="settings-section">
          <h3 className="settings-heading">On your phone</h3>
          <div className="settings-card">
            <div className="settings-row">
              <span className="settings-icon" aria-hidden="true">
                <Icon name="download" size={18} />
              </span>
              <div className="settings-text">
                <strong>
                  {isNative
                    ? 'Installed as the Cadence Android app'
                    : standalone
                      ? 'Installed on your home screen'
                      : 'Put Cadence on your home screen'}
                </strong>
                <small>
                  {isNative
                    ? 'Runs offline. Everything stays on this device.'
                    : standalone
                      ? 'It opens like an app and works offline.'
                      : 'In Chrome: open the three-dot menu, tap “Add to Home screen” → “Install”. It then works offline.'}
                </small>
              </div>
            </div>
          </div>
        </section>

        <DataPanel onError={onError} onMessage={onMessage} />

        <p className="about">
          <strong>Cadence 0.6.1</strong> · local-only. No account, no server, no tracking. Your items, photos
          and sessions live on this device — export a backup before switching phones or clearing app data.
          Focus blocking uses code adapted from Unplug by WhatTFF
          (https://github.com/WhatTFF/Unplug), licensed GPL-3.0. Cadence is licensed GPL-3.0.
        </p>
      </div>
    </div>
  );
}
