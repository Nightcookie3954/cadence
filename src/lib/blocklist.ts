import { UNPLUG_BLOCKED_PACKAGES } from './unplugBlocklist';

/** Android package name such as `com.instagram.android`. */
export function isValidPackageName(value: string): boolean {
  return /^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z0-9_]+)+$/.test(value.trim());
}

export function defaultBlockedPackages(): string[] {
  return [...UNPLUG_BLOCKED_PACKAGES];
}

/**
 * Normalizes a stored/imported blocklist. Missing or non-array input falls
 * back to Unplug's default list; an explicit empty array stays empty.
 */
export function normalizeBlockedPackages(raw: unknown): string[] {
  if (!Array.isArray(raw)) return defaultBlockedPackages();
  const seen = new Set<string>();
  const out: string[] = [];
  for (const entry of raw) {
    if (typeof entry !== 'string') continue;
    const pkg = entry.trim();
    if (!isValidPackageName(pkg) || seen.has(pkg)) continue;
    seen.add(pkg);
    out.push(pkg);
  }
  return out;
}
