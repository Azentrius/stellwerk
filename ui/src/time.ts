// Times as the display shows them.
//
// SPDX-License-Identifier: Apache-2.0

import type { Texts } from './i18n.ts';

const DAY = 24 * 3600;
/** From two days on, days say more than hours. */
const DAYS_FROM = 2 * DAY;

/** Wall clock, hours and minutes. */
export function clock(ms: number): string {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/** When something began: the time today, with the weekday in the last days, the day before that. */
export function startOf(ms: number, now: number, texts: Pick<Texts, 'weekday' | 'day'>): string {
  if (new Date(ms).toDateString() === new Date(now).toDateString()) return clock(ms);
  return now - ms < 6 * DAY * 1000 ? `${texts.weekday(ms)} ${clock(ms)}` : texts.day(ms);
}

/** A running duration: 0:42, 12:05, 1:02:05. */
export function duration(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

/** How long ago, short, where the context says "ago": "3 s", "4 min", "2 h", "jetzt". */
export function elapsed(ms: number, texts: Texts): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  if (seconds < 2) return texts.now;
  if (seconds < 60) return `${seconds} s`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)} min`;
  if (seconds < DAYS_FROM) return `${Math.floor(seconds / 3600)} h`;
  return texts.days(Math.floor(seconds / DAY));
}

/** How long ago: "vor 3 s", "vor 4 min", "vor 2 h". */
export function ago(ms: number, texts: Texts): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  if (seconds < 2) return texts.justNow;
  if (seconds < 60) return texts.ago(seconds, 's');
  if (seconds < 3600) return texts.ago(Math.floor(seconds / 60), 'min');
  if (seconds < DAYS_FROM) return texts.ago(Math.floor(seconds / 3600), 'h');
  return texts.ago(Math.floor(seconds / DAY), 'd');
}
