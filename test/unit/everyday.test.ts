import * as assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { usageAlerts, claimAlerts } from '../../src/alerts';
import { SafeError } from '../../src/transport';
import { UTC_DAY } from '../../src/daily';
import { createViewModel, renderHover, usageSummary } from '../../src/view';

const start = Date.UTC(2026, 9, 1);
const end = Date.UTC(2026, 10, 1);
const day = start + 15 * UTC_DAY;
const asOf = day + UTC_DAY / 2;
const clock = { now: () => new Date(asOf) };
const snapshot = { kind: 'bounded' as const, used: 1755, total: 3900, usedPercent: 45, cycle: { start, end }, asOf };
const account = { id: 'secret-id', label: 'secret-account (corp.ghe.com)' };
const state = { phase: 'ready' as const, snapshot, account, updatedAt: asOf };
const history = [
  { start, end, at: asOf - 60000, total: 3900, used: 1725 },
  { start, end, at: asOf, total: 3900, used: 1755 },
];

describe('Everyday controls', () => {
  it('explains why a weekday allowance is unavailable on the final Saturday of a cycle', () => {
    const saturday = Date.UTC(2026, 9, 31, 12);
    const current = { ...state, updatedAt: saturday, snapshot: { ...snapshot, asOf: saturday } };
    const model = createViewModel(current, { now: () => new Date(saturday) }, 'weekdays', false, '', 0, 'en',
      { statusMetric: 'dailyAllowance' });
    assert.equal(model.allowance, '—');
    assert.match(model.statusText, /No eligible days remain before renewal/);
    assert.ok(!model.statusText.includes('Infinity'));
  });

  it('rejects future readings and malformed thresholds without suppressing a valid pace warning', () => {
    const options = { enabled: true, thresholds: '80,90', overPace: true };
    const high = { ...state, snapshot: { ...snapshot, used: 3510, usedPercent: 90 } };
    assert.deepEqual(usageAlerts(high, new Date(asOf - 1), 'all', false, options), []);
    assert.deepEqual(usageAlerts(high, clock.now(), 'all', false, options), ['overPace']);
    const exhausted = { ...state, snapshot: { ...snapshot, used: 3900, usedPercent: 100 } };
    assert.deepEqual(usageAlerts(exhausted, clock.now(), 'all', false, { ...options, thresholds: [100] }), [100]);
  });

  it('uses the remaining fraction in every style and preserves pace and overage', () => {
    for (const statusStyle of ['text', 'compact', 'bar', 'dots'] as const) {
      const options = { statusStyle, statusMetric: 'remaining' as const };
      const model = createViewModel(state, clock, 'all', false, '', 0, 'en', options);
      assert.match(model.statusText, /55% left/);
      assert.match(model.statusDescription, /55% left/);
      assert.equal(model.tone, 'watch');
      assert.equal(model.previews[statusStyle], model.statusText);
      assert.match(model.previews.bar, /▰▰▰▰▱▱▱▱/);
      assert.match(model.previews.dots, /●●●●○○○○/);
      const over = { ...state, snapshot: { ...snapshot, usedPercent: 110, used: 4290 } };
      assert.match(createViewModel(over, clock, 'all', false, '', 0, 'en', options).statusText, /0% left · Over pace/);
    }
  });

  it('uses explicit units for text metrics and removes private data before rendering', () => {
    for (const [statusMetric, expected] of [
      ['remainingCredits', '2,145 credits left'], ['dailyAllowance', '138.4 credits / day'], ['projection', 'Projected 90%'],
    ] as const) {
      const options = { history, historyFileAvailable: true, statusMetric, statusStyle: 'bar' as const };
      const model = createViewModel(state, clock, 'all', false, '', 0, 'en', options);
      assert.equal(model.statusText, expected);
      assert.equal(model.previews.bar, expected);
      for (const language of ['en', 'es-ES'] as const) {
        const hidden = createViewModel(state, clock, 'all', false, '', 0, language, { ...options, privacy: true });
        assert.equal(hidden.showHistoryFile, false);
        assert.equal(hidden.canOpenHistory, false);
        assert.equal(hidden.history.length, 0);
        if (statusMetric === 'dailyAllowance') assert.equal(hidden.previews.compact, hidden.text.privacy);
        assert.equal(hidden.remaining, '55%');
        assert.equal(hidden.projection, '90%');
        assert.doesNotMatch(JSON.stringify(hidden) + renderHover(hidden) + usageSummary(hidden),
          /secret-account|corp\.ghe|1,755|1755|2,145|2145|138[.,]4|3,900|3900 credits/);
      }
    }
  });

  it('uses localized recovery guidance in privacy mode without repeating diagnostic text', () => {
    const failure = new SafeError('unauthorized', 'secret-account at corp.ghe.com');
    for (const language of ['en', 'es-ES'] as const) {
      const model = createViewModel({ phase: 'error', failure, account }, clock, 'all', false, '', 0, language, { privacy: true });
      assert.equal(model.message, model.text.errorUnauthorized);
      assert.equal(model.connectLabel, model.text.reconnect);
      assert.doesNotMatch(JSON.stringify(model) + renderHover(model), /secret-account|corp\.ghe/);
    }
  });

  it('labels retained figures during a retry and suppresses pace and duplicate refresh actions', () => {
    const loading = createViewModel({ ...state, phase: 'loading' }, clock, 'all', false, '', 0, 'en', { statusStyle: 'compact' });
    assert.equal(loading.tone, 'neutral');
    assert.ok(loading.statusText.includes(loading.text.readingUsage));
    assert.ok(usageSummary(loading).includes(loading.text.lastReading));
    assert.ok(renderHover(loading).includes(loading.text.lastReading));
    assert.equal(loading.projection, '—');
    assert.doesNotMatch(renderHover(loading), /command:copilotPace\.refresh/);
    assert.match(renderHover(loading), /command:copilotPace\.connect/);
  });

  it('distinguishes partial observations, delayed reports, complete totals and midnight', () => {
    const local = createViewModel(state, clock, 'all', false, '', 0, 'en', { history });
    assert.match(local.today, /30 credits · Partial · Observed intervals only/);
    assert.doesNotMatch(local.today, /Daily balance/);
    const late = { ...state, dailyUsage: [{ day, used: 80, partial: true }] };
    const reported = createViewModel(late, clock, 'all', false, '', 0, 'en', { history });
    assert.match(reported.today, /80 credits · Partial · Billing may be delayed/);
    assert.doesNotMatch(reported.today, /Daily balance/);
    const complete = { ...state, dailyUsage: [{ day, used: 80, partial: false }] };
    assert.match(createViewModel(complete, clock, 'all', false, '', 0).today, /Daily balance: 45.8 credits/);
    const saturday = { now: () => new Date(day + UTC_DAY) };
    const next = createViewModel(complete, saturday, 'weekdays', false, '', 0);
    assert.match(next.today, /No data for today.*No allocation today/);
    assert.doesNotMatch(next.today, /credits/);
    const weekend = { ...state, dailyUsage: [{ day: day + UTC_DAY, used: 5, partial: false }] };
    assert.match(createViewModel(weekend, saturday, 'weekdays', false, '', 0).today, /5 credits · Reported · No allocation today/);
  });

  it('keeps the source beside daily usage and reserves the daily breakdown for details', () => {
    const partial = { ...state, dailyUsage: [{ day, used: 80, partial: true }] };
    const model = createViewModel(partial, clock, 'all', false, '', 0, 'es-ES');
    const hover = renderHover(model);
    assert.ok(hover.includes('Hoy · 80 créditos · Parcial · La facturación puede llevar retraso'));
    assert.ok(model.today.startsWith('Hoy (UTC) · '));
    assert.ok(!hover.includes(model.text.dailyTarget));
    assert.ok(!hover.includes(model.text.dailyBalance));
    assert.ok(model.today.includes('retraso · Referencia diaria: 125,8 créditos'));

    const complete = { ...state, dailyUsage: [{ day, used: 80, partial: false }] };
    const reading = createViewModel(complete, clock, 'all', false, '', 0);
    assert.ok(renderHover(reading).includes('Today · 80 credits · Reported'));
    assert.ok(reading.today.startsWith('Today (UTC) · '));
    assert.doesNotMatch(renderHover(reading), /Daily reference|Daily balance/);
    assert.ok(reading.today.includes('Daily reference: 125.8 credits · Daily balance: 45.8 credits'));
    const stale = createViewModel({ ...complete, phase: 'error' }, clock, 'all', false, '', 0);
    assert.doesNotMatch(renderHover(stale), /80 credits|Daily reference|Daily balance/);
  });

  it('copies a localized summary without identifiers and marks stale readings', () => {
    const model = createViewModel(state, clock, 'all', false, '', 0, 'es-ES');
    const summary = usageSummary(model);
    for (const value of [model.period, model.used, model.remaining, model.dailyAverage, model.allowance,
      model.projection, model.summary, model.renewal]) assert.ok(summary.includes(value));
    assert.doesNotMatch(summary, /secret|corp\.ghe/);
    const stale = createViewModel({ ...state, phase: 'error' }, clock, 'all', false, '', 0);
    assert.match(usageSummary(stale), /Out of date/);
  });
});

describe('Optional alerts', () => {
  const settings = { enabled: true, thresholds: [90, 80, 90, 100, -1, 0, 40.1, '10', 101], overPace: true };
  const high = { ...state, snapshot: { ...snapshot, used: 3510, usedPercent: 90 } };
  it('coalesces valid thresholds and excludes stale, pending and simulated readings', () => {
    assert.deepEqual(usageAlerts(high, clock.now(), 'all', false, settings), [80, 90, 'overPace']);
    assert.deepEqual(usageAlerts(high, clock.now(), 'all', true, settings), []);
    assert.deepEqual(usageAlerts(high, new Date(end), 'all', false, settings), []);
    assert.deepEqual(usageAlerts(high, clock.now(), 'all', false, { ...settings, enabled: false }), []);
    assert.deepEqual(usageAlerts({ ...high, phase: 'error' }, clock.now(), 'all', false, settings), []);
    const pending = { ...high, snapshot: { ...high.snapshot, asOf: start } };
    assert.deepEqual(usageAlerts(pending, clock.now(), 'all', false, settings), []);
  });

  it('retains the union of simultaneous claims from windows with different readings', async () => {
    const storage = await mkdtemp(join(tmpdir(), 'pace-overlap-'));
    try {
      const results = await Promise.all([
        claimAlerts(storage, 'first', start, [80, 90]),
        claimAlerts(storage, 'first', start, [80, 'overPace']),
        claimAlerts(storage, 'first', start, [80, 90, 100]),
      ]);
      assert.deepEqual(results.flat().map(String).sort(), ['100', '80', '90', 'overPace']);
      assert.deepEqual(await claimAlerts(storage, 'first', start, [80, 90, 100, 'overPace']), []);
    } finally {
      await rm(storage, { recursive: true, force: true });
    }
  });

  it('claims a batch once across windows, restarts, projection changes and cycle resets', async () => {
    const storage = await mkdtemp(join(tmpdir(), 'pace-alerts-'));
    try {
      const batch = () => claimAlerts(storage, 'first', start, [80, 90]);
      const results = await Promise.all([batch(), batch(), batch()]);
      assert.deepEqual(results.flat(), [80, 90]);
      assert.deepEqual(await batch(), []);
      assert.deepEqual(await claimAlerts(storage, 'first', start, [80, 90, 'overPace']), ['overPace']);
      assert.deepEqual(await claimAlerts(storage, 'first', end, [80]), [80]);
      assert.deepEqual(await claimAlerts(storage, 'second', start, [80]), [80]);
    } finally {
      await rm(storage, { recursive: true, force: true });
    }
  });
});
