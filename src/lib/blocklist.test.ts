import { describe, expect, it } from 'vitest';
import { UNPLUG_BLOCKED_PACKAGES } from './unplugBlocklist';
import { defaultBlockedPackages, isValidPackageName, normalizeBlockedPackages } from './blocklist';
import { emptyData, sanitizeData } from './storage';

describe('blocklist helpers', () => {
  it('validates Android package names', () => {
    expect(isValidPackageName('com.instagram.android')).toBe(true);
    expect(isValidPackageName('flipboard.app')).toBe(true);
    expect(isValidPackageName(' com.reddit.frontpage ')).toBe(true);
    expect(isValidPackageName('')).toBe(false);
    expect(isValidPackageName('nodot')).toBe(false);
    expect(isValidPackageName('com..bad')).toBe(false);
    expect(isValidPackageName('com.bad package')).toBe(false);
    expect(isValidPackageName('9com.bad')).toBe(false);
  });

  it('falls back to Unplug defaults when the field is missing', () => {
    expect(normalizeBlockedPackages(undefined)).toEqual(UNPLUG_BLOCKED_PACKAGES);
    expect(normalizeBlockedPackages('com.foo.bar')).toEqual(UNPLUG_BLOCKED_PACKAGES);
  });

  it('keeps an explicit empty list empty', () => {
    expect(normalizeBlockedPackages([])).toEqual([]);
  });

  it('trims, deduplicates and drops invalid entries', () => {
    expect(
      normalizeBlockedPackages([
        ' com.instagram.android ',
        'com.instagram.android',
        'not a package',
        42,
        'com.foo.bar',
      ]),
    ).toEqual(['com.instagram.android', 'com.foo.bar']);
  });

  it('returns a fresh copy of defaults', () => {
    const a = defaultBlockedPackages();
    a.push('com.extra.app');
    expect(defaultBlockedPackages()).toEqual(UNPLUG_BLOCKED_PACKAGES);
  });

  it('defaults blocklist and focus alarm when sanitizing old data without the fields', () => {
    const clean = sanitizeData({ settings: { notificationsEnabled: true } });
    expect(clean.settings.blockedPackages).toEqual(UNPLUG_BLOCKED_PACKAGES);
    expect(clean.settings.focusAlarmEnabled).toBe(true);
    expect(emptyData().settings.focusAlarmEnabled).toBe(true);
    expect(sanitizeData({ settings: { focusAlarmEnabled: false } }).settings.focusAlarmEnabled).toBe(false);
  });

  it('keeps a custom blocklist through sanitize and backup import', () => {
    const raw = { settings: { notificationsEnabled: false, blockedPackages: ['com.foo.bar', 'bad pkg'] } };
    expect(sanitizeData(raw).settings.blockedPackages).toEqual(['com.foo.bar']);
    expect(sanitizeData({ settings: { blockedPackages: [] } }).settings.blockedPackages).toEqual([]);
    expect(emptyData().settings.blockedPackages).toEqual(UNPLUG_BLOCKED_PACKAGES);
  });
});
