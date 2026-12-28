import { useCallback, useEffect, useState } from 'react';
import type { Item, ItemKind, TabId } from './types';
import { AppProvider, useApp } from './store/AppStore';
import { AchievementToast } from './components/AchievementToast';
import { BottomNav } from './components/BottomNav';
import { TodayView } from './components/TodayView';
import { FocusView } from './components/focus/FocusView';
import { ScheduleView } from './components/ScheduleView';
import { StatsView } from './components/StatsView';
import { ItemModal } from './components/ItemModal';
import { SettingsSheet } from './components/SettingsSheet';
import { Icon } from './components/Icons';
import { CadenceNative, isNativePlatform } from './lib/cadenceNative';
import { useReminderEngine } from './hooks/useReminderEngine';
import { useNativeFocusCompletion } from './hooks/useNativeFocusCompletion';
import { useDeviceCalendarSync } from './hooks/useDeviceCalendarSync';
import { useInputViewportAssist } from './hooks/useInputViewport';
import { useSwipeTabs } from './hooks/useSwipeTabs';

const TAB_ORDER: readonly TabId[] = ['today', 'focus', 'schedule', 'stats'];

interface ModalState {
  item: Item | null;
  kind: ItemKind;
}

function CadenceApp() {
  const {
    tab,
    progress,
    dragging,
    visibleIndexes,
    changeTab,
  } = useSwipeTabs(TAB_ORDER, 'today');
  const [modal, setModal] = useState<ModalState | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const { reminders, dismiss } = useReminderEngine();
  const { data, achievementToasts, dismissAchievementToast } = useApp();
  useInputViewportAssist();

  // Keep the native blocker in sync with the user's editable blocklist.
  useEffect(() => {
    if (!isNativePlatform()) return;
    void CadenceNative.setBlockedPackages({ packages: data.settings.blockedPackages }).catch(() => {});
  }, [data.settings.blockedPackages]);
  // Logs Focus sessions that finished natively while Cadence was backgrounded
  // or showing another tab (no-op in the browser build).
  useNativeFocusCompletion();
  useDeviceCalendarSync();

  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [tab]);

  const openNewDeadline = useCallback(() => setModal({ item: null, kind: 'deadline' }), []);
  const openNewItem = useCallback(
    (kind: ItemKind) => setModal({ item: null, kind }),
    [],
  );
  const editItem = useCallback((item: Item) => setModal({ item, kind: item.kind }), []);
  const closeModal = useCallback(() => setModal(null), []);
  const closeSettings = useCallback(() => setSettingsOpen(false), []);

  return (
    <>
      <div className="app-frame">
        <main>
          <div className="page-viewport">
            <div
              className={`page-track${dragging ? ' page-track-dragging' : ''}`}
              style={{ transform: `translate3d(${-progress * 100}%, 0, 0)` }}
            >
              {visibleIndexes.map((index) => {
                const id = TAB_ORDER[index];
                const active = id === tab;
                return (
                  <div
                    key={id}
                    className="page-slot"
                    style={{ gridColumn: index + 1 }}
                    aria-hidden={active ? undefined : true}
                    inert={active ? undefined : true}
                  >
                    {id === 'today' ? (
                      <TodayView
                        onAddDeadline={openNewDeadline}
                        onEditItem={editItem}
                        onGoTo={changeTab}
                        onOpenSettings={() => setSettingsOpen(true)}
                      />
                    ) : null}
                    {id === 'focus' ? (
                      <FocusView onOpenSettings={() => setSettingsOpen(true)} />
                    ) : null}
                    {id === 'schedule' ? (
                      <ScheduleView onAddItem={openNewItem} onEditItem={editItem} />
                    ) : null}
                    {id === 'stats' ? <StatsView /> : null}
                  </div>
                );
              })}
            </div>
          </div>
        </main>
        <BottomNav
          tab={tab}
          progress={progress}
          dragging={dragging}
          onChange={changeTab}
        />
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
