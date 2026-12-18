import { useEffect, useRef, useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import type { StudySession, Subject } from '../../types';
import { newId } from '../../lib/ids';
import { Icon } from '../Icons';

export const SUBJECT_COLORS: { name: string; hex: string }[] = [
  { name: 'Forest', hex: '#2f6b5e' },
  { name: 'Terracotta', hex: '#b6542f' },
  { name: 'Ocean', hex: '#3f5f9e' },
  { name: 'Plum', hex: '#7c5496' },
  { name: 'Honey', hex: '#a8781c' },
  { name: 'Rose', hex: '#b9546b' },
  { name: 'Teal', hex: '#357b88' },
  { name: 'Olive', hex: '#65753a' },
];

export const SUGGESTED_SUBJECTS = ['Maths', 'History', 'English', 'Science'];

interface Props {
  mode: 'new' | 'manage';
  subjects: Subject[];
  sessions: StudySession[];
  onClose: () => void;
  onNew: () => void;
  onAdd: (subject: Subject) => void;
  onDelete: (id: string) => void;
}

/** Bottom sheet for creating a subject or managing existing ones. */
export function SubjectSheet({ mode, subjects, sessions, onClose, onNew, onAdd, onDelete }: Props) {
  const [newName, setNewName] = useState('');
  const [newColor, setNewColor] = useState(SUBJECT_COLORS[0].hex);
  const [subjectError, setSubjectError] = useState<string | null>(null);
  const [armedDeleteId, setArmedDeleteId] = useState<string | null>(null);
  const nameInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setNewName('');
    setNewColor(SUBJECT_COLORS[subjects.length % SUBJECT_COLORS.length].hex);
    setSubjectError(null);
    setArmedDeleteId(null);
    // Reset only when the sheet switches mode, not on every subject change while open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);

  useEffect(() => {
    if (mode !== 'new') return;
    const t = window.setTimeout(() => nameInputRef.current?.focus(), 60);
    return () => window.clearTimeout(t);
  }, [mode]);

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

  const submitNewSubject = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed) {
      setSubjectError('Give the subject a name.');
      nameInputRef.current?.focus();
      return;
    }
    if (subjects.some((s) => s.name.toLowerCase() === trimmed.toLowerCase())) {
      setSubjectError('You already have a subject with that name.');
      return;
    }
    onAdd({
      id: newId('sub'),
      name: trimmed,
      color: newColor,
      createdAt: new Date().toISOString(),
    });
    onClose();
  };

  const deleteSubject = (subject: Subject) => {
    if (armedDeleteId !== subject.id) {
      setArmedDeleteId(subject.id);
      return;
    }
    onDelete(subject.id);
    setArmedDeleteId(null);
  };

  return createPortal(
    <div
      className="sheet-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="sheet sheet-small"
        role="dialog"
        aria-modal="true"
        aria-label={mode === 'new' ? 'New subject' : 'Manage subjects'}
      >
        <div className="sheet-grabber" aria-hidden="true" />
        <div className="sheet-head">
          <h2 className="sheet-title">{mode === 'new' ? 'New subject' : 'Subjects'}</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
            <Icon name="close" size={20} />
          </button>
        </div>

        {mode === 'new' ? (
          <form onSubmit={submitNewSubject} noValidate>
            <div className="field">
              <label className="field-label" htmlFor="subject-name">
                Name
              </label>
              <input
                id="subject-name"
                ref={nameInputRef}
                className="input"
                type="text"
                placeholder="e.g. Physics"
                maxLength={60}
                autoComplete="off"
                value={newName}
                onChange={(e) => {
                  setNewName(e.target.value);
                  if (subjectError) setSubjectError(null);
                }}
              />
              {subjectError ? (
                <p className="field-error" role="alert">
                  {subjectError}
                </p>
              ) : null}
            </div>
            <div className="field">
              <span className="field-label">Colour</span>
              <div className="swatches">
                {SUBJECT_COLORS.map((c) => (
                  <button
                    key={c.hex}
                    type="button"
                    className={`swatch${newColor === c.hex ? ' active' : ''}`}
                    style={{ background: c.hex }}
                    aria-label={c.name}
                    aria-pressed={newColor === c.hex}
                    onClick={() => setNewColor(c.hex)}
                  >
                    {newColor === c.hex ? <Icon name="check" size={16} strokeWidth={3} /> : null}
                  </button>
                ))}
              </div>
            </div>
            <div className="sheet-actions">
              <span className="spacer" />
              <button type="button" className="btn btn-ghost" onClick={onClose}>
                Cancel
              </button>
              <button type="submit" className="btn btn-primary">
                Add subject
              </button>
            </div>
          </form>
        ) : (
          <>
            {subjects.length === 0 ? (
              <p className="field-hint">No subjects yet.</p>
            ) : (
              <div className="list">
                {subjects.map((s) => {
                  const count = sessions.filter((x) => x.subjectId === s.id).length;
                  const armed = armedDeleteId === s.id;
                  return (
                    <div className="manage-row" key={s.id}>
                      <span className="dot dot-lg" style={{ background: s.color }} />
                      <div className="manage-main">
                        <span className="manage-name">{s.name}</span>
                        <span className="manage-meta">
                          {count} {count === 1 ? 'session' : 'sessions'}
                        </span>
                      </div>
                      <button
                        type="button"
                        className={`btn btn-danger-ghost btn-small${armed ? ' armed' : ''}`}
                        onClick={() => deleteSubject(s)}
                        onBlur={() => {
                          if (armedDeleteId === s.id) setArmedDeleteId(null);
                        }}
                      >
                        <Icon name="trash" size={15} />
                        {armed ? 'Tap again' : 'Remove'}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
            <p className="field-hint">
              Removing a subject keeps its logged sessions and their minutes.
            </p>
            <div className="sheet-actions">
              <button type="button" className="btn btn-soft" onClick={onNew}>
                <Icon name="plus" size={17} />
                New subject
              </button>
              <span className="spacer" />
              <button type="button" className="btn btn-primary" onClick={onClose}>
                Done
              </button>
            </div>
          </>
        )}
      </div>
    </div>,
    document.body,
  );
}
