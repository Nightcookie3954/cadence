import { useEffect, useMemo, useState } from 'react';
import { useApp } from '../../store/AppStore';
import { CadenceNative, type InstalledApp } from '../../lib/cadenceNative';
import { defaultBlockedPackages, isValidPackageName } from '../../lib/blocklist';
import { Icon } from '../Icons';

interface Props {
  onClose: () => void;
}

/** Pick which launchable apps stay locked while a strict Focus session runs. */
export function BlocklistEditor({ onClose }: Props) {
  const { data, dispatch } = useApp();
  const selected = data.settings.blockedPackages;
  const selectedSet = useMemo(() => new Set(selected), [selected]);

  const [apps, setApps] = useState<InstalledApp[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [query, setQuery] = useState('');
  const [manual, setManual] = useState('');
  const [manualError, setManualError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    CadenceNative.getInstalledApps()
      .then((result) => {
        if (!alive) return;
        setApps([...result.apps].sort((a, b) => a.label.localeCompare(b.label)));
        setLoading(false);
      })
      .catch(() => {
        if (!alive) return;
        setLoadError(true);
        setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [onClose]);

  const setList = (blockedPackages: string[]) => {
    dispatch({ type: 'setSettings', settings: { blockedPackages } });
  };

  const toggle = (pkg: string) => {
    setList(selectedSet.has(pkg) ? selected.filter((p) => p !== pkg) : [...selected, pkg]);
  };

  const addManual = () => {
    const pkg = manual.trim();
    if (!isValidPackageName(pkg)) {
      setManualError('Enter a package name like com.instagram.android.');
      return;
    }
    setManualError(null);
    if (!selectedSet.has(pkg)) setList([...selected, pkg]);
    setManual('');
  };

  const q = query.trim().toLowerCase();
  const filtered = q
    ? apps.filter(
        (a) => a.label.toLowerCase().includes(q) || a.packageName.toLowerCase().includes(q),
      )
    : apps;
  const extras = loading || loadError
    ? []
    : selected.filter((pkg) => !apps.some((a) => a.packageName === pkg));

  return (
    <div
      className="sheet-backdrop blocklist-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="sheet blocklist-sheet"
        role="dialog"
        aria-modal="true"
        aria-label="Blocked apps"
      >
        <div className="sheet-grabber" aria-hidden="true" />
        <div className="sheet-head">
          <div>
            <h2 className="sheet-title">Blocked apps</h2>
            <p className="field-hint">
              {selected.length} {selected.length === 1 ? 'app' : 'apps'} locked during Focus.
            </p>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
            <Icon name="close" size={20} />
          </button>
        </div>

        <div className="field">
          <label className="field-label" htmlFor="blocklist-search">
            Search apps
          </label>
          <input
            id="blocklist-search"
            className="input"
            type="search"
            placeholder="Search by name or package"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>

        {loading ? (
          <p className="field-hint blocklist-status">Loading apps on this phone…</p>
        ) : loadError ? (
          <p className="field-error blocklist-status" role="alert">
            Could not list installed apps. You can still add package names below.
          </p>
        ) : filtered.length === 0 ? (
          <p className="field-hint blocklist-status">No apps match “{query}”.</p>
        ) : (
          <div className="blocklist-list">
            {filtered.map((app) => (
              <label className="blocklist-row" key={app.packageName}>
                <input
                  type="checkbox"
                  checked={selectedSet.has(app.packageName)}
                  onChange={() => toggle(app.packageName)}
                />
                <span className="blocklist-app">
                  <strong>{app.label}</strong>
                  <small>{app.packageName}</small>
                </span>
              </label>
            ))}
          </div>
        )}

        {extras.length > 0 ? (
          <div className="blocklist-extras">
            <h3 className="settings-heading">Blocked but not installed here</h3>
            <div className="list">
              {extras.map((pkg) => (
                <div className="manage-row" key={pkg}>
                  <div className="manage-main">
                    <span className="manage-name">{pkg}</span>
                  </div>
                  <button
                    type="button"
                    className="btn btn-danger-ghost btn-small"
                    onClick={() => setList(selected.filter((p) => p !== pkg))}
                  >
                    <Icon name="trash" size={15} />
                    Remove
                  </button>
                </div>
              ))}
            </div>
          </div>
        ) : null}

        <div className="field blocklist-manual">
          <label className="field-label" htmlFor="blocklist-manual">
            Add by package name
          </label>
          <div className="blocklist-manual-row">
            <input
              id="blocklist-manual"
              className="input"
              type="text"
              placeholder="com.instagram.android"
              autoComplete="off"
              value={manual}
              aria-invalid={manualError ? true : undefined}
              aria-describedby={manualError ? 'blocklist-manual-error' : undefined}
              onChange={(e) => {
                setManual(e.target.value);
                if (manualError) setManualError(null);
              }}
            />
            <button type="button" className="btn btn-soft btn-small" onClick={addManual}>
              Add
            </button>
          </div>
          {manualError ? (
            <p className="field-error" id="blocklist-manual-error" role="alert">
              {manualError}
            </p>
          ) : null}
        </div>

        <div className="sheet-actions">
          <button
            type="button"
            className="btn btn-ghost btn-small"
            onClick={() => setList(defaultBlockedPackages())}
          >
            Reset to defaults
          </button>
          <span className="spacer" />
          <button type="button" className="btn btn-primary" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
