import { equivalentDays, type DayMode, type Pace, type Snapshot } from './domain';
import { chartLayout, chartTone, type ChartMetric, type ChartRange, type ChartTone } from './chart';
import { mergeDailyUsage, observedDailyUsage, UTC_DAY, type DailyUsage } from './daily';
import type { Observation } from './history';
import { formatters } from './formatters';
import { getStrings, type Language } from './i18n';

export interface HistoryPoint {
  at: number; x: number; y: number; connect: boolean; label: string; partial?: boolean; tone: ChartTone;
}
export interface HistoryViewModel {
  today: string;
  todayHover: string;
  chartRange: ChartRange;
  todayX?: number;
  historyForecast: Array<{ x: number; y: number }>;
  weeklyComparison: string;
  history: HistoryPoint[];
  historyMaximum: string; historyStart: string; historyEnd: string;
  historyBudget: Array<{ x: number; y: number }>;
  historyMessage: string; historyLatest: string;
  historyMetricLabel: string; historyLatestDate: string; historyAria: string;
  historyLatestTone: ChartTone; historyColumns: HistoryPoint[];
  historyBudgetTarget: string; historyBudgetTargetY: number; historyBudgetTargetHint: string;
  historyCalendarTicks: Array<{ x: number; label: string; weekend: boolean }>;
}

function signed(value: number, formatter: Intl.NumberFormat) {
  const magnitude = formatter.format(Math.abs(value));
  if (magnitude === '0') return magnitude;
  return (value > 0 ? '+' : '-') + magnitude;
}

function compareWeeks(daily: readonly DailyUsage[], start: number, today: number, mode: DayMode, language: Language) {
  const text = getStrings(language);
  const formatter = formatters[language];
  const first = today - 14 * UTC_DAY;
  if (first < start) return text.weekShort;
  const byDay = new Map(daily.map(item => [item.day, item]));
  const week = (from: number) => {
    let used = 0;
    let missing = 0;
    for (let day = from; day < from + 7 * UTC_DAY; day += UTC_DAY) {
      if (!equivalentDays(day, day + UTC_DAY, mode)) continue;
      const item = byDay.get(day);
      if (!item || item.partial) missing++;
      else used += item.used;
    }
    const dates = formatter.shortDate.format(from) + ' – ' + formatter.shortDate.format(from + 6 * UTC_DAY);
    const value = missing ? text.weekMissing + ': ' + missing : formatter.number.format(used) + ' ' + text.credits;
    return { used, missing, label: dates + ': ' + value };
  };
  const previous = week(first);
  const recent = week(first + 7 * UTC_DAY);
  const lines = [text[mode], recent.label, previous.label];
  if (!previous.missing && !recent.missing) {
    const delta = recent.used - previous.used;
    const percent = previous.used > 0 ? delta / previous.used * 100 : undefined;
    const change = percent !== undefined && Number.isFinite(percent) ? signed(percent, formatter.number) + '%' : text.weekBaseline;
    lines.push(text.difference + ': ' + signed(delta, formatter.number) + ' ' + text.credits + ' · ' + change);
  }
  return lines.join('\n');
}

export function createHistoryViewModel(snapshot: Snapshot | undefined, now: Date, dayMode: DayMode, language: Language,
  options: { chartRange: ChartRange; projection?: Extract<Pace, { kind: 'available' }>;
    demo: boolean; chartMetric: ChartMetric; history: readonly Observation[]; dailyUsage: readonly DailyUsage[]; historyFailed: boolean }): HistoryViewModel {
  const { chartRange, projection, demo, chartMetric, history, dailyUsage, historyFailed } = options;
  const text = getStrings(language);
  const formatter = formatters[language];
  const amount = (value: number) => formatter.number.format(value);
  const date = (value: number) => formatter.date.format(value) + ' UTC';
  const cycle = snapshot?.cycle;
  const validCycle = cycle && now.getTime() >= cycle.start && now.getTime() < cycle.end;
  const totalDays = validCycle ? equivalentDays(cycle.start, cycle.end, dayMode) : 0;
  const day = Math.floor(now.getTime() / UTC_DAY) * UTC_DAY;
  const start = validCycle ? cycle.start : day;
  const end = validCycle ? cycle.end : day + UTC_DAY;
  const from = chartRange === 'cycle' ? start : Math.max(start, day - (Number(chartRange) - 1) * UTC_DAY);
  const until = chartRange === 'cycle' ? end : Math.min(end, day + UTC_DAY);
  const x = (at: number) => chartLayout.left + (at - from) / (until - from) * chartLayout.width;
  const allObservations = validCycle ? history.filter(item => item.start === cycle.start && item.end === cycle.end && item.at <= now.getTime()) : [];
  const allDaily = validCycle && !demo ? mergeDailyUsage(observedDailyUsage(allObservations, cycle),
    dailyUsage.filter(item => item.day >= cycle.start && item.day < cycle.end && item.day <= now.getTime())) : [];
  const observations = allObservations.filter(item => item.at >= from);
  const daily = allDaily.filter(item => item.day >= from);
  const dailyMode = chartMetric === 'daily';
  const baseRate = snapshot?.kind === 'bounded' && totalDays > 0 ? snapshot.total / totalDays : 0;
  const knownBudget = snapshot?.kind === 'bounded' && !!validCycle && totalDays > 0;
  let today = '';
  let todayHover = '';
  if (validCycle && !demo) {
    const item = daily.find(entry => entry.day === day);
    const reported = dailyUsage.some(entry => entry.day === day);
    const parts: string[] = [];
    if (!item) {
      parts.push(text.missingDay);
      if (dailyUsage.some(entry => entry.day >= cycle.start && entry.day < day)) parts.push(text.delayed);
    } else {
      parts.push(amount(item.used) + ' ' + text.credits);
      if (!reported) parts.push(text.historyPartial, text.observed);
      else if (item.partial) parts.push(text.historyPartial, text.delayed);
      else parts.push(text.reported);
    }
    const eligible = equivalentDays(day, day + UTC_DAY, dayMode) > 0;
    if (!eligible) parts.push(text.noAllocation);
    todayHover = [text.todayHoverLabel, ...parts].join(' · ');
    if (eligible && knownBudget) {
      parts.push(text.dailyTarget + ': ' + amount(baseRate) + ' ' + text.credits);
      if (item && !item.partial) parts.push(text.dailyBalance + ': ' + amount(baseRate - item.used) + ' ' + text.credits);
    }
    today = [text.todayLabel, ...parts].join(' · ');
  }
  const pointLabel = (at: number, used: number, pointTone: ChartTone, expected: number | undefined, partial = false) => {
    const status = { good: text.historyWithinLabel, over: text.historyOverLabel, neutral: '' }[pointTone];
    const timestamp = at % 60000 === 0 ? date(at) : formatter.timestamp.format(at) + ' UTC';
    const parts = [dailyMode ? formatter.shortDate.format(at) + ' UTC' : timestamp];
    if (expected !== undefined) {
      parts.push(status, text.expectedUsage + ': ' + amount(expected),
        text.difference + ': ' + signed(used - expected, formatter.number));
    }
    parts.push(text.actualUsage + ': ' + amount(used) + ' ' + text.credits);
    if (partial) parts.push(text.historyPartial);
    return parts.join(' · ');
  };
  let historyMessage = text.historyNote;
  if (dailyMode) historyMessage = daily.length ? text.historyDailyNote : text.historyDailyEmpty;
  if (demo) historyMessage = text.historyDemo;
  else if (historyFailed) historyMessage = text.historyError;
  else if (!dailyMode && observations.length === 0) historyMessage = text.historyEmpty;
  const filteredOut = dailyMode ? daily.length === 0 && allDaily.length > 0
    : observations.length === 0 && allObservations.length > 0;
  if (!demo && !historyFailed && filteredOut) historyMessage = text.rangeEmpty;
  const last = observations.at(-1);
  const matchesReading = knownBudget && last?.at === snapshot.asOf && last.used === snapshot.used && last.total === snapshot.total;
  const estimate = !dailyMode && until === end && matchesReading && Number.isFinite(projection?.projected)
    ? projection : undefined;
  const cycleBudget = snapshot?.kind === 'bounded' ? snapshot.total : 0;
  const maximum = dailyMode ? Math.max(1, baseRate, ...daily.map(item => item.used))
    : Math.max(1, cycleBudget, estimate?.projected ?? 0, ...observations.map(item => item.used));
  const yFor = (used: number) => chartLayout.bottom - used / maximum * chartLayout.height;
  const historyForecast: HistoryViewModel['historyForecast'] = [];
  if (estimate && last) {
    historyForecast.push({ x: x(last.at), y: yFor(last.used) });
    for (let at = (Math.floor(last.at / UTC_DAY) + 1) * UTC_DAY; at < end; at += UTC_DAY) {
      const used = last.used + estimate.dailyAverage * equivalentDays(last.at, at, dayMode);
      historyForecast.push({ x: x(at), y: yFor(used) });
    }
    historyForecast.push({ x: x(end), y: yFor(estimate.projected) });
  }
  let points: HistoryPoint[] = [];
  if (dailyMode && validCycle) {
    points = daily.map((item, index) => {
      const previous = daily[index - 1];
      const allowance = knownBudget ? baseRate * equivalentDays(item.day, item.day + UTC_DAY, dayMode) : undefined;
      const pointTone = chartTone(item.used, allowance);
      return {
        x: x(item.day + UTC_DAY / 2),
        y: yFor(item.used),
        connect: !!previous && item.day - previous.day === UTC_DAY,
        at: item.day, label: pointLabel(item.day, item.used, pointTone, allowance, item.partial),
        partial: item.partial, tone: pointTone,
      };
    });
  } else if (!dailyMode) {
    points = observations.map((item, index) => {
      const previous = observations[index - 1];
      const allowance = knownBudget ? baseRate * equivalentDays(item.start, item.at, dayMode) : undefined;
      const pointTone = chartTone(item.used, allowance);
      return {
        x: x(item.at),
        y: yFor(item.used),
        connect: !!previous && item.at - previous.at <= 2 * 60 * 60_000 && item.used >= previous.used && item.total === previous.total,
        at: item.at, label: pointLabel(item.at, item.used, pointTone, allowance), tone: pointTone,
      };
    });
  }
  // Cumulative columns use the last snapshot per UTC day; daily columns keep each known total.
  let columns = points;
  if (!dailyMode) {
    // Readings on opposite sides of midnight can be seconds apart. Center each
    // column in its UTC day, keeping the actual timestamp for inspection.
    const lastByDay = new Map<number, HistoryPoint>();
    for (const point of points) lastByDay.set(Math.floor(point.at / UTC_DAY) * UTC_DAY, point);
    columns = Array.from(lastByDay, ([day, point]) => ({ ...point, x: x(day + UTC_DAY / 2) }));
  }
  const budget: Array<{ x: number; y: number }> = [];
  const historyCalendarTicks: HistoryViewModel['historyCalendarTicks'] = [];
  if (snapshot?.kind === 'bounded' && validCycle && totalDays > 0) {
    for (let cursor = from; cursor <= until; cursor += UTC_DAY) {
      if (dailyMode && cursor < until) {
        const allowance = baseRate * equivalentDays(cursor, cursor + UTC_DAY, dayMode);
        const y = yFor(allowance);
        budget.push({ x: x(cursor), y },
          { x: x(cursor + UTC_DAY), y });
        // Mark the two daily-budget transitions without crowding every day on the axis.
        const weekday = new Date(cursor).getUTCDay();
        if (dayMode === 'weekdays' && cursor > from && (weekday === 1 || weekday === 6)) {
          historyCalendarTicks.push({
            x: x(cursor),
            label: formatter.shortDate.format(cursor),
            weekend: weekday === 6,
          });
        }
      } else if (!dailyMode) {
        budget.push({
          x: x(cursor),
          y: chartLayout.bottom - snapshot.total / maximum * equivalentDays(cycle.start, cursor, dayMode) / totalDays * chartLayout.height,
        });
      }
    }
  }
  let historyLatest = '—';
  let historyLatestDate = '';
  if (dailyMode && daily.length) {
    const latest = daily[daily.length - 1]!;
    historyLatest = `${amount(latest.used)} ${text.credits}`;
    historyLatestDate = `${date(latest.day)}${latest.partial ? ` · ${text.historyPartial}` : ''}`;
  } else if (!dailyMode && observations.length) {
    historyLatest = `${amount(observations[observations.length - 1]!.used)} ${text.credits}`;
  }
  let historyBudgetTarget = '';
  let historyBudgetTargetY = chartLayout.top;
  let historyBudgetTargetHint = text.historyCycleTarget;
  if (knownBudget) {
    const target = dailyMode ? baseRate : snapshot.total;
    historyBudgetTarget = `${amount(target)} ${text.credits}`;
    historyBudgetTargetY = yFor(target);
  }
  if (dailyMode) historyBudgetTargetHint = dayMode === 'weekdays' ? text.historyWeekdayTarget : text.historyDailyTarget;
  return {
    chartRange, historyForecast,
    todayX: validCycle ? x(day + UTC_DAY / 2) : undefined,
    weeklyComparison: validCycle && !demo ? compareWeeks(allDaily, start, day, dayMode, language) : '',
    today, todayHover, history: points, historyMaximum: `${amount(maximum)} ${text.credits}`,
    historyStart: validCycle ? formatter.shortDate.format(from) : '',
    historyEnd: validCycle ? formatter.shortDate.format(chartRange === 'cycle' ? until : day) : '',
    historyBudget: budget, historyBudgetTarget, historyBudgetTargetY, historyBudgetTargetHint,
    historyCalendarTicks, historyMessage,
    historyMetricLabel: dailyMode ? text.historyDailyLabel : text.historyMetricLabel,
    historyAria: dailyMode ? text.historyDailyAria : text.historyAria,
    historyLatestDate, historyLatest,
    historyLatestTone: points[points.length - 1]?.tone ?? 'neutral',
    historyColumns: columns,
  };
}
