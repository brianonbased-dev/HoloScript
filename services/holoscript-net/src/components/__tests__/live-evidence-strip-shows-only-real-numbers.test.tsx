import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import LiveEvidenceStrip, {
  hasLiveNumbers,
  LIVE_EVIDENCE_MAX_AGE_MS,
  type LiveEvidenceDoc,
} from '../LiveEvidenceStrip';

// The strip across the top of holoscript.net ("Fleet, last 24 h"). It drew whatever
// /live-evidence.json held: on the day this was written, "0 agents · <$0.01 spent" from a file
// 225 days old, under the words "last 24 h". It also printed "Loading live evidence…" and
// "manifest unreachable". The rule under test: the strip is on the page only when its reading is
// from the last day and none of its three figures is zero. Anything else: no strip.

const HOUR = 3_600_000;
const NOW = Date.parse('2026-12-31T12:00:00.000Z');

function reading(
  at: string | undefined,
  fleet: Record<string, unknown> | undefined = { agentsLast24h: 6, spendUsd24h: 4.2, commitsLast24h: 104 },
): LiveEvidenceDoc {
  return { generatedAt: at, tiles: { fleet, anchor: {}, commit: {} } } as unknown as LiveEvidenceDoc;
}
const hoursAgo = (h: number) => new Date(NOW - h * HOUR).toISOString();

describe('the live numbers strip shows only real numbers', () => {
  it('shows a reading from the last day whose three figures are all above zero', () => {
    expect(hasLiveNumbers(reading(hoursAgo(2)), NOW)).toBe(true);
    expect(hasLiveNumbers(reading(hoursAgo(23)), NOW)).toBe(true);
  });

  it('hides the reading the site was shipping: 225 days old, two figures at zero', () => {
    const shipped = reading('2026-05-19T07:06:46.136Z', {
      agentsLast24h: 0,
      spendUsd24h: 0,
      commitsLast24h: 104,
      note: 'vast-spend-ledger.ndjson not present',
    });
    expect(hasLiveNumbers(shipped, NOW)).toBe(false);
  });

  it('hides an old reading even when every figure is real', () => {
    expect(hasLiveNumbers(reading(hoursAgo(25)), NOW)).toBe(false);
    expect(hasLiveNumbers(reading(hoursAgo(24 * 225)), NOW)).toBe(false);
  });

  it('keeps the limit at one day, because the label says "last 24 h"', () => {
    expect(LIVE_EVIDENCE_MAX_AGE_MS).toBe(24 * HOUR);
    expect(hasLiveNumbers(reading(new Date(NOW - LIVE_EVIDENCE_MAX_AGE_MS).toISOString()), NOW)).toBe(true);
    expect(hasLiveNumbers(reading(new Date(NOW - LIVE_EVIDENCE_MAX_AGE_MS - 1).toISOString()), NOW)).toBe(false);
  });

  it('hides a fresh reading when any one figure is zero', () => {
    const fresh = hoursAgo(1);
    expect(hasLiveNumbers(reading(fresh, { agentsLast24h: 0, spendUsd24h: 4.2, commitsLast24h: 104 }), NOW)).toBe(false);
    expect(hasLiveNumbers(reading(fresh, { agentsLast24h: 6, spendUsd24h: 0, commitsLast24h: 104 }), NOW)).toBe(false);
    expect(hasLiveNumbers(reading(fresh, { agentsLast24h: 6, spendUsd24h: 4.2, commitsLast24h: 0 }), NOW)).toBe(false);
    expect(hasLiveNumbers(reading(fresh, { agentsLast24h: 0, spendUsd24h: 0, commitsLast24h: 0 }), NOW)).toBe(false);
  });

  it('hides a reading whose figures are missing or are not numbers', () => {
    const fresh = hoursAgo(1);
    expect(hasLiveNumbers(reading(fresh, undefined), NOW)).toBe(true); // control: the default figures
    expect(hasLiveNumbers({ generatedAt: fresh, tiles: {} } as unknown as LiveEvidenceDoc, NOW)).toBe(false);
    expect(hasLiveNumbers({ generatedAt: fresh } as unknown as LiveEvidenceDoc, NOW)).toBe(false);
    expect(hasLiveNumbers(reading(fresh, { agentsLast24h: 6, spendUsd24h: 4.2 }), NOW)).toBe(false);
    expect(hasLiveNumbers(reading(fresh, { agentsLast24h: '6', spendUsd24h: 4.2, commitsLast24h: 104 }), NOW)).toBe(false);
    expect(hasLiveNumbers(reading(fresh, { agentsLast24h: Number.NaN, spendUsd24h: 4.2, commitsLast24h: 104 }), NOW)).toBe(false);
    expect(hasLiveNumbers(reading(fresh, { agentsLast24h: -3, spendUsd24h: 4.2, commitsLast24h: 104 }), NOW)).toBe(false);
  });

  it('hides a reading with no date, an unreadable date, or the 1970 date an empty clock gives', () => {
    expect(hasLiveNumbers(reading(undefined), NOW)).toBe(false);
    expect(hasLiveNumbers(reading('not a date'), NOW)).toBe(false);
    expect(hasLiveNumbers(reading(''), NOW)).toBe(false);
    expect(hasLiveNumbers(reading('1970-01-01T00:00:00.000Z'), NOW)).toBe(false);
    expect(hasLiveNumbers(reading(12345 as unknown as string), NOW)).toBe(false);
  });

  it('allows a reading dated a little ahead of the clock, and hides one dated days ahead', () => {
    expect(hasLiveNumbers(reading(new Date(NOW + HOUR).toISOString()), NOW)).toBe(true);
    expect(hasLiveNumbers(reading(new Date(NOW + 72 * HOUR).toISOString()), NOW)).toBe(false);
  });

  it('hides when the file could not be read at all', () => {
    expect(hasLiveNumbers(null, NOW)).toBe(false);
    expect(hasLiveNumbers(undefined, NOW)).toBe(false);
  });

  it('draws nothing on first paint, before the file has answered', () => {
    // It used to draw a "Loading live evidence…" bar here.
    expect(renderToStaticMarkup(<LiveEvidenceStrip />)).toBe('');
  });
});
