// What the Shift Board needs to know about itself: which calls are still running, and whether the
// handover on screen is still the one that just ended (#261). Apart from the page so it can be tested.
import { buildShifts } from './config.js';
import { getPreviousShift } from './shifts.js';

/** Reading this shift again goes on behind the board, so the button of anything else shows its own spinner. */
const BEHIND = 'currentShift';

/** The calls in flight, by name: one ending doesn't end the others. */
export const beginCall = (calls, name) => [...calls, name];
export function endCall(calls, name) {
  const at = calls.indexOf(name);
  return at < 0 ? calls : calls.filter((_, i) => i !== at);
}
/** The one call the buttons go by; null when nothing is running. */
export const busyWith = (calls) => calls.find((c) => c !== BEHIND) ?? calls[0] ?? null;

/** Whether a newer handover than `shownKey` is due, by the plant's clock. Asks nothing of the server. */
export function handoverIsOld(shownKey, settings, now = new Date()) {
  if (!shownKey || !settings?.timeZone) return false;
  try {
    const cfg = { timeZone: settings.timeZone, shifts: buildShifts(settings.shiftPattern, settings.firstShiftStart) };
    return getPreviousShift(now, cfg).key !== shownKey;
  } catch {
    return false;
  }
}

/** `at` moved by `d`, inside a list of `total`. From the latest place, so quick clicks each count. */
export const stepIn = (at, d, total) => Math.max(0, Math.min(total - 1, Math.min(at, total - 1) + d));
