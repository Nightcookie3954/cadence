import { useMemo, useState } from 'react';
import type { Subject } from '../../types';
import { useApp } from '../../store/AppStore';
import { newId } from '../../lib/ids';
import { formatMinutes, toDateStr, todayStr } from '../../lib/dates';
import {
  MAX_FOCUS_MINUTES,
  MIN_FOCUS_MINUTES,
  parseCustomDuration,
} from '../../lib/focusDuration';
import { isNativePlatform } from '../../lib/cadenceNative';
import { useFocusSession } from '../../hooks/useFocusSession';
import { EmptyState } from '../EmptyState';
import { Icon } from '../Icons';
import { FocusStats } from './FocusStats';
import { FocusTimer } from './FocusTimer';
import { SUBJECT_COLORS, SUGGESTED_SUBJECTS, SubjectSheet } from './SubjectManager';

const isNative = isNativePlatform();

interface Props {
  onOpenSettings: () => void;
}

export function FocusView({ onOpenSettings }: Props) {
  const { data, dispatch } = useApp();
  const today = todayStr();
  const { subjects, sessions } = data;

  const [selectedSubjectId, setSelectedSubjectId] = useState<string | null>(null);
  const [durationMin, setDurationMin] = useState(25);
  const [customMode, setCustomMode] = useState(false);
  const [customInput, setCustomInput] = useState('30');
  const [subjectSheet, setSubjectSheet] = useState<'new' | 'manage' | null>(null);

  const selectedSubject: Subject | null =
    subjects.find((s) => s.id === selectedSubjectId) ?? subjects[0] ?? null;

  const customMinutes = parseCustomDuration(customInput);
  const customError =
    customMode && customMinutes === null
      ? `Enter a whole number from ${MIN_FOCUS_MINUTES} to ${MAX_FOCUS_MINUTES}.`
      : null;

  const selectDuration = (minutes: number) => {
    setCustomMode(false);
    setDurationMin(minutes);
  };

  const selectCustom = () => {
    setCustomMode(true);
    const parsed = parseCustomDuration(customInput);
    if (parsed !== null) setDurationMin(parsed);
  };

  const changeCustom = (value: string) => {
    setCustomInput(value);
    const parsed = parseCustomDuration(value);
    if (parsed !== null) setDurationMin(parsed);
  };

  const {
    session,
    now,
    justFinished,
    dismissJustFinished,
    blockStatus,
    starting,
    startError,
    startTimer,
    blockingOn,
  } = useFocusSession(selectedSubject, durationMin);

  // --- subjects ---------------------------------------------------------------
  const quickAddSubject = (name: string) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    const existing = subjects.find((s) => s.name.toLowerCase() === trimmed.toLowerCase());
    if (existing) {
      setSelectedSubjectId(existing.id);
      return;
    }
    const color = SUBJECT_COLORS[subjects.length % SUBJECT_COLORS.length].hex;
    const subject: Subject = {
      id: newId('sub'),
      name: trimmed,
      color,
      createdAt: new Date().toISOString(),
    };
    dispatch({ type: 'addSubject', subject });
    setSelectedSubjectId(subject.id);
  };

  const addSubject = (subject: Subject) => {
    dispatch({ type: 'addSubject', subject });
    setSelectedSubjectId(subject.id);
  };

  const deleteSubject = (id: string) => {
    dispatch({ type: 'deleteSubject', id });
    if (selectedSubjectId === id) setSelectedSubjectId(null);
  };

  const todayTotal = useMemo(
    () =>
      sessions
        .filter((s) => toDateStr(new Date(s.startedAt)) === today)
        .reduce((sum, s) => sum + s.minutes, 0),
    [sessions, today],
  );

  // --- timer display ------------------------------------------------------------
  const totalMs = session ? session.durationMinutes * 60_000 : durationMin * 60_000;
  const elapsedMs = session ? Math.min(totalMs, Math.max(0, now - session.startedAt)) : 0;
  const remainingMs = Math.max(0, totalMs - elapsedMs);
  const progress = Math.min(1, elapsedMs / totalMs);
  const accent = session ? session.color : (selectedSubject?.color ?? '#2f6b5e');

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <p className="overline">Deep work, one block at a time</p>
          <h1 className="page-title">Focus</h1>
          <p className="page-sub">Pick a subject, start a timer, watch the effort add up.</p>
        </div>
        <div className="head-actions">
          <span className="today-chip" title="Focused minutes logged today">
            <Icon name="clock" size={15} />
            {formatMinutes(todayTotal)}
          </span>
        </div>
      </header>

      {justFinished ? (
        <div className="notice notice-done" role="status">
          <span className="notice-check" aria-hidden="true">
            <Icon name="check" size={16} strokeWidth={2.8} />
          </span>
          <div className="notice-body">
            <strong>
              {justFinished.minutes} min of {justFinished.subjectName} logged
            </strong>
            <small>Session complete — nicely done.</small>
          </div>
          <button
            type="button"
            className="icon-btn icon-btn-small"
            onClick={dismissJustFinished}
            aria-label="Dismiss"
          >
            <Icon name="close" size={16} />
          </button>
        </div>
      ) : null}

      {subjects.length === 0 && !session ? (
        <EmptyState
          icon="focus"
          tone="sage"
          title="Add your first subject"
          text="Subjects colour-code your sessions and power the weekly breakdown."
          action={
            <div className="suggestion-wrap">
              <span className="suggestion-label">Quick add</span>
              <div className="chip-row chip-row-center">
                {SUGGESTED_SUBJECTS.map((name) => (
                  <button
                    key={name}
                    type="button"
                    className="chip"
                    onClick={() => quickAddSubject(name)}
                  >
                    <Icon name="plus" size={13} strokeWidth={2.4} />
                    {name}
                  </button>
                ))}
              </div>
              <button type="button" className="inline-link" onClick={() => setSubjectSheet('new')}>
                Or create your own
              </button>
            </div>
          }
        />
      ) : (
        <FocusTimer
          subjects={subjects}
          selectedSubject={selectedSubject}
          onSelectSubject={setSelectedSubjectId}
          durationMin={durationMin}
          onSelectDuration={selectDuration}
          customMode={customMode}
          customInput={customInput}
          customError={customError}
          onSelectCustom={selectCustom}
          onChangeCustom={changeCustom}
          session={session}
          totalMs={totalMs}
          remainingMs={remainingMs}
          progress={progress}
          accent={accent}
          starting={starting}
          startError={startError}
          onStart={() => {
            if (customError === null) void startTimer();
          }}
          onOpenNewSubject={() => setSubjectSheet('new')}
          onOpenManageSubjects={() => setSubjectSheet('manage')}
          isNative={isNative}
          blockingOn={blockingOn}
          blockStatus={blockStatus}
          onOpenSettings={onOpenSettings}
        />
      )}

      <FocusStats
        sessions={sessions}
        subjects={subjects}
        today={today}
        onDeleteSession={(id) => dispatch({ type: 'deleteSession', id })}
      />

      {subjectSheet !== null ? (
        <SubjectSheet
          mode={subjectSheet}
          subjects={subjects}
          sessions={sessions}
          onClose={() => setSubjectSheet(null)}
          onNew={() => setSubjectSheet('new')}
          onAdd={addSubject}
          onDelete={deleteSubject}
        />
      ) : null}
    </div>
  );
}
