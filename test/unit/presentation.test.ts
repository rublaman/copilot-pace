import * as assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';
import { normalizeQuota } from '../../src/domain';
import { boundedFixture, MockSessions, MockTransport, resolveScenario, scenarioLabels } from '../../src/mocks';
import { demoClock } from '../fixtures';
import { createViewModel, renderHtml, renderHover, hoverCommands, type ViewModel } from '../../src/presentation';
import { QuotaService } from '../../src/service';
import { SafeError } from '../../src/transport';
import { resolveChartStyle } from '../../src/chart';

interface PanelElement {
  textContent: string; value: string; hidden?: boolean; disabled?: boolean;
  contains(node: unknown): boolean; focus(): void; open?: boolean;
  clientWidth: number; clientHeight: number; offsetWidth: number;
  attributes: Map<string, string>; children: PanelElement[];
  style: { top?: string; left?: string; transform?: string };
  setAttribute(key: string, value: string): void;
  addEventListener(event: string, listener: (event: { target: { value: string } }) => void): void;
  appendChild(child: PanelElement): void; replaceChildren(): void; click(): void; change(value: string): void;
  dispatch(event: string, key?: string): void;
}

function panelElement(): PanelElement {
  const attributes = new Map<string, string>();
  const listeners = new Map<string, (event: { target: { value: string }; key?: string; preventDefault?(): void }) => void>();
  return {
    focus() { this.dispatch('focus'); }, contains: () => false, textContent: '', value: '', attributes, children: [], style: {},
    clientWidth: 400, clientHeight: 160, offsetWidth: 240,
    setAttribute: (key, value) => { attributes.set(key, value); },
    addEventListener: (event, listener) => { listeners.set(event, listener); },
    appendChild(child) { this.children.push(child); },
    replaceChildren() { this.children = []; },
    click: () => listeners.get('click')?.({ target: { value: '' } }),
    dispatch: (event, key) => listeners.get(event)?.({ target: { value: '' }, key, preventDefault() {} }),
    change(value) {
      this.value = value;
      listeners.get('change')?.({ target: { value } });
    },
  };
}

function panelElements(model: ViewModel, updates: Array<ViewModel | ((elements: Map<string, PanelElement>) => void)> = [], messages: unknown[] = [], timer?: { tick?: () => void; now: number }) {
  const elements = new Map<string, PanelElement>();
  const html = renderHtml(model, 'safe-nonce');
  for (const [, id] of html.matchAll(/id="([\w]+)"/g)) {
    elements.set(id!, panelElement());
  }
  const script = html.match(/<script nonce="safe-nonce">([\s\S]*?)<\/script>/)?.[1];
  assert.ok(script);
  let update!: (event: { data: { type: string; model: ViewModel } }) => void;
  runInNewContext(script, {
    acquireVsCodeApi: () => ({ postMessage: (message: unknown) => messages.push(message) }),
    document: { getElementById: (id: string) => elements.get(id), createElementNS: () => panelElement(), createElement: () => panelElement() },
    Date: { now: () => timer?.now ?? model.now },
    window: {
      setInterval: (callback: () => void) => {
        if (timer) timer.tick = callback;
        return 1;
      },
      clearInterval: () => {},
      addEventListener: (_event: string, listener: typeof update) => { update = listener; },
    },
  });
  for (const next of updates) {
    if (typeof next === 'function') next(elements);
    else update({ data: { type: 'state', model: next } });
  }
  return elements;
}

describe('History ranges and inspection', () => {
  const day = 86_400_000;
  const start = Date.UTC(2026, 9, 1);
  const end = start + 31 * day;
  const now = start + 15.5 * day;
  const clock = { now: () => new Date(now) };
  const snapshot = { kind: 'bounded' as const, used: 1860, total: 3100, usedPercent: 60, asOf: now, cycle: { start, end } };
  const history = [0, 2, 8, 9, 11, 15.5].map(offset => ({ at: start + offset * day, used: offset * 120, total: 3100, start, end }));
  const dailyUsage = Array.from({ length: 16 }, (_, index) => ({
    day: start + index * day, used: index < 8 ? 50 : 100, partial: index === 15,
  }));
  const state = { phase: 'ready' as const, snapshot, dailyUsage };

  for (const chartStyle of ['line', 'columns'] as const) {
    for (const chartMetric of ['daily', 'cumulative'] as const) {
      it(`clips ${chartMetric} ${chartStyle} to UTC dates and keeps the original budget`, () => {
        for (const chartRange of ['7', '14'] as const) {
          const model = createViewModel(state, clock, 'all', false, '', 0, 'en', { history, chartRange, chartStyle, chartMetric });
          const first = 16 - Number(chartRange);
          assert.equal(model.history[0]!.at, start + first * day);
          assert.equal(model.history[0]!.connect, false);
          assert.equal(model.historyEnd, 'Oct 16');
          assert.equal(model.historyForecast.length, 0);
          assert.equal(model.historyBudget[0]!.x, 32);
          assert.equal(model.historyBudget.at(-1)!.x, 552);
          if (chartMetric === 'daily') {
            assert.equal(model.history.length, Number(chartRange));
            assert.match(model.history[0]!.label, /Expected: 100/);
            assert.match(model.history.at(-1)!.label, /Partial$/);
          } else {
            assert.equal(model.history[1]!.connect, false);
            assert.ok(model.history[0]!.label.includes('Expected: ' + first * 100));
            assert.match(model.history.at(-1)!.label, /Difference: \+310 · Used: 1,860 credits/);
          }
          const messages: unknown[] = [];
          const panel = panelElements(model, [], messages);
          assert.equal(panel.get('chartRange')!.value, chartRange);
          panel.get('chartRange')!.change('cycle');
          assert.equal(JSON.stringify(messages.at(-1)), JSON.stringify({ action: 'chartRange', value: 'cycle' }));
        }
      });
    }
  }

  it('keeps today independent of sparse observations and clips at the cycle start', () => {
    const model = createViewModel(state, clock, 'all', false, '', 0, 'en', { history: history.slice(0, 1), chartRange: '7' });
    assert.equal(model.historyMessage, model.text.rangeEmpty);
    assert.equal(model.history.length, 0);
    const early = createViewModel(state, { now: () => new Date(start + day) }, 'all', false, '', 0, 'en', { history, chartRange: '14' });
    assert.equal(early.historyStart, 'Oct 1');
    assert.equal(early.todayX, 422);
    assert.equal(early.history[0]!.x, 32);
    assert.equal(early.weeklyComparison, early.text.weekShort);
    assert.equal(panelElements(early).get('historyToday')!.attributes.get('d'), 'M422 16V166');
  });

  it('separates adjacent UTC columns while inspecting their real observation times', () => {
    const midnight = start + 10 * day;
    const history = [midnight - 1000, midnight + 1000].map(at => ({ at, used: 1000, total: 3100, start, end }));
    const model = createViewModel(state, clock, 'all', false, '', 0, 'en', { history, chartStyle: 'columns' });
    const [before, after] = model.historyColumns;
    assert.ok(after!.x - before!.x > 14);
    assert.match(before!.label, /11:59:59 PM UTC/);
    assert.match(after!.label, /12:00:01 AM UTC/);
    assert.doesNotMatch(after!.label, /Difference: [+-]0 ·/);
  });

  it('restores keyboard details on pointer exit unless dismissed', () => {
    const model = createViewModel(state, clock, 'all', false, '', 0, 'en', { history });
    const panel = panelElements(model);
    const points = panel.get('historyPoints')!.children.filter(point => point.attributes.has('tabindex'));
    const tooltip = panel.get('historyTooltip')!;
    points[0]!.focus();
    points[1]!.dispatch('pointerenter');
    assert.equal(tooltip.textContent, model.history[1]!.label);
    points[1]!.dispatch('pointerleave');
    assert.equal(tooltip.hidden, false);
    assert.equal(tooltip.textContent, model.history[0]!.label);
    points[0]!.dispatch('keydown', 'Escape');
    points[1]!.dispatch('pointerenter');
    points[1]!.dispatch('pointerleave');
    assert.equal(tooltip.hidden, true);
  });

  it('projects from the matching observation, scales excess and stops on stale or mismatched readings', () => {
    const model = createViewModel(state, clock, 'all', false, '', 0, 'en', { history });
    assert.equal(model.historyMaximum, '3,720 credits');
    assert.deepEqual(model.historyForecast[0], { x: model.history.at(-1)!.x, y: model.history.at(-1)!.y });
    assert.deepEqual(model.historyForecast.at(-1), { x: 552, y: 24 });
    const panel = panelElements(model);
    assert.equal(panel.get('forecastKey')!.hidden, false);
    assert.equal(panel.get('historyPoints')!.children.at(-1)!.children[1]!.attributes.get('r'), '10');
    const weekdays = createViewModel(state, clock, 'weekdays', false, '', 0, 'en', { history });
    assert.equal(weekdays.historyForecast[1]!.y, weekdays.historyForecast[3]!.y);
    const stale = createViewModel({ ...state, phase: 'error' }, clock, 'all', false, '', 0, 'en', { history });
    assert.equal(panelElements(model, [stale]).get('historyForecast')!.attributes.get('d'), '');
    for (const options of [{ chartStyle: 'columns' }, { chartMetric: 'daily' }, { history: history.slice(0, -1) }] as const) {
      assert.deepEqual(createViewModel(state, clock, 'all', false, '', 0, 'en', { history, ...options }).historyForecast, []);
    }
  });

  it('compares completed weeks independently of the range and refuses partial or missing eligible days', () => {
    const model = createViewModel(state, clock, 'all', false, '', 0, 'en', { chartRange: '7' });
    assert.match(model.weeklyComparison, /Oct 9 – Oct 15: 700 credits/);
    assert.match(model.weeklyComparison, /Difference: \+350 credits · \+100%/);
    const incomplete = dailyUsage.filter((_, i) => i !== 2).map((item, i) => ({ ...item, partial: i === 9 }));
    const missing = createViewModel({ ...state, dailyUsage: incomplete }, clock, 'all', false, '', 0, 'en');
    assert.equal(missing.weeklyComparison.match(/Missing or partial days: 1/g)?.length, 2);
    assert.doesNotMatch(missing.weeklyComparison, /Difference/);
    const weekdays = createViewModel({ ...state, dailyUsage: incomplete }, clock, 'weekdays', false, '', 0, 'es-ES');
    assert.match(weekdays.weeklyComparison, /Diferencia: \+250 créditos · \+100%/);
    const zero = dailyUsage.map((item, i) => ({ ...item, used: i < 8 ? 0 : item.used }));
    const baseline = createViewModel({ ...state, dailyUsage: zero }, clock, 'all', false, '', 0, 'en');
    assert.ok(baseline.weeklyComparison.includes(baseline.text.weekBaseline));
    assert.doesNotMatch(baseline.weeklyComparison, /NaN|Infinity|%/);
    const hidden = createViewModel(state, clock, 'all', false, '', 0, 'en', { privacy: true, history });
    assert.equal(hidden.weeklyComparison, '');
    assert.deepEqual(hidden.historyForecast, []);
    assert.equal(panelElements(model, [hidden]).get('weekSummary')!.hidden, true);
  });
});

describe('Forecast, history and appearance presentation', () => {
  const snapshot = normalizeQuota(boundedFixture(10000, 6000, demoClock.now()), demoClock.now());
  it('renders the forecast and hides it when the retained snapshot is stale', () => {
    const model = createViewModel({ phase: 'ready', snapshot }, demoClock, 'all', false, '', 0);
    assert.ok(model.depletion.includes('Oct'));
    assert.equal(model.excess, '2,400 credits');
    assert.ok(renderHover(model).includes('Estimated exhaustion:'));
    const stale = createViewModel({ phase: 'error', snapshot }, demoClock, 'all', false, '', 0);
    assert.equal(stale.depletion, '—');
    assert.equal(stale.excess, '—');
  });
  it('keeps projection, exhaustion and excess anchored to the same observation', () => {
    const later = { now: () => new Date('2026-10-17T00:00Z') };
    const first = createViewModel({ phase: 'ready', snapshot }, demoClock, 'all', false, '', 0);
    const reopened = createViewModel({ phase: 'ready', snapshot }, later, 'all', false, '', 0);
    assert.equal(reopened.projection, first.projection);
    assert.equal(reopened.depletion, first.depletion);
    assert.equal(reopened.excess, first.excess);
  });
  it('draws observations while leaving offline gaps, budget changes and corrections disconnected', () => {
    const start = Date.parse('2026-10-01T00:00Z');
    const end = Date.parse('2026-11-01T00:00Z');
    const base = Date.parse('2026-10-12T00:00Z');
    const history = [
      { at: base, used: 100, total: 10000, start, end },
      { at: base + 3600000, used: 120, total: 10000, start, end },
      { at: base + 7200000, used: 110, total: 10000, start, end },
      { at: base + 10800000, used: 130, total: 12000, start, end },
      { at: base + 86400000, used: 140, total: 12000, start, end },
      { at: base, used: 100, start: 0, end: 1 },
    ];
    const model = createViewModel({ phase: 'ready', snapshot }, demoClock, 'all', false, '', 0, 'en', { statusStyle: 'bar', history });
    assert.deepEqual(model.history.map(point => point.connect), [false, true, false, false, false]);
    const elements = panelElements(model);
    assert.equal(elements.get('historyPlot')?.hidden, false);
    const shapes = elements.get('historyPoints')!.children;
    const lines = shapes.filter(shape => shape.attributes.get('class')?.startsWith('chart-line'));
    assert.equal(lines.length, 2);
    assert.equal(lines[0]!.attributes.get('d'), lines[1]!.attributes.get('d'));
    assert.equal(shapes.filter(shape => shape.attributes.get('class')?.startsWith('chart-area')).length, 0);
    assert.equal(shapes.find(shape => shape.attributes.get('class')?.startsWith('chart-dot'))?.attributes.get('aria-label'), model.history[0]?.label);
    assert.ok(elements.get('historyBudget')?.attributes.get('d')?.startsWith('M32 168L'));
    const empty = createViewModel({ phase: 'disconnected' }, demoClock, 'all', false, '', 0);
    const updated = panelElements(model, [empty]);
    assert.equal(updated.get('historyPlot')?.hidden, true);
    assert.equal(updated.get('historyPoints')?.children.length, 0);
  });
  it('uses the weekday calendar for the ideal history line', () => {
    const model = createViewModel({ phase: 'ready', snapshot }, demoClock, 'weekdays', false, '', 0);
    assert.equal(model.historyBudget[2]?.y, model.historyBudget[3]?.y);
    assert.equal(model.historyBudget[3]?.y, model.historyBudget[4]?.y);
    assert.notEqual(model.historyBudget[4]?.y, model.historyBudget[5]?.y);
  });
  it('shows localized credits for every point and column on hover and keyboard focus', () => {
    const start = Date.parse('2026-10-01T00:00Z');
    const end = Date.parse('2026-11-01T00:00Z');
    const at = Date.parse('2026-10-12T10:00Z');
    const history = [100, 150.5, 175].map((used, index) => ({ at: at + index * 3600000, used, total: 10000, start, end }));
    const dailyUsage = [
      { day: start, used: 0, partial: false },
      { day: at - 36000000, used: 150.5, partial: true },
    ];
    for (const language of ['en', 'es-ES'] as const) {
      for (const chartMetric of ['cumulative', 'daily'] as const) {
        for (const chartStyle of ['line', 'columns'] as const) {
          const model = createViewModel({ phase: 'ready', snapshot, dailyUsage }, demoClock, 'all', false, '', 0, language, { history, chartMetric, chartStyle });
          const elements = panelElements(model);
          const tooltip = elements.get('historyTooltip')!;
          const shapes = elements.get('historyPoints')!.children.filter(shape => shape.attributes.has('tabindex'));
          const points = chartStyle === 'columns' ? model.historyColumns : model.history;
          assert.equal(shapes.length, points.length);
          assert.equal(tooltip.hidden, true);
          if (chartMetric === 'daily' && chartStyle === 'columns') {
            const zeroColumn = shapes[0]!;
            assert.equal(zeroColumn.children[0]!.attributes.get('height'), '0.5');
            assert.ok(Number(zeroColumn.children[1]!.attributes.get('height')) >= 10);
            assert.equal(zeroColumn.children[1]!.attributes.get('class'), 'chart-column-hit');
          }
          for (const [index, shape] of shapes.entries()) {
            assert.equal(shape.attributes.get('aria-label'), points[index]!.label);
            shape.dispatch('pointerenter');
            assert.equal(tooltip.hidden, false);
            assert.equal(tooltip.textContent, points[index]!.label);
            assert.match(tooltip.textContent, /UTC/);
            assert.ok(tooltip.textContent.includes(model.text.credits));
            const position = Number.parseFloat(tooltip.style.left!) / 100;
            assert.equal(tooltip.style.transform, `translateX(-${tooltip.style.left})`);
            const left = (400 - tooltip.offsetWidth) * position;
            assert.ok(left >= 0);
            assert.ok(left + tooltip.offsetWidth <= 400);
            shape.dispatch('pointerleave');
            assert.equal(tooltip.hidden, true);
            shape.dispatch('focus');
            assert.equal(tooltip.hidden, false);
            shape.dispatch('keydown', 'Escape');
            assert.equal(tooltip.hidden, true);
            shape.dispatch('focus');
            shape.dispatch('blur');
            assert.equal(tooltip.hidden, true);
          }
          if (chartMetric === 'daily') assert.ok(tooltip.textContent.endsWith(model.text.historyPartial));
        }
      }
    }
  });
  it('clears an open chart tooltip when the panel updates or history disappears', () => {
    const start = Date.parse('2026-10-01T00:00Z');
    const end = Date.parse('2026-11-01T00:00Z');
    const history = [{ at: start, used: 100, total: 10000, start, end }];
    const model = createViewModel({ phase: 'ready', snapshot }, demoClock, 'all', false, '', 0, 'en', { history });
    const empty = createViewModel({ phase: 'disconnected' }, demoClock, 'all', false, '', 0);
    for (const next of [model, empty]) {
      const elements = panelElements(model, [current => {
        current.get('historyPoints')!.children[0]!.dispatch('pointerenter');
        assert.equal(current.get('historyTooltip')!.hidden, false);
      }, next]);
      assert.equal(elements.get('historyTooltip')!.hidden, true);
    }
  });
  it('labels the monthly target and the daily calendar limits at the dashed reference', () => {
    const cumulative = createViewModel({ phase: 'ready', snapshot }, demoClock, 'all', false, '', 0);
    assert.equal(cumulative.historyBudgetTarget, '10,000 credits');
    assert.equal(cumulative.historyBudgetTargetY, cumulative.historyBudget.at(-1)?.y);
    assert.equal(cumulative.historyBudgetTargetHint, 'Cycle budget');
    const daily = createViewModel({ phase: 'ready', snapshot }, demoClock, 'all', false, '', 0, 'es-ES', { chartMetric: 'daily' });
    assert.equal(daily.historyBudgetTarget, '322,6 créditos');
    assert.equal(daily.historyBudgetTargetY, daily.historyBudget.at(-1)?.y);
    assert.equal(daily.historyBudgetTargetHint, 'Límite medio diario');
    assert.equal(daily.historyCalendarTicks.length, 0);
    const weekdays = createViewModel({ phase: 'ready', snapshot }, demoClock, 'weekdays', false, '', 0, 'es-ES', { chartMetric: 'daily' });
    assert.equal(weekdays.historyBudgetTarget, '454,5 créditos');
    assert.equal(weekdays.historyBudgetTargetHint, 'Límite por día laborable');
    assert.deepEqual(weekdays.historyCalendarTicks.map(tick => tick.label), ['3 oct', '5 oct', '10 oct', '12 oct', '17 oct', '19 oct', '24 oct', '26 oct', '31 oct']);
    const elements = panelElements(weekdays);
    assert.equal(elements.get('historyCalendarTicks')!.children.length, 9);
    assert.equal(elements.get('historyCalendarMarks')!.children.length, 9);
    assert.equal(elements.get('historyBudgetTarget')!.textContent, '454,5 créditos');
    const unknown = createViewModel({ phase: 'ready', snapshot: { kind: 'usageOnly', used: 6000, asOf: snapshot.asOf, cycle: snapshot.cycle } }, demoClock, 'all', false, '', 0);
    assert.equal(unknown.historyBudgetTarget, '');
    assert.equal(panelElements(unknown).get('historyBudgetTargetPosition')!.hidden, true);
  });
  it('explains the projected cycle total and shows total used credits in both hover languages', () => {
    for (const language of ['en', 'es-ES'] as const) {
      const model = createViewModel({ phase: 'ready', snapshot }, demoClock, 'all', false, '', 0, language);
      const elements = panelElements(model);
      assert.equal(elements.get('projectionHint')!.textContent, model.text.projectionHint);
      assert.ok(renderHover(model).includes(`${model.text.usedHover}: <span style="color:var(--vscode-charts-red);">**${model.used}**</span>`));
    }
  });
  it('migrates removed area and unsupported chart settings to a line', () => {
    for (const value of ['area', undefined, 'invalid', '__proto__']) assert.equal(resolveChartStyle(value), 'line');
    assert.equal(resolveChartStyle('columns'), 'columns');
  });
  it('offers file and location actions without exposing a path and disables both when unavailable', () => {
    const account = { id: 'account', label: 'Test' };
    const available = createViewModel({ phase: 'ready', snapshot, account }, demoClock, 'all', false, '', 0, 'es-ES', { historyFileAvailable: true });
    const messages: unknown[] = [];
    const elements = panelElements(available, [], messages);
    assert.equal(elements.has('historyPath'), false);
    assert.equal(elements.get('historyFile')!.hidden, false);
    assert.equal(elements.get('openHistory')!.disabled, false);
    assert.equal(elements.get('revealHistory')!.disabled, false);
    assert.equal(elements.get('revealHistory')!.textContent, 'Mostrar ubicación');
    elements.get('revealHistory')!.click();
    assert.equal(JSON.stringify(messages.at(-1)), JSON.stringify({ action: 'revealHistory' }));
    elements.get('openHistory')!.click();
    assert.equal(JSON.stringify(messages.at(-1)), JSON.stringify({ action: 'openHistory' }));
    const empty = createViewModel({ phase: 'disconnected' }, demoClock, 'all', false, '', 0);
    const cleared = panelElements(available, [empty]);
    assert.equal(cleared.get('openHistory')!.disabled, true);
    assert.equal(cleared.get('revealHistory')!.disabled, true);
  });
  it('hides local file controls without an account and restores them after login', () => {
    for (const language of ['en', 'es-ES'] as const) {
      const account = { id: 'account', label: 'Test' };
      const disconnected = createViewModel({ phase: 'disconnected' }, demoClock, 'all', false, '', 0, language, { historyFileAvailable: true });
      assert.equal(disconnected.canOpenHistory, false);
      assert.equal(panelElements(disconnected).get('historyFile')!.hidden, true);
      const loading = createViewModel({ phase: 'loading' }, demoClock, 'all', false, '', 0, language);
      assert.equal(panelElements(loading).get('historyFile')!.hidden, true);
      const connected = createViewModel({ phase: 'ready', snapshot, account }, demoClock, 'all', false, '', 0, language);
      const signedIn = panelElements(disconnected, [connected]);
      assert.equal(signedIn.get('historyFile')!.hidden, false);
      assert.equal(signedIn.get('openHistory')!.disabled, true);
      assert.equal(signedIn.get('revealHistory')!.disabled, true);
      assert.equal(panelElements(connected, [disconnected]).get('historyFile')!.hidden, true);
      assert.equal(panelElements(connected, [disconnected, connected]).get('historyFile')!.hidden, false);
    }
  });
  it('localizes appearance controls, sends the selected style and reports storage errors', () => {
    const model = createViewModel({ phase: 'ready', snapshot }, demoClock, 'all', false, '', 0, 'es-ES', { statusStyle: 'dots', historyFailed: true });
    const messages: unknown[] = [];
    const elements = panelElements(model, [], messages);
    assert.equal(elements.get('statusStyle')?.value, 'dots');
    assert.equal(elements.get('styleBar')?.textContent, 'Barra segmentada');
    assert.equal(elements.get('historyMessage')?.textContent, model.text.historyError);
    elements.get('statusStyle')?.change('bar');
    assert.equal(JSON.stringify(messages.at(-1)), JSON.stringify({ action: 'statusStyle', value: 'bar' }));
    assert.equal(model.statusDescription, '60% consumido · Ritmo excesivo');
  });
  it('defaults to a line and switches to last-per-day cumulative columns without changing the observations', () => {
    const start = Date.parse('2026-10-01T00:00Z');
    const end = Date.parse('2026-11-01T00:00Z');
    const at = Date.parse('2026-10-12T10:00Z');
    const history = [
      { at, used: 100, total: 10000, start, end },
      { at: at + 3600000, used: 150, total: 10000, start, end },
      { at: at + 86400000, used: 300, total: 10000, start, end },
    ];
    const initial = createViewModel({ phase: 'ready', snapshot }, demoClock, 'all', false, '', 0, 'en', { history });
    const line = createViewModel({ phase: 'ready', snapshot }, demoClock, 'all', false, '', 0, 'en', { history, chartStyle: 'line' });
    const columns = createViewModel({ phase: 'ready', snapshot }, demoClock, 'all', false, '', 0, 'es-ES', { history, chartStyle: 'columns' });
    assert.equal(initial.chartStyle, 'line');
    assert.ok(!renderHtml(initial, 'safe-nonce').includes('value="area"'));
    const lineShapes = panelElements(initial, [line]).get('historyPoints')!.children;
    assert.ok(lineShapes.some(shape => shape.attributes.get('class')?.startsWith('chart-line')));
    assert.ok(!lineShapes.some(shape => shape.attributes.get('class')?.startsWith('chart-area')));
    assert.deepEqual(line.history, initial.history);
    assert.equal(columns.history.length, 3);
    assert.equal(columns.historyColumns.length, 2);
    assert.equal(columns.historyColumns[0]?.y, columns.history[1]?.y);
    const messages: unknown[] = [];
    const elements = panelElements(line, [columns], messages);
    assert.equal(elements.get('historyPoints')?.children.length, 2);
    assert.ok(elements.get('historyPoints')?.children.every(shape => shape.attributes.get('class')?.startsWith('chart-column')));
    assert.equal(elements.get('historyColumnsNote')?.hidden, false);
    assert.equal(elements.get('chartColumns')?.textContent, 'Columnas');
    assert.equal(elements.get('chartStyle')?.value, 'columns');
    elements.get('chartStyle')?.change('line');
    assert.equal(JSON.stringify(messages.at(-1)), JSON.stringify({ action: 'chartStyle', value: 'line' }));
  });
  it('renders reported daily credits with partial local fallback and keeps unknown days empty', () => {
    const start = Date.parse('2026-10-01T00:00Z');
    const end = Date.parse('2026-11-01T00:00Z');
    const at = Date.parse('2026-10-12T10:00Z');
    const history = [
      { at, used: 100, total: 10000, start, end },
      { at: at + 3600000, used: 150, total: 10000, start, end },
      { at: at + 86400000, used: 300, total: 10000, start, end },
      { at: at + 90000000, used: 325, total: 10000, start, end },
    ];
    const dailyUsage = [{ day: Date.parse('2026-10-12T00:00Z'), used: 200, partial: false }];
    for (const chartStyle of ['line', 'columns'] as const) {
      const model = createViewModel({ phase: 'ready', snapshot, dailyUsage }, demoClock, 'all', false, '', 0, 'es-ES', { history, chartMetric: 'daily', chartStyle });
      assert.equal(model.history.length, 2);
      assert.match(model.history[0]!.label, /200 créditos$/);
      assert.match(model.history[1]!.label, /25 créditos · Parcial$/);
      assert.equal(model.historyLatest, '25 créditos');
      const messages: unknown[] = [];
      const elements = panelElements(model, [], messages);
      assert.equal(elements.get('metricDaily')!.attributes.get('aria-pressed'), 'true');
      assert.equal(elements.get('historyColumnsNote')!.hidden, true);
      assert.equal(elements.get('historyMetricLabel')!.textContent, 'Créditos diarios');
      assert.match(elements.get('historyChart')!.attributes.get('aria-label')!, /por día UTC/);
      elements.get('metricCumulative')!.click();
      assert.equal(JSON.stringify(messages.at(-1)), JSON.stringify({ action: 'chartMetric', value: 'cumulative' }));
    }
  });
  for (const reported of [false, true]) {
    for (const chartStyle of ['line', 'columns'] as const) {
      it(`colors ${reported ? 'reported' : 'local'} ${chartStyle} values green within pace and red over pace`, () => {
        const start = Date.parse('2026-10-01T00:00Z');
        const end = Date.parse('2026-11-01T00:00Z');
        const day = Date.parse('2026-10-12T00:00Z');
        const history = [
          { at: day + 3600000, used: 5000, total: 10000, start, end },
          { at: day + 7200000, used: 5100, total: 10000, start, end },
          { at: day + 86400000 + 3600000, used: 5200, total: 10000, start, end },
          { at: day + 86400000 + 7200000, used: 6000, total: 10000, start, end },
        ];
        const dailyUsage = reported ? [{ day, used: 100, partial: false }, { day: day + 86400000, used: 800, partial: false }] : undefined;
        const model = createViewModel({ phase: 'ready', snapshot, dailyUsage }, demoClock, 'all', false, '', 0, 'en', { history, chartMetric: 'daily', chartStyle });
        assert.deepEqual(model.history.map(point => point.tone), ['good', 'over']);
        assert.equal(model.historyLatestTone, 'over');
        assert.ok(model.history[0]!.label.includes('Within budget pace'));
        assert.ok(model.history[1]!.label.includes('Over budget pace'));
        assert.equal(model.history.every(point => point.partial), !reported);
        const elements = panelElements(model);
        const shapes = elements.get('historyPoints')!.children;
        assert.equal(elements.get('historyWithinLabel')!.hidden, false);
        assert.equal(elements.get('historyOverLabel')!.hidden, false);
        assert.equal(elements.get('historyObservedLabel')!.hidden, true);
        assert.equal(elements.get('historyLatest')!.attributes.get('data-chart-tone'), 'over');
        if (chartStyle === 'columns') {
          assert.match(shapes[0]!.attributes.get('class')!, /chart-column good/);
          assert.match(shapes[1]!.attributes.get('class')!, /chart-column over/);
        } else {
          const within = shapes.find(shape => shape.attributes.get('class') === 'chart-line good')!;
          const over = shapes.find(shape => shape.attributes.get('class') === 'chart-line over')!;
          assert.equal(within.attributes.get('clip-path'), 'url(#historyWithinClip)');
          assert.equal(over.attributes.get('clip-path'), 'url(#historyOverClip)');
          assert.equal(within.attributes.get('d'), over.attributes.get('d'));
          assert.ok(elements.get('historyWithinClipShape')!.attributes.get('d')!.endsWith('L552 192L32 192Z'));
          assert.ok(elements.get('historyOverClipShape')!.attributes.get('d')!.endsWith('L552 0L32 0Z'));
        }
      });
    }
  }
  it('compares cumulative usage with the budget at each observation rather than the full monthly limit', () => {
    const start = Date.parse('2026-10-01T00:00Z');
    const end = Date.parse('2026-11-01T00:00Z');
    const at = Date.parse('2026-10-12T00:00Z');
    const expected = 10000 * 11 / 31;
    const history = [
      { at, used: expected, total: 10000, start, end },
      { at: at + 3600000, used: expected + 1000, total: 10000, start, end },
    ];
    const model = createViewModel({ phase: 'ready', snapshot }, demoClock, 'all', false, '', 0, 'en', { history });
    assert.deepEqual(model.history.map(point => point.tone), ['good', 'over']);
  });
  it('uses a zero weekend budget in weekday mode and stays neutral without a known budget', () => {
    const day = Date.parse('2026-10-03T00:00Z');
    const dailyUsage = [{ day, used: 0, partial: false }, { day: day + 86400000, used: 1, partial: false }];
    const weekend = createViewModel({ phase: 'ready', snapshot, dailyUsage }, demoClock, 'weekdays', false, '', 0, 'en', { chartMetric: 'daily' });
    assert.deepEqual(weekend.history.map(point => point.tone), ['good', 'over']);
    const unknown = createViewModel({ phase: 'ready', snapshot: { kind: 'usageOnly', used: 6000, asOf: snapshot.asOf, cycle: snapshot.cycle }, dailyUsage }, demoClock, 'all', false, '', 0, 'en', { chartMetric: 'daily' });
    assert.ok(unknown.history.every(point => point.tone === 'neutral'));
    const elements = panelElements(unknown);
    assert.equal(elements.get('historyWithinLabel')!.hidden, true);
    assert.equal(elements.get('historyOverLabel')!.hidden, true);
    assert.equal(elements.get('historyObservedLabel')!.hidden, false);
    assert.ok(elements.get('historyPoints')!.children.every(shape => !shape.attributes.has('clip-path')));
  });
});

describe('Presentation and demo scenarios', () => {
  const snapshot = normalizeQuota(boundedFixture(10000, 4000, demoClock.now()), demoClock.now());
  it('shows remaining credits and sustainable daily allowance in English', () => {
    const model = createViewModel({ phase: 'ready', snapshot }, demoClock, 'all', true, 'Demo', 0);
    assert.equal(model.remaining, '6,000 credits');
    assert.equal(model.dailyAverage, '266.7 / day');
    assert.equal(model.allowance, '375 / day');
    assert.equal(model.baseRate, '322.6 / day');
    assert.equal(model.cycleProgress, '48.4%');
    assert.equal(model.daysLeft, '16 days left');
    assert.equal(model.period, 'October 2026');
    assert.equal(model.projection, '8,266.7 credits (82.7%)');
    const hover = renderHover(model);
    assert.ok(!hover.includes('Today:'));
    assert.ok(hover.includes('Daily allowance: **375 / day** · Mon–Sun'));
    assert.ok(!hover.includes('Every day'));
    assert.equal(hover.match(/Daily allowance/g)?.length, 1);
    assert.ok(!hover.includes('266.7 / day'));
  });
  it('uses eligible weekdays for the baseline, allowance and progress', () => {
    const model = createViewModel({ phase: 'ready', snapshot }, demoClock, 'weekdays', true, 'Demo', 0);
    assert.equal(model.daysLeft, '11 weekdays left');
    assert.equal(model.cycleProgress, '50%');
    assert.equal(model.dailyAverage, '363.6 / day');
    assert.equal(model.allowance, '545.5 / day');
    const hover = renderHover(model);
    assert.ok(hover.includes('Daily allowance: **545.5 / day** · Mon–Fr'));
    assert.equal(hover.match(/Mon–Fr/g)?.length, 1);
  });
  it('does not invent an allowance for an unknown budget or expired cycle', () => {
    for (const state of [
      { kind: 'usageOnly' as const, used: 15, asOf: 0 },
      { kind: 'bounded' as const, used: 15, total: 20, usedPercent: 75, asOf: 0, cycle: { start: 0, end: 86400000 } },
    ]) {
      const model = createViewModel({ phase: 'ready', snapshot: state }, demoClock, 'all', false, '', 0);
      assert.equal(model.allowance, '—');
      assert.equal(model.cycleValue, null);
      assert.equal(model.projection, '—');
      assert.ok(!renderHover(model).includes('Daily allowance'));
      assert.ok(!renderHover(model).includes('Today:'));
    }
  });
  it('keeps early-cycle averages pending and exhausted allowances at zero', () => {
    const early = createViewModel({ phase: 'ready', snapshot }, { now: () => new Date('2026-10-01T12:00Z') }, 'all', true, 'Demo', 0);
    assert.equal(early.dailyAverage, '—');
    assert.equal(early.summary, 'Calculating pace');
    const exhausted = createViewModel({ phase: 'ready', snapshot: normalizeQuota(boundedFixture(3900, 3900, demoClock.now()), demoClock.now()) }, demoClock, 'all', true, 'Demo', 0);
    assert.equal(exhausted.remaining, '0 credits');
    assert.equal(exhausted.allowance, '0 / day');
    assert.ok(renderHover(exhausted).includes('Daily allowance: **0 / day** · Mon–Sun'));
    assert.ok(renderHover(early).includes('A daily estimate will appear after one full eligible day.'));
  });
  it('keeps a compact hover while retaining the breakdown in the detail panel', () => {
    const model = createViewModel({ phase: 'ready', snapshot, updatedAt: demoClock.now().getTime() }, demoClock, 'weekdays', false, '', 0);
    const hover = renderHover(model);
    assert.ok(hover.startsWith('**Copilot Pace** · '));
    assert.doesNotMatch(hover, /data:image|[\u2002\u200b\u3000]/);
    const groups = hover.split('\n\n---\n\n');
    assert.equal(groups.length, 4);
    assert.ok(groups[0]?.includes(model.text.remainingHover));
    assert.ok(groups[1]?.includes(model.text.allowanceHover));
    assert.ok(groups[1]?.includes(model.text.projectionLabel));
    assert.ok(groups[2]?.includes(model.text.renewalHeading));
    assert.ok(groups[2]?.includes(model.updated));
    assert.ok(groups[3]?.includes('command:copilotPace.showDetails'));
    assert.ok(!hover.includes(model.comparison));
    assert.ok(!hover.includes(model.text.projectedLeft));
    assert.ok(hover.includes(`✓ **${model.summary}**</span> · 40% used`));
    assert.ok(!hover.includes('$(pass)'));
    assert.ok(hover.includes('Remaining: **6,000 credits**'));
    assert.ok(!hover.includes('Today:'));
    assert.ok(hover.includes('Daily allowance: **545.5 / day** · Mon–Fr'));
    assert.ok(hover.includes(`Projected at renewal: **${model.projection.replace(/[()]/g, '\\$&')}**`));
    assert.ok(hover.includes(`Updated ${model.updated}`));
    assert.ok(!hover.includes(model.forecastNote));
    for (const detail of ['**This cycle**', '**Progress**', '**Daily pace**', 'Average:', 'Available:', 'Cycle baseline:', 'Renewal:', 'Time left:']) {
      assert.ok(!hover.includes(detail), `Hover repeats detail: ${detail}`);
    }
    const elements = panelElements(model);
    for (const key of ['dailyAverage', 'allowance', 'baseRate', 'cycleProgress', 'daysLeft', 'renewal'] as const) {
      assert.equal(elements.get(key)?.textContent, model[key]);
    }
  });
  it('retains stale-data warnings and retry guidance in the compact hover', () => {
    const retryAt = demoClock.now().getTime() + 120_000;
    const failure = new SafeError('rateLimited', 'GitHub has limited requests.', retryAt);
    const model = createViewModel({ phase: 'error', snapshot, updatedAt: demoClock.now().getTime(), failure }, demoClock, 'all', false, '', retryAt);
    const hover = renderHover(model);
    assert.ok(hover.includes('**Out of date**'));
    assert.equal(hover.split('\n\n---\n\n').length, 3);
    assert.ok(hover.includes(failure.message));
    assert.ok(hover.includes(model.retry));
    assert.ok(!hover.includes(model.delayReason));
    assert.ok(hover.indexOf(model.retry) < hover.indexOf(model.text.remainingHover));
    assert.ok(!hover.includes('command:copilotPace.refresh'));
    assert.ok(hover.includes(`Updated ${model.updated}`));
  });
  it('escapes untrusted Markdown and only inserts fixed action links', () => {
    const model = createViewModel({ phase: 'ready', snapshot }, demoClock, 'all', true, 'Demo', 0);
    model.message = '[run](command:evil) <img> | $(warning)\nextra';
    const hover = renderHover(model);
    assert.ok(hover.includes('Projected at renewal:'));
    assert.ok(hover.includes('6,000 credits'));
    assert.ok(hover.includes('\\[run\\]\\(command:evil\\)'));
    assert.ok(!hover.includes('[run](command:evil)'));
    assert.ok(hover.includes('\\<img\\> \\| \\$\\(warning\\) extra'));
    assert.deepEqual([...hover.matchAll(/\]\(command:([\w.]+)\)/g)].map(match => match[1]), ['copilotPace.showDetails', 'copilotPace.refresh', 'copilotPace.demo']);
    assert.ok(!hoverCommands.includes('evil'));
  });
  it('preserves saved 0.1.0 demo choices without exposing legacy labels', () => {
    assert.equal(resolveScenario('3900-justo'), '3900-on-track');
    assert.equal(resolveScenario('presupuesto-10000'), 'budget-10000');
    assert.equal(resolveScenario('constructor'), '10000-comfortable');
  });
  it('keeps the status text minimal and identifies synthetic data', () => {
    const model = createViewModel({ phase: 'ready', snapshot }, demoClock, 'all', true, 'Demo', 0);
    assert.equal(model.statusText, '40% · Comfortable · Demo');
    assert.equal(model.canConnect, false);
    assert.ok(model.referenceDate.includes('2026'));
  });
  for (const [used, percentage] of [[0, '0%'], [1, '<0.1%'], [2, '<0.1%'], [4, '<0.1%'], [6, '0.1%'], [10, '0.1%'], [40, '0.4%'], [1234, '12.3%'], [1950, '19.5%'], [10000, '100%']] as const) {
    for (const source of ['native percentage', 'remaining credits'] as const) {
      it(`shows ${used}/10000 as ${percentage} from ${source} in the status bar, hover and panel`, () => {
        const body = boundedFixture(10000, used, demoClock.now()) as { quota_snapshots: { premium_interactions: { percent_remaining?: number } } };
        if (source === 'remaining credits') delete body.quota_snapshots.premium_interactions.percent_remaining;
        const snapshot = normalizeQuota(body, demoClock.now());
        const model = createViewModel({ phase: 'ready', snapshot }, demoClock, 'all', false, '', 0);
        assert.equal(model.percentage, percentage);
        if (used > 0) assert.ok(!model.projection.includes('(0%)'));
        assert.ok(model.statusText.startsWith(`${percentage} · `));
        assert.ok(renderHover(model).includes(` · ${percentage.replace('<', '\\<')} used`));
        const elements = panelElements(model);
        assert.equal(elements.get('percentage')?.textContent, percentage);
        assert.equal(elements.get('usageLabel')?.textContent, percentage);
        assert.equal(elements.get('usageBar')?.attributes.get('aria-valuetext'), percentage.replace('%', ' percent').replace('<', 'Less than '));
      });
    }
  }
  it('does not round positive usage below the display precision to zero', () => {
    const snapshot = normalizeQuota(boundedFixture(100000, 1, demoClock.now()), demoClock.now());
    const model = createViewModel({ phase: 'ready', snapshot }, demoClock, 'all', false, '', 0);
    assert.equal(model.percentage, '<0.1%');
    assert.ok(model.projection.includes('(<0.1%)'));
    assert.ok(model.statusText.startsWith('<0.1% · '));
    assert.ok(renderHover(model).includes(' · \\<0.1% used'));
    assert.ok(renderHtml(model, 'safe-nonce').includes('"percentage":"\\u003c0.1%"'));
    const elements = panelElements(model);
    assert.equal(elements.get('percentage')?.textContent, '<0.1%');
    assert.equal(elements.get('usageBar')?.attributes.get('aria-valuetext'), 'Less than 0.1 percent');
  });
  it('explains the GitHub connection without inventing usage', () => {
    const model = createViewModel({ phase: 'disconnected' }, demoClock, 'all', false, '', 0);
    assert.equal(model.message, 'Connect GitHub to view your Copilot usage.');
    assert.equal(model.percentage, '—');
    assert.ok(!renderHover(model).includes('Today:'));
    assert.ok(!renderHover(model).includes('Daily allowance'));
  });
  it('uses the same account action in the hover and panel for each connection state', () => {
    const account = { id: 'account', label: 'Test' };
    for (const [state, label, displayedAccount] of [
      [{ phase: 'disconnected' }, 'Connect GitHub', ''],
      [{ phase: 'loading' }, 'Connect GitHub', ''],
      [{ phase: 'error', failure: new SafeError('auth', 'Cancelled') }, 'Connect GitHub', ''],
      [{ phase: 'ready', snapshot, account }, 'Switch GitHub account…', 'Test'],
      [{ phase: 'loading', snapshot, account }, 'Switch GitHub account…', 'Test'],
      [{ phase: 'error', snapshot, account, failure: new SafeError('timeout', 'Timeout') }, 'Switch GitHub account…', 'Test'],
      [{ phase: 'error', account, failure: new SafeError('forbidden', 'Forbidden') }, 'Switch GitHub account…', 'Test'],
      [{ phase: 'error', account, failure: new SafeError('unauthorized', 'Expired') }, 'Reconnect GitHub', 'Test'],
      [{ phase: 'error', account, failure: new SafeError('auth', 'Cancelled') }, 'Reconnect GitHub', 'Test'],
    ] as const) {
      const model = createViewModel(state, demoClock, 'all', false, '', 0);
      assert.equal(model.connectLabel, label);
      assert.equal(model.accountLabel, displayedAccount);
      assert.ok(!renderHover(model).includes('Today:'));
      assert.ok(renderHover(model).includes(`[${label}](command:copilotPace.connect)`));
      assert.equal(renderHover(model).includes('GitHub account:'), !!displayedAccount);
      const elements = panelElements(model);
      assert.equal(elements.get('connect')?.textContent, label);
      assert.equal(elements.get('connect')?.disabled, state.phase === 'loading');
      assert.equal(elements.get('accountLabel')?.textContent, displayedAccount);
      assert.equal(elements.get('accountLabel')?.hidden, !displayedAccount);
      assert.equal(elements.get('accountHeading')?.hidden, !displayedAccount);
    }
  });
  it('updates account identity and actions in an already open panel', () => {
    const disconnected = createViewModel({ phase: 'disconnected' }, demoClock, 'all', false, '', 0);
    const first = createViewModel({ phase: 'ready', snapshot, account: { id: 'first', label: 'First' } }, demoClock, 'all', false, '', 0);
    const second = createViewModel({ phase: 'ready', snapshot, account: { id: 'second', label: 'Second' } }, demoClock, 'all', false, '', 0);
    let elements = panelElements(disconnected, [first, second]);
    assert.equal(elements.get('accountLabel')?.textContent, 'Second');
    assert.equal(elements.get('accountLabel')?.hidden, false);
    assert.equal(elements.get('connect')?.textContent, 'Switch GitHub account…');
    elements = panelElements(first, [second, disconnected]);
    assert.equal(elements.get('accountLabel')?.textContent, '');
    assert.equal(elements.get('accountLabel')?.hidden, true);
    assert.equal(elements.get('connect')?.textContent, 'Connect GitHub');
  });
  it('omits unsupported model-usage UI for connected accounts and demos in both languages', () => {
    for (const language of ['en', 'es-ES'] as const) {
      for (const demo of [false, true]) {
        const model = createViewModel({ phase: 'ready', snapshot, account: { id: 'account', label: 'Test' } }, demoClock, 'all', demo, '', 0, language);
        const html = renderHtml(model, 'safe-nonce');
        assert.equal(panelElements(model).has('modelUsage'), false);
        assert.ok(!html.includes('Model usage'));
        assert.ok(!html.includes('Consumo por modelo'));
        assert.ok(!html.includes('0 tokens'));
        assert.ok(!html.includes('Top 5'));
      }
    }
  });
  it('escapes account labels in the hover and renders them as text in the panel', () => {
    const label = '[run](command:evil) </script><img src=x onerror=alert(1)> $(warning)\nOther';
    const model = createViewModel({ phase: 'ready', snapshot, account: { id: 'account', label } }, demoClock, 'all', false, '', 0);
    const hover = renderHover(model);
    assert.ok(!hover.includes('[run](command:evil)'));
    assert.ok(!hover.includes('$(warning)'));
    assert.ok(hover.includes('\\[run\\]\\(command:evil\\)'));
    assert.ok(!renderHtml(model, 'safe-nonce').includes('</script><img'));
    assert.equal(panelElements(model).get('accountLabel')?.textContent, label);
  });
  it('hides account identity and connection controls for synthetic demos', () => {
    const model = createViewModel({ phase: 'ready', snapshot, account: { id: 'synthetic', label: 'Demo' } }, demoClock, 'all', true, 'Demo', 0);
    assert.equal(model.accountLabel, '');
    assert.equal(model.canConnect, false);
    assert.ok(!renderHover(model).includes('GitHub account:'));
    assert.ok(renderHover(model).includes('[Change demo](command:copilotPace.demo)'));
    const elements = panelElements(model);
    assert.equal(elements.get('accountLabel')?.hidden, true);
    assert.equal(elements.get('connect')?.hidden, true);
  });
  it('marks the previous snapshot as out of date', () => {
    const model = createViewModel({ phase: 'error', snapshot }, demoClock, 'all', false, '', 0);
    assert.equal(model.statusText, '40% · Out of date');
    assert.equal(model.tone, 'neutral');
  });
  it('shows retry availability using the injected clock', () => {
    const retryAt = Date.parse('2001-01-01T00:01:00Z');
    const model = (time: number) => createViewModel({ phase: 'error' }, { now: () => new Date(time) }, 'all', false, '', retryAt);
    assert.equal(model(retryAt - 1000).retry, 'Next refresh allowed: Jan 1, 2001, 12:01 AM UTC');
    const precise = createViewModel({ phase: 'error' }, { now: () => new Date(retryAt) }, 'all', false, '', retryAt + 30000);
    assert.match(precise.retry, /12:01:30 AM UTC/);
    assert.equal(model(retryAt).retry, '');
    assert.equal(model(retryAt + 1000).retry, '');
  });
  it('assigns status tones from projected usage, including an exhausted budget', () => {
    for (const [used, tone] of [[4000, 'good'], [4500, 'watch'], [6000, 'over'], [10000, 'over']] as const) {
      const snapshot = normalizeQuota(boundedFixture(10000, used, demoClock.now()), demoClock.now());
      assert.equal(createViewModel({ phase: 'ready', snapshot }, demoClock, 'all', true, 'Demo', 0).tone, tone);
    }
  });
  it('updates pace colors in the hover and an open panel, clearing them for stale or missing data', () => {
    for (const language of ['en', 'es-ES'] as const) {
      const neutral = createViewModel({ phase: 'disconnected' }, demoClock, 'all', false, '', 0, language);
      let previous = neutral;
      for (const [used, tone, color] of [[4000, 'good', 'green'], [4500, 'watch', 'yellow'], [6000, 'over', 'red']] as const) {
        const snapshot = normalizeQuota(boundedFixture(10000, used, demoClock.now()), demoClock.now());
        const current = createViewModel({ phase: 'ready', snapshot }, demoClock, 'all', false, '', 0, language);
        const hover = renderHover(current);
        const span = `<span style="color:var(--vscode-charts-${color});">`;
        assert.ok(hover.includes(`**${current.summary}**</span>`));
        assert.ok(hover.includes(`${current.text.usedHover}: ${span}**${current.used}**</span>`));
        const privateView = createViewModel({ phase: 'ready', snapshot }, demoClock, 'all', false, '', 0, language, { privacy: true });
        assert.ok(!renderHover(privateView).includes(current.text.usedHover));
        assert.equal(panelElements(previous, [current]).get('content')?.attributes.get('data-tone'), tone);
        const stale = createViewModel({ phase: 'error', snapshot, failure: new SafeError('network', 'Network unavailable') }, demoClock, 'all', false, '', 0, language);
        assert.ok(!renderHover(stale).includes('<span'));
        assert.equal(panelElements(current, [stale]).get('content')?.attributes.get('data-tone'), 'neutral');
        previous = current;
      }
      assert.ok(!renderHover(neutral).includes('<span'));
      assert.equal(panelElements(previous, [neutral]).get('content')?.attributes.get('data-tone'), 'neutral');
    }
  });
  it('keeps HTML and command payloads escaped in the colored status and credit amount', () => {
    const model = createViewModel({ phase: 'ready', snapshot }, demoClock, 'all', false, '', 0);
    model.summary = '</span><img src=x onerror=alert(1)> [run](command:evil) $(warning)';
    model.used = '</span>[run](command:evil)';
    const hover = renderHover(model);
    assert.equal(hover.match(/<span /g)?.length, 2);
    assert.equal(hover.match(/<\/span>/g)?.length, 2);
    assert.ok(!/(?<!\\)<img/.test(hover));
    assert.ok(!hover.includes('[run](command:evil)'));
    assert.ok(hover.includes('\\<img'));
    assert.ok(hover.includes('\\$\\(warning\\)'));
  });
  it('does not show zero usage while disconnected or loading', () => {
    for (const phase of ['disconnected', 'loading', 'error'] as const) {
      assert.ok(!createViewModel({ phase }, demoClock, 'all', false, '', 0).statusText.includes('0%'));
    }
  });
  it('uses CSP and text content without exposing credentials', () => {
    const model = createViewModel({ phase: 'ready' }, demoClock, 'all', true, '</script><img src=x onerror=alert(1)>', 0);
    const html = renderHtml(model, 'safe-nonce');
    assert.ok(html.includes("default-src 'none'"));
    assert.ok(!html.includes('</script><img'));
    assert.ok(html.includes('textContent'));
    assert.ok(!html.includes('accessToken'));
  });
  it('localizes Spanish figures, dates, states and hover without a language action in the hover', () => {
    const spanish = createViewModel({ phase: 'ready', snapshot, updatedAt: demoClock.now().getTime(), account: { id: 'test', label: 'Test' } }, demoClock, 'weekdays', false, '', 0, 'es-ES');
    assert.equal(spanish.summary, 'Con margen');
    assert.equal(spanish.used, '4000 créditos');
    assert.equal(spanish.total, '10.000 créditos');
    assert.equal(spanish.allowance, '545,5 / día');
    assert.equal(spanish.period, 'octubre de 2026');
    assert.ok(spanish.updated.endsWith(' UTC'));
    assert.equal(spanish.connectLabel, 'Cambiar cuenta de GitHub…');
    const hover = renderHover(spanish);
    assert.ok(hover.includes('✓ **Con margen**</span>'));
    assert.ok(hover.includes('Disponible por día: **545,5 / día** · De lunes a viernes'));
    const everyDay = createViewModel({ phase: 'ready', snapshot }, demoClock, 'all', false, '', 0, 'es-ES');
    assert.ok(renderHover(everyDay).includes('Disponible por día: **375 / día** · De lunes a domingo'));
    assert.ok(!renderHover(everyDay).includes('Todos los días'));
    assert.ok(hover.includes('Previsión al renovar:'));
    assert.ok(hover.includes('[$(graph) Ver detalles](command:copilotPace.showDetails)'));
    assert.ok(!hover.includes('Daily allowance'));
    assert.ok(!hover.includes('[Inglés]'));
    assert.ok(!hover.includes('[Spanish]'));
    assert.ok(!hover.includes('Today:'));
    assert.deepEqual(snapshot, normalizeQuota(boundedFixture(10000, 4000, demoClock.now()), demoClock.now()));
  });
  it('switches the live panel language and sends the next language from the visible button', () => {
    const english = createViewModel({ phase: 'ready', snapshot }, demoClock, 'all', false, '', 0);
    const spanish = createViewModel({ phase: 'ready', snapshot }, demoClock, 'all', false, '', 0, 'es-ES');
    const messages: unknown[] = [];
    let elements = panelElements(english, [], messages);
    assert.equal(elements.get('language')?.textContent, 'Spanish');
    elements.get('language')?.click();
    elements = panelElements(english, [spanish], messages);
    assert.equal(elements.get('page')?.attributes.get('lang'), 'es-ES');
    assert.equal(elements.get('language')?.textContent, 'Inglés');
    assert.equal(elements.get('language')?.attributes.get('aria-label'), 'Cambiar a inglés');
    assert.equal(elements.get('refresh')?.textContent, 'Actualizar consumo');
    assert.equal(elements.get('paceHeading')?.textContent, 'Ritmo diario');
    assert.equal(elements.get('all')?.textContent, 'Todos los días');
    elements.get('language')?.click();
    assert.deepEqual(messages.filter(message => (message as { action: string }).action === 'language').map(message => ({ ...(message as object) })), [
      { action: 'language', value: 'es-ES' }, { action: 'language', value: 'en' },
    ]);
    elements = panelElements(spanish, [english]);
    assert.equal(elements.get('page')?.attributes.get('lang'), 'en');
    assert.equal(elements.get('language')?.textContent, 'Spanish');
    assert.equal(elements.get('paceHeading')?.textContent, 'Daily pace');
  });
  it('keeps tiny positive percentages and their accessible labels in Spanish', () => {
    const tiny = normalizeQuota(boundedFixture(10000, 1, demoClock.now()), demoClock.now());
    const model = createViewModel({ phase: 'ready', snapshot: tiny }, demoClock, 'all', false, '', 0, 'es-ES');
    assert.equal(model.percentage, '<0,1%');
    assert.ok(renderHover(model).includes('\\<0,1% consumido'));
    const elements = panelElements(model);
    assert.equal(elements.get('usageBar')?.attributes.get('aria-valuetext'), 'Menos de 0,1 por ciento');
    assert.ok(!elements.get('cycleBar')?.attributes.get('aria-valuetext')?.includes('.'));
  });
  it('translates recovery messages, quota reasons and cooldowns in Spanish', () => {
    for (const [code, expected] of [
      ['timeout', 'tiempo de espera'], ['network', 'proxy'], ['invalidResponse', 'no compatible'],
      ['unauthorized', 'Vuelve a conectar'], ['forbidden', 'no permite'], ['rateLimited', 'limitado'],
      ['server', 'HTTP 503'], ['cancelled', 'cancelada'], ['auth', 'autorización'],
    ] as const) {
      const failure = new SafeError(code, 'Usage is currently unavailable (HTTP 503).', undefined, 503);
      const model = createViewModel({ phase: 'error', failure }, demoClock, 'all', false, '', demoClock.now().getTime() + 60_000, 'es-ES');
      assert.ok(model.message.includes(expected), `${code}: ${model.message}`);
      assert.ok(model.retry.startsWith('Próxima actualización permitida:'));
    }
    const unavailable = normalizeQuota({}, demoClock.now());
    const model = createViewModel({ phase: 'ready', snapshot: unavailable }, demoClock, 'all', false, '', 0, 'es-ES');
    assert.equal(model.summary, 'Cuota no disponible');
    assert.ok(model.message.includes('cuota de créditos compatible'));
    const disconnected = createViewModel({ phase: 'disconnected' }, demoClock, 'all', false, '', 0, 'es-ES');
    assert.equal(disconnected.connectLabel, 'Conectar con GitHub');
  });
  it('localizes each quota reason without exposing its code as UI text', () => {
    for (const language of ['en', 'es-ES'] as const) {
      for (const reason of ['unsupportedQuota', 'missingQuota'] as const) {
        const model = createViewModel({ phase: 'ready', snapshot: { kind: 'unavailable', reason, asOf: demoClock.now().getTime() } },
          demoClock, 'all', false, '', 0, language);
        assert.equal(model.message, model.text[reason]);
        assert.equal(panelElements(model).get('message')?.textContent, model.text[reason]);
        assert.ok(renderHover(model).includes(model.text[reason]));
      }
    }
  });
  it('localizes HTTP errors from structured status data independently of the diagnostic message', () => {
    const failure = new SafeError('server', 'Reworded diagnostic mentioning HTTP 599.', undefined, 502);
    const spanish = createViewModel({ phase: 'error', failure }, demoClock, 'all', false, '', 0, 'es-ES');
    assert.equal(spanish.message, 'El consumo no está disponible en este momento (HTTP 502).');
    const english = createViewModel({ phase: 'error', failure }, demoClock, 'all', false, '', 0);
    assert.equal(english.message, failure.message);

    const withoutStatus = new SafeError('server', 'Reworded diagnostic mentioning HTTP 599.');
    const generic = createViewModel({ phase: 'error', failure: withoutStatus }, demoClock, 'all', false, '', 0, 'es-ES');
    assert.equal(generic.message, 'El consumo no está disponible en este momento.');
  });
  for (const scenario of Object.keys(scenarioLabels) as Array<keyof typeof scenarioLabels>) {
    it(`runs ${scenario} through authentication, transport, normalization and presentation`, async () => {
      const service = new QuotaService({ sessions: new MockSessions(scenario), transport: new MockTransport(scenario, demoClock), dataClock: demoClock }, () => { });
      await service.refresh();
      const model = createViewModel(service.current, demoClock, 'all', true, scenarioLabels[scenario], service.nextAllowedAt);
      assert.ok(model.statusText.endsWith('Demo'));
      if (scenario === 'usage-only') assert.equal(model.percentage, '—');
      if (scenario === 'incomplete') assert.equal(service.current.snapshot?.kind, 'unavailable');
      if (scenario === 'disconnected') assert.equal(service.current.phase, 'disconnected');
      service.dispose();
    });
  }
});

describe('Panel guidance and navigation', () => {
  const start = Date.UTC(2026, 9, 1);
  const end = Date.UTC(2026, 10, 1);
  const day = 86400000;
  const at = (time: number) => ({ now: () => new Date(time) });
  const quota = (time: number, used: number, total = 3900) => ({
    asOf: time, used, total, usedPercent: used / total * 100, kind: 'bounded' as const, cycle: { start, end },
  });
  it('changes the relative time and retry state without replacing chart points', () => {
    const now = start + 10 * day;
    const timer = { now, tick: undefined as (() => void) | undefined };
    const history = [{ at: now, used: 100, total: 3900, start, end }];
    const state = { phase: 'ready' as const, snapshot: quota(now, 100), updatedAt: now };
    const model = createViewModel(state, at(now), 'all', false, '', now + 60000, 'en', { history });
    const panel = panelElements(model, [], [], timer);
    const dot = panel.get('historyPoints')!.children[0];
    assert.equal(panel.get('refresh')?.disabled, true);
    assert.ok(panel.get('retry')?.textContent.includes('60 s'));
    assert.ok(!renderHover(model).includes('command:copilotPace.refresh'));
    timer.now += 60000;
    timer.tick!();
    assert.equal(panel.get('refresh')?.disabled, false);
    assert.equal(panel.get('relative')?.textContent, '1 minute ago');
    assert.equal(panel.get('historyPoints')!.children[0], dot);
  });
  it('shows only sign-in guidance and language when disconnected', () => {
    const model = createViewModel({ phase: 'disconnected' }, demoClock, 'all', false, '', 0);
    const panel = panelElements(model);
    for (const id of ['refresh', 'settings', 'preferences', 'overview', 'pace', 'progress', 'historySection']) {
      assert.equal(panel.get(id)?.hidden, true, id);
    }
    assert.equal(panel.get('connect')?.hidden, false);
    assert.equal(panel.get('welcomeLanguage')?.hidden, false);
    assert.match(panel.get('sessionNote')!.textContent, /VS Code/);
    const hover = renderHover(model);
    assert.ok(!hover.includes('—'));
    assert.ok(hover.includes(model.text.connectNote));
    assert.equal(hover.split('\n\n---\n\n').length, 2);
    assert.ok(!hover.includes('**Connect GitHub**'));
    assert.ok(hover.includes('[Connect GitHub](command:copilotPace.connect)'));
  });
  it('clears chart details and routes only explicit metric, copy and privacy controls', () => {
    const snapshot = normalizeQuota(boundedFixture(3900, 45, demoClock.now()), demoClock.now());
    const state = { phase: 'ready' as const, snapshot, account: { id: 'id', label: 'hidden-name' } };
    const model = createViewModel(state, demoClock, 'all', false, '', 0);
    const hidden = createViewModel(state, demoClock, 'all', false, '', 0, 'en', { privacy: true });
    const messages: unknown[] = [];
    const panel = panelElements(model, [elements => {
      elements.get('historyTooltip')!.textContent = '1755 credits';
      elements.get('statusMetric')!.change('remaining');
      elements.get('togglePrivacy')!.click();
    }, hidden], messages);
    assert.equal(panel.get('accountLabel')!.textContent, '');
    assert.equal(panel.get('historyTooltip')!.textContent, '');
    assert.equal(panel.get('historySection')!.hidden, true);
    assert.equal(panel.get('historyFile')!.hidden, true);
    assert.equal(panel.get('amounts')!.hidden, true);
    assert.equal(panel.get('usage')!.hidden, false);
    panel.get('copySummary')!.click();
    assert.deepEqual(JSON.parse(JSON.stringify(messages.slice(-3))), [
      { action: 'statusMetric', value: 'remaining' }, { action: 'togglePrivacy' }, { action: 'copySummary' },
    ]);
  });
  it('previews the selected status format in both languages and marks examples without a budget', () => {
    for (const language of ['en', 'es-ES'] as const) {
      for (const statusStyle of ['text', 'compact', 'bar', 'dots'] as const) {
        const snapshot = quota(demoClock.now().getTime(), 1000);
        const model = createViewModel({ phase: 'ready', snapshot }, demoClock, 'all', false, '', 0, language, { statusStyle });
        assert.equal(model.previews[statusStyle], model.statusText);
        const panel = panelElements(model);
        assert.equal(panel.get('row' + statusStyle)?.attributes.get('data-active'), 'true');
        assert.equal(panel.get('example')?.hidden, true);
      }
      const missing = createViewModel({ phase: 'error' }, demoClock, 'all', false, '', 0, language);
      assert.equal(panelElements(missing).get('example')?.hidden, false);
    }
  });
  it('computes the reference before rounding and suppresses stale guidance', () => {
    const now = start + (end - start) * .505;
    const snapshot = quota(now, 1755);
    const model = createViewModel({ phase: 'ready', snapshot }, at(now), 'all', false, '', 0);
    assert.equal(model.comparison, '214.5 credits below the budget pace');
    assert.equal(model.balance, '424.8 credits');
    const stale = createViewModel({ phase: 'error', snapshot, updatedAt: now }, at(now), 'all', false, '', 0);
    assert.equal(stale.adjustment, '');
    assert.equal(stale.comparison, '');
    assert.equal(stale.projection, '—');
    assert.equal(stale.used, model.used);
    assert.match(stale.updated, /UTC/);
  });
  it('handles extra, reduced, rounded-zero, exhausted and pending daily amounts', () => {
    const now = start + 15 * day;
    const guidance = (used: number, total: number, time = now) =>
      createViewModel({ phase: 'ready', snapshot: quota(time, used, total) }, at(time), 'all', false, '', 0);
    const extra = guidance(1683, 3916.6);
    assert.equal(extra.dailyAverage, '112.2 / day');
    assert.equal(extra.allowance, '139.6 / day');
    assert.equal(extra.adjustment, '27.4 extra credits per eligible day');
    assert.match(guidance(2000, 3100).adjustment, /fewer credits/);
    assert.equal(guidance(1500.01, 3100).adjustment, extra.text.steady);
    assert.equal(guidance(3100, 3100).adjustment, extra.text.budgetExhausted);
    assert.equal(guidance(5, 3100, start + 1).adjustment, '');
  });
  for (const mode of ['weekdays', 'all'] as const) {
    it('separates Friday and Saturday from the Sunday renewal in ' + mode, () => {
      const friday = end - 1.25 * day;
      const snapshot = quota(friday, 3000);
      const model = (time: number) => createViewModel({ phase: 'ready', snapshot }, at(time), mode, false, '', 0);
      assert.equal(panelElements(model(friday)).get('untilRenewal')?.textContent, '1 d 6 h');
      assert.equal(model(friday).daysLeft, mode === 'all' ? '1.3 days left' : '0.3 weekdays left');
      const saturday = model(end - day);
      if (mode === 'weekdays') assert.equal(saturday.adjustment, saturday.text.noDays);
      assert.equal(model(end).renewal, '—');
      assert.equal(model(end).adjustment, '');
    });
  }
  it('keeps one keyboard stop and selects the nearest visible time after a style change', () => {
    const now = start + 5 * day;
    const history = [1, 2, 2.5, 3, 4].map(n => ({ at: start + n * day, used: n * 100, total: 3900, start, end }));
    const model = (chartStyle: 'columns' | 'line') => createViewModel({ phase: 'ready', snapshot: quota(now, 400) },
      at(now), 'all', false, '', 0, 'en', { chartStyle, history });
    const selected = (elements: Map<string, PanelElement>) =>
      elements.get('historyPoints')!.children.filter(point => point.attributes.get('tabindex') === '0');
    const columns = model('columns');
    const updated = panelElements(model('line'), [elements => {
      assert.equal(selected(elements).length, 1);
      selected(elements)[0]!.dispatch('keydown', 'Home');
      selected(elements)[0]!.dispatch('keydown', 'ArrowRight');
      assert.match(selected(elements)[0]!.attributes.get('aria-label')!, /200 credits/);
      elements.get('settings')!.click();
    }, columns]);
    assert.equal(selected(updated).length, 1);
    assert.equal(selected(updated)[0]!.attributes.get('aria-label'), columns.historyColumns[1]!.label);
    assert.equal(updated.get('preferences')?.open, true);
  });
});
