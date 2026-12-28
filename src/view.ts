import { Buffer } from 'node:buffer';
import { calculateForecast, calculatePace, equivalentDays, type Clock, type DayMode } from './domain';
import { statusText, type StatusMetric, type StatusStyle } from './status';
import type { Observation } from './history';
import type { ChartMetric, ChartRange, ChartStyle } from './chart';
import { createHistoryViewModel, type HistoryViewModel } from './history-view';
import { formatters } from './formatters';
import { getStrings, type Language, type Strings } from './i18n';
import { localizeDemoScenario } from './development';
import type { AuthProvider } from './connection';
import type { ServiceState } from './service';
import type { SafeError } from './transport';

function failureMessage(failure: SafeError, text: Strings): string {
  if (failure.code === 'server') {
    const status = failure.httpStatus;
    return `${text.errorServer}${status !== undefined ? ` (HTTP ${status})` : ''}.`;
  }
  return {
    timeout: text.errorTimeout, network: text.errorNetwork, invalidResponse: text.errorInvalidResponse,
    unauthorized: text.errorUnauthorized, forbidden: text.errorForbidden, rateLimited: text.errorRateLimited,
    cancelled: text.errorCancelled, auth: text.errorAuth, configuration: text.errorConfiguration, configurationChanged: text.errorConfigurationChanged,
  }[failure.code];
}
export interface ViewModel extends HistoryViewModel {
  language: Language; text: Strings;
  phase: ServiceState['phase']; stale: boolean; provider: string; icon: string;
  delayReason: string; countdown: string; retryAt: number; now: number; updatedAt?: number;
  renewalAt?: number; comparison: string; adjustment: string; balance: string;
  privacy: boolean; statusMetric: StatusMetric;
  previews: Record<StatusStyle, string>;
  statusText: string; summary: string; message: string; demo: boolean; scenario: string;
  used: string; total: string; percentage: string; renewal: string; dailyAverage: string; projection: string;
  updated: string; referenceDate: string; dayMode: DayMode; busy: boolean; canConnect: boolean; retry: string;
  tone: 'good' | 'watch' | 'over' | 'neutral'; remaining: string; allowance: string; baseRate: string;
  cycleProgress: string; daysLeft: string; period: string; forecastNote: string;
  usageValue: number | null; cycleValue: number | null;
  accountLabel: string; connectLabel: string;
  statusStyle: StatusStyle; statusDescription: string;
  depletion: string; excess: string;
  chartStyle: ChartStyle; chartStyleName: string; chartMetric: ChartMetric;
  showHistoryFile: boolean; canOpenHistory: boolean;
}
export function createViewModel(state: ServiceState, clock: Clock, dayMode: DayMode, demo: boolean, scenario: string, retryAt: number, language: Language = 'en',
  options: { privacy?: boolean; statusMetric?: StatusMetric; provider?: AuthProvider; connecting?: boolean; statusStyle?: StatusStyle; chartStyle?: ChartStyle; chartMetric?: ChartMetric; chartRange?: ChartRange; history?: readonly Observation[]; historyFailed?: boolean; historyFileAvailable?: boolean } = {}): ViewModel {
  const { privacy = false, statusMetric = 'used', statusStyle: style = 'text', chartStyle = 'line', chartMetric = 'cumulative', history = [], historyFailed = false } = options;
  const text = getStrings(language);
  const formatter = formatters[language];
  const amount = (value: number) => formatter.number.format(value);
  const percent = (value: number) => `${value > 0 && amount(value) === '0' ? `<${amount(0.1)}` : amount(value)}%`;
  const date = (value: number) => formatter.date.format(value) + ' UTC';
  const timestamp = (value: number) => value % 60000 === 0 ? date(value) : formatter.timestamp.format(value) + ' UTC';
  const snapshot = state.snapshot;
  const now = clock.now();
  const cycle = snapshot?.cycle;
  const expiredCycle = !!cycle && now.getTime() >= cycle.end;
  const observedAt = snapshot?.cycle && now.getTime() < snapshot.cycle.end ? new Date(Math.min(now.getTime(), snapshot.asOf)) : now;
  const pace = snapshot ? calculatePace(snapshot, observedAt, dayMode) : undefined;
  const pacePresentation = pace?.kind === 'available' ? {
    Comfortable: { summary: text.comfortable, tone: 'good' as const, note: text.comfortableNote },
    'On track': { summary: text.onTrack, tone: 'watch' as const, note: text.onTrackNote },
    'Over pace': { summary: text.overPace, tone: 'over' as const, note: text.overPaceNote },
  }[pace.label] : undefined;
  let summary = text.readingUsage;
  let tone: ViewModel['tone'] = 'neutral';
  if (state.phase === 'disconnected') {
    summary = text.connect;
  } else if (state.phase === 'error') {
    if (snapshot) summary = text.outOfDate;
    else if (state.failure?.code === 'unauthorized') summary = text.expired;
    else summary = state.failure?.code === 'rateLimited' ? text.waiting : text.unavailable;
  } else if (state.phase === 'loading') {
    summary = text.readingUsage;
  } else if (expiredCycle) {
    summary = text.outOfDate;
  } else if (snapshot?.kind === 'unavailable') {
    summary = text.quotaUnavailable;
  } else if (snapshot?.kind === 'usageOnly') {
    summary = text.noKnownLimit;
  } else if (snapshot?.kind === 'bounded') {
    summary = pacePresentation?.summary ?? (pace?.kind === 'pending' ? text.calculatingPace : text.paceUnavailable);
    tone = pacePresentation?.tone ?? 'neutral';
  }
  const validCycle = cycle && now.getTime() >= cycle.start && now.getTime() < cycle.end;
  const totalDays = validCycle ? equivalentDays(cycle.start, cycle.end, dayMode) : 0;
  const daysLeft = validCycle ? equivalentDays(now.getTime(), cycle.end, dayMode) : 0;
  const cycleValue = totalDays > 0 ? (totalDays - daysLeft) / totalDays * 100 : null;
  const remaining = snapshot?.kind === 'bounded' ? Math.max(0, snapshot.total - snapshot.used) : undefined;
  const allowance = remaining !== undefined && daysLeft > 0 ? remaining / daysLeft : undefined;
  const percentage = snapshot?.kind === 'bounded' ? percent(snapshot.usedPercent) : '—';
  let forecastNote = pacePresentation?.note ?? text.unavailableNote;
  if (pace?.kind === 'pending') forecastNote = text.pendingNote;
  if (validCycle && snapshot?.kind === 'bounded' && snapshot.used >= snapshot.total) forecastNote = text.budgetExhausted;
  let quotaReason: string | undefined;
  if (snapshot?.kind === 'unavailable') {
    quotaReason = text[snapshot.reason];
  }
  let message = expiredCycle ? text.cycleEnded : quotaReason ?? forecastNote;
  if (state.failure) {
    message = language === 'en' && !privacy ? state.failure.message : failureMessage(state.failure, text);
  } else if (state.phase === 'loading') message = '';
  else if (state.phase === 'disconnected' && quotaReason === undefined) message = text.connectNote;
  const reconnect = state.failure?.code === 'unauthorized' || (state.failure?.code === 'auth' && state.account !== undefined);
  let connectLabel = text.connect;
  if (reconnect) connectLabel = text.reconnect;
  else if (state.account) connectLabel = text.switchAccount;
  const fresh = state.phase === 'ready' && !!validCycle && !state.failure;
  const forecast = snapshot && fresh ? calculateForecast(snapshot, now, dayMode) : undefined;
  let depletion = '—';
  let excess = '—';
  if (forecast?.kind === 'available') {
    if (forecast.exhaustionAt !== undefined) depletion = date(forecast.exhaustionAt);
    else depletion = text.notBeforeRenewal;
    excess = `${amount(forecast.excess)} ${text.credits}`;
  }
  let comparison = '';
  let adjustment = '';
  let balance = '';
  if (fresh && snapshot?.kind === 'bounded' && totalDays > 0) {
    const expected = snapshot.total * ((totalDays - daysLeft) / totalDays);
    const difference = snapshot.used - expected;
    comparison = amount(Math.abs(difference)) === '0' ? text.even
      : `${amount(Math.abs(difference))} ${text.credits} ${difference < 0 ? text.below : text.above}`;
    if (forecast?.kind === 'available' && pace?.kind === 'available' && pace.projected < snapshot.total) {
      balance = `${amount(snapshot.total - pace.projected)} ${text.credits}`;
    }
    if (snapshot.used >= snapshot.total) {
      depletion = text.budgetExhausted;
      adjustment = text.budgetExhausted;
    } else if (allowance === undefined) adjustment = text.noDays;
    else if (forecast?.kind === 'available' && pace?.kind === 'available') {
      const delta = allowance - pace.dailyAverage;
      adjustment = amount(Math.abs(delta)) === '0' ? text.steady
        : `${amount(Math.abs(delta))} ${delta > 0 ? text.extra : text.reduce}`;
    }
  }
  const busy = state.phase === 'loading' || !!options.connecting;
  const seconds = Math.max(0, Math.ceil((retryAt - now.getTime()) / 1000));
  const delayReason = state.failure && state.failure.code !== 'rateLimited' ? text.backoff : text.limited;
  let icon = { good: '✓', watch: '◷', over: '⚠', neutral: 'ⓘ' }[tone];
  if (state.failure) {
    icon = {
      unauthorized: '⚿', forbidden: '⊘', rateLimited: '⏳', network: '⇹', timeout: '⏱',
      configuration: '⚙', configurationChanged: '↻', invalidResponse: '?', server: '✕', auth: '🔒', cancelled: '⊗',
    }[state.failure.code];
  } else if (busy) icon = '↻';
  else if (state.phase === 'disconnected') icon = '⇥';
  else if (pace?.kind === 'pending') icon = '◴';
  else if (expiredCycle) icon = '◷';
  else if (snapshot?.kind === 'usageOnly') icon = '∞';
  else if (snapshot?.kind === 'unavailable') icon = '∅';
  const usedPercent = snapshot?.kind === 'bounded' ? snapshot.usedPercent : null;
  const leftPercent = usedPercent === null ? null : Math.max(0, 100 - usedPercent);
  const projected = forecast?.kind === 'available' && pace?.kind === 'available' ? percent(pace.projectedPercent) : undefined;
  const metric = privacy && statusMetric === 'remainingCredits' ? 'remaining' : statusMetric;
  const warning = tone === 'neutral' || (metric !== 'used' && usedPercent !== null && usedPercent >= 100);
  function indicator(variant: StatusStyle, example = false) {
    const label = example ? text.comfortable : summary;
    const simulated = !example && demo;
    if (metric === 'used' || metric === 'remaining') {
      const used = metric === 'used';
      const value = used ? usedPercent : leftPercent;
      const examplePercent = used ? 45 : 55;
      const fraction = example ? examplePercent : value;
      const display = fraction === null ? '' : percent(fraction) + (used ? '' : ' ' + text.left);
      return statusText(variant, display, fraction, label, !example && warning, simulated);
    }
    let display = '';
    if (metric === 'remainingCredits' && (example || remaining !== undefined)) {
      display = amount(remaining ?? 550) + ' ' + text.creditsLeft;
    } else if (metric === 'dailyAllowance' && !privacy && (example || (fresh && allowance !== undefined))) {
      display = amount(allowance ?? 35) + ' ' + text.credits + ' ' + text.perDay;
    } else if (metric === 'projection' && (example || projected)) {
      display = text.projected + ' ' + (projected ?? '85%');
    }
    if (!display) {
      let reason = label;
      if (metric === 'dailyAllowance' && privacy) {
        reason = variant === 'text' || warning ? text.privacy + ' · ' + label : text.privacy;
      } else if (metric === 'dailyAllowance' && fresh && remaining !== undefined) {
        reason = text.noDays + ' · ' + label;
      }
      return reason + (simulated ? ' · Demo' : '');
    }
    return display + (variant === 'text' || (!example && warning) ? ' · ' + label : '') + (simulated ? ' · Demo' : '');
  }
  const preview = (variant: StatusStyle) => indicator(variant, usedPercent === null);
  const historyView = createHistoryViewModel(privacy ? undefined : snapshot, now, dayMode, language, {
    chartRange: options.chartRange ?? 'cycle',
    projection: chartStyle === 'line' && forecast?.kind === 'available' && pace?.kind === 'available' ? pace : undefined,
    demo, chartMetric, history, dailyUsage: state.dailyUsage ?? [], historyFailed,
  });
  if (!fresh) historyView.today = '';
  if (privacy) {
    historyView.historyMaximum = '';
    comparison = '';
    adjustment = '';
    balance = '';
    excess = '—';
  }
  let remainingLabel = '—';
  let projection = '—';
  if (privacy) {
    if (leftPercent !== null) remainingLabel = percent(leftPercent);
    projection = projected ?? '—';
  } else {
    if (remaining !== undefined) remainingLabel = amount(remaining) + ' ' + text.credits;
    if (projected && pace?.kind === 'available') projection = `${amount(pace.projected)} ${text.credits} (${projected})`;
  }
  const provider = options.provider === 'github-enterprise' ? 'GitHub Enterprise' : 'GitHub.com';
  const scenarioLabel = __DEV__ ? localizeDemoScenario(scenario, language) : scenario;
  return {
    language, text, icon, phase: state.phase, stale: expiredCycle || state.phase === 'error', busy, comparison, adjustment, balance,
    privacy, statusMetric,
    provider: privacy ? '' : provider,
    now: now.getTime(), updatedAt: state.updatedAt, retryAt, delayReason, countdown: seconds + ' s',
    renewalAt: validCycle ? cycle.end : undefined,
    previews: { text: preview('text'), compact: preview('compact'), bar: preview('bar'), dots: preview('dots') },
    statusText: indicator(style),
    statusDescription: metric === 'used' && usedPercent !== null
      ? `${percentage} ${text.usedSuffix} · ${summary}` : indicator('text'),
    statusStyle: style, depletion, excess,
    ...historyView,
    showHistoryFile: !privacy && !demo && state.account !== undefined,
    canOpenHistory: !privacy && !demo && state.account !== undefined && !!options.historyFileAvailable,
    chartStyle, chartMetric, chartStyleName: { line: text.chartLine, columns: text.chartColumns }[chartStyle],
    summary, tone, message, demo, scenario: privacy ? '' : scenarioLabel, forecastNote,
    used: !privacy && snapshot && snapshot.kind !== 'unavailable' ? `${amount(snapshot.used)} ${text.credits}` : '—',
    total: !privacy && snapshot?.kind === 'bounded' ? `${amount(snapshot.total)} ${text.credits}` : '—',
    remaining: remainingLabel,
    percentage, renewal: validCycle ? date(cycle.end) : '—',
    dailyAverage: !privacy && fresh && pace?.kind === 'available' ? `${amount(pace.dailyAverage)} ${text.perDay}` : '—',
    allowance: !privacy && fresh && allowance !== undefined ? `${amount(allowance)} ${text.perDay}` : '—',
    baseRate: !privacy && snapshot?.kind === 'bounded' && totalDays > 0 ? `${amount(snapshot.total / totalDays)} ${text.perDay}` : '—',
    projection,
    cycleProgress: cycleValue !== null ? `${amount(cycleValue)}%` : '—',
    daysLeft: validCycle ? `${amount(daysLeft)} ${dayMode === 'weekdays' ? text.weekdaysLeft : text.daysLeft}` : text.cycleUnavailable,
    period: cycle ? formatter.period.format(cycle.start) : text.currentCycle,
    usageValue: usedPercent, cycleValue,
    updated: state.updatedAt !== undefined ? timestamp(state.updatedAt) : '—',
    referenceDate: demo ? date(now.getTime()) : '', dayMode, canConnect: !demo,
    accountLabel: privacy || demo ? '' : state.account?.label ?? '',
    connectLabel,
    retry: retryAt > now.getTime() ? `${text.nextRefresh} ${timestamp(retryAt)}` : '',
  };
}
function markdownText(value: string): string {
  return value.replace(/[\\`*_{}[\]()<>#+!|$]/g, '\\$&').replace(/[\r\n]+/g, ' ');
}
export const hoverCommands = ['copilotPace.showDetails', 'copilotPace.refresh', 'copilotPace.connect'];
// The native horizontal rule bleeds to the edges; an image keeps a thin line and an 8px inner gutter.
const dividerSvg = '<svg xmlns="http://www.w3.org/2000/svg" width="500" height="2" viewBox="0 0 500 2"><path d="M8 1H492" stroke="#808080" stroke-opacity=".5"/></svg>';
const divider = `![](data:image/svg+xml;base64,${Buffer.from(dividerSvg).toString('base64')}|width=500,height=2)`;
export function renderHover(model: ViewModel): string {
  const text = markdownText;
  const label = model.text;
  const inset = (value: string) => `\u2002${value}\u2002`;
  const row = (value: string) => `${inset(value)}  `;
  // An invisible character keeps the first and last spacer lines when Markdown trims whitespace.
  const verticalSpace = '\u200b  ';
  // A text check shares the label's baseline; hover codicons use vertical-align: middle.
  const icon = { good: '✓', watch: '$(clock)', over: '$(warning)', neutral: text(model.icon) }[model.tone];
  const color = { good: 'green', watch: 'yellow', over: 'red', neutral: undefined }[model.tone];
  const summary = `${icon} **${text(model.summary)}**`;
  // Only this fixed span uses HTML; every dynamic label still passes through Markdown escaping.
  const status = color ? `<span style="color:var(--vscode-charts-${color});">${summary}</span>` : summary;
  const lines = [
    verticalSpace,
    row(`**Copilot Pace**${__DEV__ && model.demo ? '　·　**DEMO**' : ''}`),
    '', divider, '',
    row(`${status}${model.usageValue !== null ? ` · ${text(model.percentage)} ${label.usedSuffix}` : ''}`),
    ...(model.message && (model.message !== model.forecastNote || model.projection === '—') ? ['', row(text(model.message))] : []),
  ];
  const metric = (name: string, value: string) => {
    if (value && value !== '—') lines.push(row(`${name}: **${text(value)}**`));
  };
  if (model.privacy) lines.push(row(text(label.privacy)));
  metric(label.usedHover, model.used);
  metric(label.remainingHover, model.remaining);
  if (model.today) lines.push(row(text(model.today)));
  if (model.comparison) lines.push(row(text(model.comparison)));
  if (model.allowance !== '—') {
    const calendar = model.dayMode === 'weekdays' ? label.allowanceCalendarWeekdays : label.allowanceCalendarAll;
    lines.push(row(`${label.allowanceHover}: **${text(model.allowance)}** · ${calendar}`));
  }
  if (model.adjustment && model.adjustment !== model.depletion) lines.push(row(text(model.adjustment)));
  metric(label.projectionLabel, model.projection);
  if (model.balance) metric(label.projectedLeft, model.balance);
  else if (model.depletion !== '—') {
    metric(label.depletionHeading, model.depletion);
    metric(label.excessHeading, model.excess);
  }
  metric(label.renewalHeading, model.renewal);
  if (model.updated !== '—') lines.push(row(`${label.updatedHover} ${text(model.updated)}`));
  metric(label.accountHeading, model.accountLabel);
  if (__DEV__ && model.demo) lines.push('', row(`$(beaker) ${label.simulatedData} · ${text(model.referenceDate)}`));
  if (model.retry) lines.push('', row(text(model.delayReason + ' ' + model.retry)));
  let accountAction = '';
  if (__DEV__ && model.demo) accountAction = `　[${label.changeDemo}](command:copilotPace.demo)`;
  else if (!model.retry) accountAction = `　[${text(model.connectLabel)}](command:copilotPace.connect)`;
  const refresh = model.busy || model.retry || model.phase === 'disconnected'
    ? '' : `　[$(refresh) ${label.refreshHover}](command:copilotPace.refresh)`;
  lines.push('', divider, '',
    row(`[$(graph) ${label.openDetails}](command:copilotPace.showDetails)${refresh}${accountAction}`),
    verticalSpace);
  return lines.join('\n');
}

export function usageSummary(model: ViewModel): string {
  const t = model.text;
  const lines = ['Copilot Pace · ' + model.period, model.summary];
  if (model.busy && model.updatedAt !== undefined) lines.push(t.lastReading);
  if (__DEV__ && model.demo) lines.push(t.simulatedData);
  if (model.privacy) lines.push(t.privacy);
  const usage = [model.percentage, model.used].filter(value => value !== '—');
  if (model.total !== '—') usage.push('/ ' + model.total);
  if (usage.length) lines.push(t.usedHover + ': ' + usage.join(' '));
  for (const [label, value] of [
    [t.remainingHover, model.remaining], [t.averageHeading, model.dailyAverage],
    [t.allowanceHeading, model.allowance], [t.projectionLabel, model.projection],
    [t.renewalHeading, model.renewal], [t.updatedHeading, model.updated],
  ] as const) {
    if (value !== '—') lines.push(label + ': ' + value);
  }
  return lines.join('\n');
}
