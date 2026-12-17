import { useCallback, useEffect, useState } from 'react';
import type { Item, ItemKind, TabId } from './types';
import { AppProvider, useApp } from './store/AppStore';
import { AchievementToast } from './components/AchievementToast';
import { BottomNav } from './components/BottomNav';
import { TodayView } from './components/TodayView';
import { FocusView } from './components/focus/FocusView';
import { DeadlinesView } from './components/DeadlinesView';
import { RecurringView } from './components/RecurringView';
import { StatsView } from './components/StatsView';
import { ItemModal } from './components/ItemModal';
import { SettingsSheet } from './components/SettingsSheet';
import { Icon } from './components/Icons';
import { CadenceNative, isNativePlatform } from './lib/cadenceNative';
import { useReminderEngine } from './hooks/useReminderEngine';
import { useNativeFocusCompletion } from './hooks/useNativeFocusCompletion';

interface ModalState {
  item: Item | null;
  kind: ItemKind;
}

function CadenceApp() {
  const [tab, setTab] = useState<TabId>('today');
  const [modal, setModal] = useState<ModalState | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const { reminders, dismiss } = useReminderEngine();
  const { data, achievementToasts, dismissAchievementToast } = useApp();

  // Keep the native blocker in sync with the user's editable blocklist.
  useEffect(() => {
    if (!isNativePlatform()) return;
    void CadenceNative.setBlockedPackages({ packages: data.settings.blockedPackages }).catch(() => {});
  }, [data.settings.blockedPackages]);
  // Logs Focus sessions that finished natively while Cadence was backgrounded
  // or showing another tab (no-op in the browser build).
  useNativeFocusCompletion();

  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [tab]);

  const openNewDeadline = useCallback(() => setModal({ item: null, kind: 'deadline' }), []);
  const openNewRecurring = useCallback(() => setModal({ item: null, kind: 'recurring' }), []);
  const editItem = useCallback((item: Item) => setModal({ item, kind: item.kind }), []);
  const closeModal = useCallback(() => setModal(null), []);
  const closeSettings = useCallback(() => setSettingsOpen(false), []);

  return (
    <>
      <div className="app-frame">
        <main>
          {tab === 'today' ? (
            <TodayView
              onAddDeadline={openNewDeadline}
              onEditItem={editItem}
              onGoTo={setTab}
              onOpenSettings={() => setSettingsOpen(true)}
            />
          ) : null}
          {tab === 'focus' ? <FocusView onOpenSettings={() => setSettingsOpen(true)} /> : null}
          {tab === 'deadlines' ? <DeadlinesView onAdd={openNewDeadline} onEditItem={editItem} /> : null}
          {tab === 'recurring' ? <RecurringView onAdd={openNewRecurring} onEditItem={editItem} /> : null}
          {tab === 'stats' ? <StatsView /> : null}
        </main>
        <BottomNav tab={tab} onChange={setTab} />
      </div>

      {modal ? (
        <ItemModal key={modal.item?.id ?? `new-${modal.kind}`} item={modal.item} defaultKind={modal.kind} onClose={closeModal} />
      ) : null}

      {settingsOpen ? <SettingsSheet onClose={closeSettings} /> : null}

      {achievementToasts.length > 0 ? (
        <AchievementToast
          achievement={achievementToasts[0]}
          onDismiss={() => dismissAchievementToast(achievementToasts[0].id)}
        />
      ) : null}

      {reminders.length > 0 ? (
        <div className="toast-stack" role="region" aria-label="Reminders">
          {reminders.map((r) => (
            <div className="toast" key={r.key} role="status">
              <span className="toast-icon" aria-hidden="true">
                <Icon name="bell" size={17} />
              </span>
              <div className="toast-body">
                <strong>{r.title}</strong>
                <span>{r.body}</span>
              </div>
              <button
                type="button"
                className="icon-btn icon-btn-small icon-btn-quiet"
                onClick={() => dismiss(r.key)}
                aria-label="Dismiss reminder"
              >
                <Icon name="close" size={16} />
              </button>
            </div>
          ))}
        </div>
      ) : null}
    </>
  );
}

export default function App() {
  return (
    <AppProvider>
      <CadenceApp />
    </AppProvider>
  );
}
