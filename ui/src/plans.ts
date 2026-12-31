// The usage of the plans' limits, as the status column shows it below the hardware: per provider a title
// with how old the values are, and one row per limit, shortest window first, with when its window starts
// again; coloured by levels.ts. A window whose reset time has passed has started again and counts from
// zero. When a limit does not last until then at the pace so far, a note below it says until when it lasts.
// A model's own limit ("Fable") shows only once it needs attention, so the column stays short. Pure, so the
// tests can use it; the rows are drawn in hardware.ts.
//
// SPDX-License-Identifier: Apache-2.0

import type { PlanLimit, PlanView } from '../../src/shared/protocol.js';
import type { Texts } from './i18n.ts';
import { ATTENTION_PERCENT } from './levels.ts';
import { clock } from './time.ts';

const DAY_MS = 24 * 3_600_000;
const QUARTER_MS = 15 * 60_000;

/**
 * When a forecast counts: enough of the window has passed and is used to speak of a pace, and the values are not
 * older than a share of it (a day of a week). In the windows recorded from October to December 2026 a fifth was the
 * share from which on no warning was wrong; Codex often starts its week anew before that.
 */
const PASSED_SHARE = 0.2;
const USED_PERCENT = 10;
const OLD_SHARE = 1 / 7;

/** A limit as the display shows it, with when it is used up at the pace so far; null when it lasts, or nobody can tell. */
export interface ShownLimit extends PlanLimit {
  runsOutAt: number | null;
}

/** The limits to show as of now: whole percent from 0 to 100, nothing used in a window that started again. */
export function currentLimits(plan: PlanView, now: number): ShownLimit[] {
  return plan.limits
    .map((limit): ShownLimit => {
      const restarted = limit.resetsAt !== null && limit.resetsAt <= now;
      return {
        ...limit,
        used: restarted ? 0 : Math.min(100, Math.max(0, Math.round(limit.used))),
        resetsAt: restarted ? null : limit.resetsAt,
        runsOutAt: runsOutAt(limit, plan.recordedAt, now),
      };
    })
    .filter((limit) => limit.model === undefined || limit.used >= ATTENTION_PERCENT || limit.runsOutAt !== null);
}

/**
 * When a limit is used up if it goes on as in its window so far; null when it lasts until the window starts again, or
 * when there is too little to go by. Reckoned as of when the values were recorded: what was used since, nobody knows.
 */
export function runsOutAt(limit: PlanLimit, recordedAt: number, now: number): number | null {
  if (limit.resetsAt === null || limit.used < USED_PERCENT || limit.used >= 100) return null;
  const windowMs = limit.windowMinutes * 60_000;
  const passed = windowMs - (limit.resetsAt - recordedAt);
  if (passed < windowMs * PASSED_SHARE || now - recordedAt > windowMs * OLD_SHARE) return null;
  const at = recordedAt + (passed * (100 - limit.used)) / limit.used;
  return at < limit.resetsAt && at > now ? at : null;
}

/** The row's name: the window ("5 h", "Week"), or the model whose own limit it is. */
export function limitName(limit: PlanLimit, texts: Texts): string {
  return limit.model ?? texts.planWindow(limit.windowMinutes);
}

/**
 * Until when a limit lasts, only as exact as the forecast is: the day in a window of days, a quarter of an hour in one
 * of hours, rather too early than too late.
 */
export function runsOutText(limit: ShownLimit, now: number, texts: Texts): string {
  const at = limit.runsOutAt;
  if (at === null) return '';
  if (limit.windowMinutes * 60_000 >= DAY_MS) return texts.runsOut(new Date(at).toDateString() === new Date(now).toDateString() ? null : texts.weekday(at));
  const quarter = Math.floor(at / QUARTER_MS) * QUARTER_MS;
  return texts.runsOut(clock(quarter > now ? quarter : at));
}

/** When the window starts again, short: the time within a day, the weekday after that. */
export function resetText(resetsAt: number | null, now: number, texts: Texts): string {
  if (resetsAt === null) return '';
  return texts.resets(resetsAt - now < DAY_MS ? clock(resetsAt) : texts.weekday(resetsAt));
}
