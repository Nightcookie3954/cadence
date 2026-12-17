import { describe, expect, it } from 'vitest';
import {
  BackupTooLargeError,
  MAX_BACKUP_BYTES,
  MAX_BACKUP_PHOTOS,
  MAX_BACKUP_RECORDS,
  MAX_PHOTO_CHARS,
  isBackupTooLarge,
  parseBackupText,
} from './backup';
import { makeItem } from './fakes';

function backup(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({
    app: 'cadence',
    exportedAt: '2026-12-17T10:00:00.000Z',
    data: {
      version: 1,
      items: [makeItem({ hasPhoto: true })],
      subjects: [],
      sessions: [],
      completions: [],
      firedReminders: { stale: 1 },
      settings: { notificationsEnabled: true },
    },
    photos: {},
    ...overrides,
  });
}

const PHOTO = 'data:image/jpeg;base64,AAAA';

describe('backup parsing', () => {
  it('normalizes a valid backup and clears fired reminders', () => {
    const parsed = parseBackupText(backup({ photos: { item_1: PHOTO } }));
    expect(parsed.exportedAt).toBe('2026-12-17T10:00:00.000Z');
    expect(parsed.photos).toEqual({ item_1: PHOTO });
    expect(parsed.data.items[0].hasPhoto).toBe(true);
    expect(parsed.data.firedReminders).toEqual({});
  });

  it('keeps only real image data URLs and drops dangling photo flags', () => {
    const parsed = parseBackupText(
      backup({
        photos: {
          item_1: 'data:text/html;base64,AAAA',
          other: 'data:image/png;base64,AAAA',
        },
      }),
    );
    expect(parsed.photos).toEqual({ other: 'data:image/png;base64,AAAA' });
    expect(parsed.data.items[0].hasPhoto).toBe(false);
  });

  it('rejects non-Cadence files and malformed JSON', () => {
    expect(() => parseBackupText('not json')).toThrow();
    expect(() => parseBackupText(JSON.stringify({ app: 'other', data: {} }))).toThrow();
    expect(() => parseBackupText(JSON.stringify({ app: 'cadence', data: [] }))).toThrow();
    expect(() => parseBackupText(JSON.stringify(null))).toThrow();
  });

  it('rejects oversized files, records and photos', () => {
    expect(isBackupTooLarge(MAX_BACKUP_BYTES)).toBe(false);
    expect(isBackupTooLarge(MAX_BACKUP_BYTES + 1)).toBe(true);

    const tooManyItems = Array.from({ length: MAX_BACKUP_RECORDS + 1 }, (_, i) =>
      makeItem({ id: `item_${i}` }),
    );
    const base = JSON.parse(backup()) as { data: Record<string, unknown> };
    base.data.items = tooManyItems;
    expect(() => parseBackupText(JSON.stringify(base))).toThrow();

    const manyPhotos: Record<string, string> = {};
    for (let i = 0; i <= MAX_BACKUP_PHOTOS; i += 1) manyPhotos[`p_${i}`] = PHOTO;
    expect(() => parseBackupText(backup({ photos: manyPhotos }))).toThrow();

    const hugePhoto = `data:image/jpeg;base64,${'A'.repeat(MAX_PHOTO_CHARS)}`;
    expect(() => parseBackupText(backup({ photos: { item_1: hugePhoto } }))).toThrow();
  });

  it('throws a dedicated error for oversized text', () => {
    expect(() => parseBackupText(' '.repeat(MAX_BACKUP_BYTES + 1))).toThrow(BackupTooLargeError);
  });
});
