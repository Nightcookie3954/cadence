/**
 * The apps Unplug blocks by default (its four default app groups).
 * Source: Unplug by WhatTFF (https://github.com/WhatTFF/Unplug) →
 * lib/services/storage_service.dart `_defaultGroups()`. GPL-3.0.
 * Copied and adapted for Cadence on 2026-12-17. Cadence is licensed GPL-3.0.
 * Same package names, so "No time left" mode locks exactly those apps.
 *
 * Unplug's optional in-app tab blockers (Reels, Shorts, Spotlight, …) ship
 * switched off by default and are not part of app-level blocking.
 */
export interface UnplugGroup {
  name: string;
  apps: { packageName: string; name: string }[];
}

export const UNPLUG_BLOCKED_GROUPS: UnplugGroup[] = [
  {
    name: 'Social Media',
    apps: [
      { packageName: 'com.instagram.android', name: 'Instagram' },
      { packageName: 'com.facebook.katana', name: 'Facebook' },
      { packageName: 'com.twitter.android', name: 'X (Twitter)' },
      { packageName: 'com.zhiliaoapp.musically', name: 'TikTok' },
      { packageName: 'com.snapchat.android', name: 'Snapchat' },
    ],
  },
  {
    name: 'Games',
    apps: [
      { packageName: 'com.supercell.clashofclans', name: 'Clash of Clans' },
      { packageName: 'com.king.candycrushsaga', name: 'Candy Crush Saga' },
    ],
  },
  {
    name: 'Entertainment',
    apps: [
      { packageName: 'com.google.android.youtube', name: 'YouTube' },
      { packageName: 'com.netflix.mediaclient', name: 'Netflix' },
    ],
  },
  {
    name: 'News & Reading',
    apps: [
      { packageName: 'com.google.android.apps.magazines', name: 'Google News' },
      { packageName: 'flipboard.app', name: 'Flipboard' },
      { packageName: 'com.reddit.frontpage', name: 'Reddit' },
    ],
  },
];

export const UNPLUG_BLOCKED_PACKAGES: string[] = UNPLUG_BLOCKED_GROUPS.flatMap((g) =>
  g.apps.map((a) => a.packageName),
);

export const UNPLUG_BLOCKED_APP_NAMES: string[] = UNPLUG_BLOCKED_GROUPS.flatMap((g) =>
  g.apps.map((a) => a.name),
);
