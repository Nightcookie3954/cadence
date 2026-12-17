import type { Item } from '../types';

/** Shared test helper: an open one-off deadline with no reminder unless overridden. */
export function makeItem(overrides: Partial<Item> = {}): Item {
  return {
    id: 'item_1',
    kind: 'deadline',
    title: 'History essay',
    notes: '',
    dueDate: '2026-12-17',
    dueTime: '14:00',
    recurrence: null,
    reminderOffsetMinutes: null,
    reminderTime: null,
    hasPhoto: false,
    createdAt: '2026-12-01T10:00:00.000Z',
    updatedAt: '2026-12-01T10:00:00.000Z',
    completedAt: null,
    ...overrides,
  };
}
