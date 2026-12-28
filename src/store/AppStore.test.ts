import { describe, expect, it } from 'vitest';
import type { AppData, Item } from '../types';
import { emptyData, sanitizeData } from '../lib/storage';
import { reducer } from './AppStore';

const NOW = '2026-12-17T12:00:00.000Z';
const TODAY = '2026-12-17';

function item(overrides: Partial<Item> = {}): Item {
  return {
    id: 'item_1',
    kind: 'deadline',
    title: 'Library books',
    notes: '',
    dueDate: TODAY,
    dueTime: null,
    recurrence: null,
    reminderOffsetMinutes: null,
    reminderTime: null,
    hasPhoto: false,
    createdAt: NOW,
    updatedAt: NOW,
    completedAt: null,
    ...overrides,
  };
}

function stateWith(items: Item[], extra: Partial<AppData> = {}): AppData {
  return { ...emptyData(), items, ...extra };
}

describe('deadline toggling', () => {
  it('completes a deadline and records a completion log', () => {
    const next = reducer(stateWith([item()]), { type: 'toggleItem', id: 'item_1', now: NOW, today: TODAY });
    expect(next.items[0].completedAt).toBe(NOW);
    expect(next.completions).toHaveLength(1);
    expect(next.completions[0]).toMatchObject({ itemId: 'item_1', kind: 'deadline', dueDate: TODAY });
  });

  it('restores a completed deadline and removes its log', () => {
    const completed = reducer(stateWith([item()]), { type: 'toggleItem', id: 'item_1', now: NOW, today: TODAY });
    const restored = reducer(completed, { type: 'toggleItem', id: 'item_1', now: NOW, today: TODAY });
    expect(restored.items[0].completedAt).toBeNull();
    expect(restored.completions).toHaveLength(0);
  });

  it('ignores unknown ids', () => {
    const state = stateWith([item()]);
    expect(reducer(state, { type: 'toggleItem', id: 'nope', now: NOW, today: TODAY })).toBe(state);
  });
});

describe('recurring toggling', () => {
  const plants = item({
    id: 'item_r',
    kind: 'recurring',
    title: 'Water plants',
    dueDate: '2026-12-14',
    recurrence: { unit: 'week', interval: 1 },
  });

  it('rolls an overdue recurring item to its next future date and logs the old due date', () => {
    const next = reducer(stateWith([plants]), { type: 'toggleItem', id: 'item_r', now: NOW, today: TODAY });
    expect(next.items[0].dueDate).toBe('2026-12-21');
    expect(next.items[0].completedAt).toBeNull();
    expect(next.completions).toHaveLength(1);
    expect(next.completions[0]).toMatchObject({ kind: 'recurring', dueDate: '2026-12-14' });
  });

  it('supports completing recurrence twice in a row', () => {
    const first = reducer(stateWith([plants]), { type: 'toggleItem', id: 'item_r', now: NOW, today: TODAY });
    const second = reducer(first, { type: 'toggleItem', id: 'item_r', now: NOW, today: TODAY });
    expect(second.items[0].dueDate).toBe('2026-12-28');
    expect(second.completions).toHaveLength(2);
  });

  it('falls back to a weekly rhythm if recurrence data is missing', () => {
    const broken = { ...plants, recurrence: null };
    const next = reducer(stateWith([broken]), { type: 'toggleItem', id: 'item_r', now: NOW, today: TODAY });
    expect(next.items[0].dueDate).toBe('2026-12-21');
  });
});

describe('items, subjects and sessions', () => {
  it('adds, updates and deletes items', () => {
    let state = emptyData();
    state = reducer(state, { type: 'addItem', item: item() });
    expect(state.items).toHaveLength(1);
    state = reducer(state, { type: 'updateItem', item: { ...state.items[0], title: 'Return books' } });
    expect(state.items[0].title).toBe('Return books');
    state = reducer(state, { type: 'deleteItem', id: 'item_1' });
    expect(state.items).toHaveLength(0);
  });

  it('clears fired reminders for a deleted item only', () => {
    const state = stateWith([item(), item({ id: 'item_2' })], {
      firedReminders: { 'item_1|2026-12-17|0': 1, 'item_2|2026-12-17|0': 1 },
    });
    const next = reducer(state, { type: 'deleteItem', id: 'item_1' });
    expect(Object.keys(next.firedReminders)).toEqual(['item_2|2026-12-17|0']);
  });

  it('adds, renames and deletes subjects without touching sessions', () => {
    let state = emptyData();
    state = reducer(state, {
      type: 'addSubject',
      subject: { id: 's1', name: 'Maths', color: '#2f6b5e', createdAt: NOW },
    });
    state = reducer(state, {
      type: 'logSession',
      session: {
        id: 'sess1',
        subjectId: 's1',
        subjectName: 'Maths',
        minutes: 25,
        startedAt: NOW,
        endedAt: NOW,
      },
    });
    state = reducer(state, { type: 'renameSubject', id: 's1', name: 'Mathematics' });
    expect(state.subjects[0].name).toBe('Mathematics');
    state = reducer(state, { type: 'deleteSubject', id: 's1' });
    expect(state.subjects).toHaveLength(0);
    expect(state.sessions).toHaveLength(1);
    state = reducer(state, { type: 'deleteSession', id: 'sess1' });
    expect(state.sessions).toHaveLength(0);
  });

  it('logs sessions and marks reminders fired while pruning old entries', () => {
    const day = 86_400_000;
    const recentAt = 100 * day - 1000;
    const state = stateWith([], { firedReminders: { ancient: 1, recent: recentAt } });
    const next = reducer(state, {
      type: 'markRemindersFired',
      keys: ['item_1|2026-12-17|0'],
      at: 100 * day,
    });
    expect(next.firedReminders['item_1|2026-12-17|0']).toBe(100 * day);
    expect(next.firedReminders.ancient).toBeUndefined();
    expect(next.firedReminders.recent).toBe(recentAt);
  });

  it('never logs the same focus session twice (idempotent completion)', () => {
    const session = {
      id: 'focus_abc',
      subjectId: 's1',
      subjectName: 'Maths',
      minutes: 25,
      startedAt: NOW,
      endedAt: NOW,
    };
    const once = reducer(emptyData(), { type: 'logSession', session });
    const twice = reducer(once, { type: 'logSession', session });
    expect(twice.sessions).toHaveLength(1);
  });

  it('updates settings partially', () => {
    const state = emptyData();
    const next = reducer(state, { type: 'setSettings', settings: { notificationsEnabled: false } });
    expect(next.settings.notificationsEnabled).toBe(false);
  });
});

describe('sanitizeData (backups and stored data)', () => {
  it('returns empty defaults for garbage input', () => {
    expect(sanitizeData(null).items).toEqual([]);
    expect(sanitizeData('nope').subjects).toEqual([]);
    expect(sanitizeData(null).settings.notificationsEnabled).toBe(true);
  });

  it('keeps valid records and drops malformed ones', () => {
    const clean = sanitizeData({
      items: [
        item(),
        { ...item({ id: 'bad_date' }), dueDate: '2026-02-30' },
        { id: 'no_title', dueDate: TODAY },
        'nonsense',
      ],
      subjects: [{ id: 's1', name: 'Maths', color: '#2f6b5e' }, { id: 's2', name: '   ' }],
      sessions: [
        { id: 'x', subjectId: 's1', subjectName: 'Maths', minutes: 25 },
        { id: 'y', subjectId: 's1', subjectName: 'Maths', minutes: -5 },
      ],
    });
    expect(clean.items.map((i) => i.id)).toEqual(['item_1']);
    expect(clean.subjects.map((s) => s.id)).toEqual(['s1']);
    expect(clean.sessions.map((s) => s.id)).toEqual(['x']);
  });

  it('keeps second-level focus sessions alongside legacy minute-only rows', () => {
    const clean = sanitizeData({
      sessions: [
        { id: 'short', subjectId: 's1', subjectName: 'Maths', minutes: 10 / 60, seconds: 10 },
        { id: 'old', subjectId: 's1', subjectName: 'Maths', minutes: 25 },
        { id: 'zero', subjectId: 's1', subjectName: 'Maths', minutes: 0, seconds: 0 },
      ],
    });
    expect(clean.sessions.map((s) => s.id)).toEqual(['short', 'old']);
    expect(clean.sessions[0].seconds).toBe(10);
    expect(clean.sessions[0].minutes).toBeCloseTo(1 / 6);
    expect(clean.sessions[1].seconds).toBe(25 * 60);
    expect(clean.sessions[1].minutes).toBe(25);
  });

  it('normalizes invalid fields on an otherwise valid item', () => {
    const clean = sanitizeData({
      items: [
        {
          ...item({ id: 'weird' }),
          dueTime: '25:99',
          kind: 'recurring',
          recurrence: { unit: 'fortnight', interval: 0 },
          reminderOffsetMinutes: -50,
          completedAt: NOW,
        },
        {
          ...item({ id: 'weird2' }),
          reminderOffsetMinutes: 'soon',
          completedAt: 123,
        },
      ],
      settings: {},
    });
    const [a, b] = clean.items;
    expect(a.dueTime).toBeNull();
    expect(a.recurrence).toEqual({ unit: 'week', interval: 1 });
    expect(a.reminderOffsetMinutes).toBe(0);
    expect(a.completedAt).toBeNull();
    expect(b.reminderOffsetMinutes).toBeNull();
    expect(b.completedAt).toBeNull();
    expect(clean.settings.notificationsEnabled).toBe(true);
  });

  it('keeps a valid reminder time and drops an invalid one', () => {
    const clean = sanitizeData({
      items: [
        { ...item({ id: 'good' }), reminderTime: '07:30' },
        { ...item({ id: 'bad' }), reminderTime: '25:99' },
      ],
    });
    expect(clean.items.find((i) => i.id === 'good')?.reminderTime).toBe('07:30');
    expect(clean.items.find((i) => i.id === 'bad')?.reminderTime).toBeNull();
  });

  it('keeps custom reminder offsets such as 3 days before', () => {
    const clean = sanitizeData({ items: [{ ...item({ id: 'custom' }), reminderOffsetMinutes: 4320 }] });
    expect(clean.items[0].reminderOffsetMinutes).toBe(4320);
  });

  it('respects an explicit notificationsEnabled: false', () => {
    expect(sanitizeData({ settings: { notificationsEnabled: false } }).settings.notificationsEnabled).toBe(false);
  });
});
