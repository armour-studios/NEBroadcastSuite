/*
  series.js — the series length in one place: Best of N (1-25, even lengths allowed) and First to N
  (1-13 wins), the wins a side needs, and whether a series score has ended (and how).

  state.bestOf stays the stored number. First to N is stored as Best of 2N-1 plus
  state.seriesLabel = 'ft', so every older reader of bestOf keeps working.

  An even Best of can end level (5-5 in a Bo10): that is a draw, never a winner.

  Pure helpers only; server.js owns state.
*/

'use strict';

const MAX_BEST_OF = 25;
const MAX_FIRST_TO = 13;
const PRESETS = [1, 3, 5, 7];

/** A whole Best of between 1 and 25, or `fallback` when v isn't a usable number. */
function clampBestOf(v, fallback) {
  const n = Math.trunc(Number(v));
  if (!Number.isFinite(n) || n < 1) return fallback === undefined ? 5 : fallback;
  return Math.min(MAX_BEST_OF, n);
}

/** A whole First to between 1 and 13, or `fallback`. */
function clampFirstTo(v, fallback) {
  const n = Math.trunc(Number(v));
  if (!Number.isFinite(n) || n < 1) return fallback === undefined ? 3 : fallback;
  return Math.min(MAX_FIRST_TO, n);
}

/** Wins that take the series: floor(bo / 2) + 1 (Bo5 -> 3, Bo10 -> 6, Bo1 -> 1). */
function winsNeeded(bestOf) {
  return Math.floor(clampBestOf(bestOf, 5) / 2) + 1;
}

/** The Best of that a First to N plays out as (FT4 -> Bo7). */
function bestOfForFirstTo(n) {
  return clampFirstTo(n) * 2 - 1;
}

/** 'bo10' / 'bo25' format string for a Best of. */
function formatFor(bestOf) {
  return 'bo' + clampBestOf(bestOf, 5);
}

/** Best of from a format string: 'bo10' / 'BO 7' / 'ft4' (-> 7); 0 when it isn't one. */
function bestOfFromFormat(fmt) {
  const m = /^\s*(bo|ft)\s*[-.]?\s*(\d+)\s*$/i.exec(String(fmt || ''));
  if (!m) return 0;
  const n = Number(m[2]);
  if (!(n >= 1)) return 0;
  return m[1].toLowerCase() === 'ft' ? bestOfForFirstTo(n) : clampBestOf(n, 0);
}

/**
  Where a series stands: { done, winner: 'blue' | 'orange' | null, draw }.
  Done when a side reaches the wins needed, or every game is played (games = a + b + draws);
  a finish with the sides level is a draw.
*/
function seriesResult(a, b, bestOf, draws) {
  const bo = clampBestOf(bestOf, 5);
  const need = winsNeeded(bo);
  const wa = Math.max(0, Number(a) || 0), wb = Math.max(0, Number(b) || 0);
  if (wa >= need && wa > wb) return { done: true, winner: 'blue', draw: false };
  if (wb >= need && wb > wa) return { done: true, winner: 'orange', draw: false };
  const played = wa + wb + Math.max(0, Number(draws) || 0);
  if (played >= bo) {
    if (wa === wb) return { done: true, winner: null, draw: true };
    return { done: true, winner: wa > wb ? 'blue' : 'orange', draw: false };
  }
  return { done: false, winner: null, draw: false };
}

/** Series wording: 'Best of 10' / 'First to 6', short 'BO10' / 'FT6'. */
function seriesText(bestOf, label, short) {
  const bo = clampBestOf(bestOf, 1);
  const ft = label === 'ft' && bo > 1;
  const n = ft ? winsNeeded(bo) : bo;
  return short ? (ft ? 'FT' : 'BO') + n : (ft ? 'First to ' : 'Best of ') + n;
}

module.exports = {
  MAX_BEST_OF, MAX_FIRST_TO, PRESETS,
  clampBestOf, clampFirstTo, winsNeeded, bestOfForFirstTo, formatFor, bestOfFromFormat, seriesResult, seriesText
};
