import type { AppData } from '../types';
import { sanitizeData } from './storage';

/** Hard limits for imported backup files, to keep parsing bounded. */
export const MAX_BACKUP_BYTES = 32 * 1024 * 1024;
export const MAX_BACKUP_PHOTOS = 100;
export const MAX_PHOTO_CHARS = 4 * 1024 * 1024;
export const MAX_BACKUP_RECORDS = 20_000;

const PHOTO_DATA_URL = /^data:image\/(?:png|jpe?g|webp|gif);base64,/i;
const RECORD_KEYS = ['items', 'subjects', 'sessions', 'completions', 'calendars', 'events'] as const;

export class BackupTooLargeError extends Error {
  constructor() {
    super('Backup file is too large');
    this.name = 'BackupTooLargeError';
  }
}

export interface ParsedBackup {
  data: AppData;
  photos: Record<string, string>;
  exportedAt: string | null;
}

export function isBackupTooLarge(size: number): boolean {
  return size > MAX_BACKUP_BYTES;
}

function parseBackup(text: string): ParsedBackup {
  if (isBackupTooLarge(text.length)) throw new BackupTooLargeError();
  const parsed = JSON.parse(text) as Record<string, unknown> | null;
  if (!parsed || typeof parsed !== 'object' || parsed.app !== 'cadence') {
    throw new Error('Not a Cadence backup');
  }
  const rawData = parsed.data;
  if (!rawData || typeof rawData !== 'object' || Array.isArray(rawData)) {
    throw new Error('Not a Cadence backup');
  }
  for (const key of RECORD_KEYS) {
    const list = (rawData as Record<string, unknown>)[key];
    if (Array.isArray(list) && list.length > MAX_BACKUP_RECORDS) {
      throw new Error('Backup has too many records');
    }
  }

  const photos: Record<string, string> = {};
  if (parsed.photos && typeof parsed.photos === 'object' && !Array.isArray(parsed.photos)) {
    const entries = Object.entries(parsed.photos as Record<string, unknown>);
    let count = 0;
    for (const [id, value] of entries) {
      if (typeof value !== 'string' || !PHOTO_DATA_URL.test(value)) continue;
      if (value.length > MAX_PHOTO_CHARS) throw new Error('Backup photo is too large');
      count += 1;
      if (count > MAX_BACKUP_PHOTOS) throw new Error('Backup has too many photos');
      photos[id] = value;
    }
  }

  const data = sanitizeData(rawData);
  // Trust what actually exists in the backup: drop dangling photo flags.
  data.items = data.items.map((it) => ({ ...it, hasPhoto: Boolean(photos[it.id]) }));
  data.firedReminders = {};

  return {
    data,
    photos,
    exportedAt: typeof parsed.exportedAt === 'string' ? parsed.exportedAt : null,
  };
}

/** Validates and normalizes a backup file's JSON text. Throws on invalid input. */
export function parseBackupText(text: string): ParsedBackup {
  return parseBackup(text);
}
