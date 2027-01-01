import type { ViewModel } from './view';
import { chartLayout } from './chart';

declare function acquireVsCodeApi(): { postMessage(message: { action: string; value?: string }): void };
declare const initialModel: ViewModel;

function element<T extends HTMLElement = HTMLElement>(id: string): T {
  const found = document.getElementById(id);
  if (!found) throw new Error(`Missing panel element: ${id}`);
  // The caller selects a native control type for IDs fixed by the panel template.
  return found as T;
}

const vscode = acquireVsCodeApi();
let currentLanguage: ViewModel['language'];
let selectedAt: number | undefined;
function drawHistory(model: ViewModel) {
  const layer = element('historyPoints');
  const tooltip = element('historyTooltip');
  const restoreFocus = layer.contains(document.activeElement);
  const dismissed = tooltip.hidden;
  tooltip.hidden = true;
  tooltip.textContent = '';
  layer.replaceChildren();
  const points = model.chartStyle === 'columns' ? model.historyColumns : model.history;
  layer.setAttribute('data-dense', String(points.length > 60));
  const shapes: SVGElement[] = [];
  let selected = points.length - 1;
  if (selectedAt !== undefined) {
    for (const [index, point] of points.entries()) {
      if (Math.abs(point.at - selectedAt) < Math.abs(points[selected]!.at - selectedAt)) selected = index;
    }
  }
  if (!points.length) selectedAt = undefined;
  const create = (tag: string, attributes: Record<string, string | number>, parent: Element = layer) => {
    const element = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, String(value));
    parent.appendChild(element);
    return element;
  };
  let highlighted: SVGElement | undefined;
  let keyboardPoint: number | undefined;
  const hideTooltip = () => {
    tooltip.hidden = true;
    highlighted?.setAttribute('data-inspected', 'false');
    highlighted = undefined;
  };
  const showTooltip = (index: number) => {
    if (highlighted === shapes[index]) return;
    hideTooltip();
    const point = points[index]!;
    highlighted = shapes[index]!;
    highlighted.setAttribute('data-inspected', 'true');
    tooltip.textContent = point.label;
    tooltip.hidden = false;
    // The same fraction of the card and the readout keeps both edges inside on resize.
    const percent = point.x / chartLayout.svgWidth * 100;
    tooltip.style.left = percent + '%';
    tooltip.style.transform = 'translateX(-' + percent + '%)';
  };
  const inspectLine = (event: PointerEvent, index: number) => {
    const rect = element('historyChart').getBoundingClientRect();
    const scaleX = rect.width / chartLayout.svgWidth;
    const scaleY = rect.height / chartLayout.svgHeight;
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    // Adjacent hit areas overlap. Search outwards in time until neither side can be closer.
    let nearest = index;
    let distance = Infinity;
    for (const step of [1, -1]) {
      for (let i = index; i >= 0 && i < points.length; i += step) {
        const point = points[i]!;
        const dx = point.x * scaleX - x;
        if (dx * dx > distance) break;
        const dy = point.y * scaleY - y;
        const squared = dx * dx + dy * dy;
        if (squared < distance) {
          nearest = i;
          distance = squared;
        }
      }
    }
    showTooltip(nearest);
  };
  const describe = (shape: SVGElement, point: ViewModel['history'][number]) => {
    const index = shapes.length;
    shapes.push(shape);
    shape.setAttribute('role', 'img');
    shape.setAttribute('tabindex', index === selected ? '0' : '-1');
    shape.setAttribute('aria-label', point.label);
    shape.addEventListener('pointerenter', () => showTooltip(index));
    if (model.chartStyle === 'line') shape.addEventListener('pointermove', event => inspectLine(event, index));
    shape.addEventListener('pointerleave', () => {
      if (keyboardPoint === undefined) hideTooltip();
      else showTooltip(keyboardPoint);
    });
    shape.addEventListener('focus', () => {
      shapes[selected]?.setAttribute('tabindex', '-1');
      selected = index;
      selectedAt = point.at;
      keyboardPoint = index;
      shape.setAttribute('tabindex', '0');
      showTooltip(index);
    });
    shape.addEventListener('blur', () => {
      keyboardPoint = undefined;
      hideTooltip();
    });
    shape.addEventListener('keydown', event => {
      if (event.key === 'Escape') {
        keyboardPoint = undefined;
        hideTooltip();
        return;
      }
      let next = index;
      switch (event.key) {
        case 'Home': next = 0; break;
        case 'End': next = points.length - 1; break;
        case 'ArrowUp':
        case 'ArrowRight': next = Math.min(points.length - 1, index + 1); break;
        case 'ArrowDown':
        case 'ArrowLeft': next = Math.max(0, index - 1); break;
        default: return;
      }
      event.preventDefault();
      shapes[next]?.focus();
    });
    if (restoreFocus && index === selected) {
      shape.focus({ preventScroll: true });
      if (dismissed) {
        keyboardPoint = undefined;
        hideTooltip();
      }
    }
  };
  const drawPath = (path: string, className: string) => {
    if (model.historyBudget.length === 0) {
      create('path', { d: path, class: className });
      return;
    }
    create('path', { d: path, class: className + ' good', 'clip-path': 'url(#historyWithinClip)' });
    create('path', { d: path, class: className + ' over', 'clip-path': 'url(#historyOverClip)' });
  };
  if (model.chartStyle === 'columns') {
    for (const point of model.historyColumns) {
      const column = create('g', {
        class: 'chart-column ' + point.tone + (point.partial ? ' partial' : ''),
      });
      create('rect', {
        x: point.x - 5, y: point.y, width: 10, height: Math.max(.5, chartLayout.bottom - point.y),
        rx: 3,
      }, column);
      create('rect', {
        x: point.x - 7, y: Math.min(point.y, chartLayout.bottom - 10), width: 14,
        height: Math.max(10.5, chartLayout.bottom - point.y + .5), class: 'chart-column-hit',
      }, column);
      describe(column, point);
    }
    return;
  }
  const segments: ViewModel['history'][] = [];
  for (const point of model.history) {
    if (!point.connect || segments.length === 0) segments.push([]);
    segments[segments.length - 1]!.push(point);
  }
  for (const segment of segments) {
    const path = segment.map((point, index) => (index === 0 ? 'M' : 'L') + point.x + ' ' + point.y).join('');
    if (segment.length > 1) {
      drawPath(path, 'chart-line');
    }
  }
  const latest = model.history[model.history.length - 1];
  for (const point of model.history) {
    const dot = create('g', {
      class: (point === latest ? 'chart-last ' : 'chart-dot ') + point.tone + (point.partial ? ' partial' : ''),
    });
    create('circle', { cx: point.x, cy: point.y, r: point === latest ? 4.5 : 3.5, class: 'dot-mark' }, dot);
    create('circle', { cx: point.x, cy: point.y, r: 10, class: 'chart-dot-hit' }, dot);
    describe(dot, point);
  }
}
function drawCalendarTicks(model: ViewModel) {
  const layer = element('historyCalendarTicks');
  const marks = element('historyCalendarMarks');
  layer.replaceChildren();
  marks.replaceChildren();
  for (const tick of model.historyCalendarTicks) {
    const mark = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    mark.setAttribute('d', `M${tick.x} ${chartLayout.bottom}v7`);
    marks.appendChild(mark);
    const label = document.createElement('span');
    label.setAttribute('class', 'chart-calendar-label' + (tick.weekend ? '' : ' monday'));
    label.style.left = (tick.x / chartLayout.svgWidth * 100) + '%';
    label.textContent = tick.label;
    layer.appendChild(label);
  }
}
let clockTimer: number | undefined;

function showTime(model: ViewModel) {
  window.clearInterval(clockTimer);
  // Use elapsed time from the host snapshot so injected clocks and retry deadlines stay aligned.
  const opened = Date.now();
  const relative = new Intl.RelativeTimeFormat(model.language, { numeric: 'auto' });
  const update = () => {
    const now = model.now + Date.now() - opened;
    const seconds = Math.ceil((model.retryAt - now) / 1000);
    const blocked = seconds > 0;
    element('retry').hidden = !blocked;
    element('retry').textContent = blocked ? model.delayReason + ' ' + seconds + ' s · ' + model.retry : '';
    for (const id of ['refresh', 'connect']) {
      element<HTMLButtonElement>(id).disabled = model.busy || blocked;
    }
    if (model.updatedAt !== undefined) {
      const minutes = Math.max(0, Math.floor((now - model.updatedAt) / 60000));
      let label = model.text.justNow;
      if (minutes >= 60) label = relative.format(-Math.floor(minutes / 60), 'hour');
      else if (minutes) label = relative.format(-minutes, 'minute');
      element('relative').textContent = label;
    }
    if (model.renewalAt !== undefined) {
      const minutes = Math.ceil((model.renewalAt - now) / 60000);
      const days = Math.floor(minutes / 1440);
      const hours = Math.floor(minutes / 60) % 24;
      let duration = minutes + ' min';
      if (days) duration = days + ' d ' + hours + ' h';
      else if (hours) duration = hours + ' h ' + minutes % 60 + ' min';
      element('untilRenewal').textContent = duration;
      if (minutes <= 0) element('renewalRow').hidden = true;
    }
  };
  update();
  if (model.retry || model.updatedAt !== undefined || model.renewalAt !== undefined) {
    clockTimer = window.setInterval(update, model.retry ? 1000 : 30000);
  }
}

function show(model: ViewModel) {
  currentLanguage = model.language;
  element('page').setAttribute('lang', model.language);
  element('content').setAttribute('data-tone', model.tone);

  const labelIds = [
    'purpose', 'sessionNote', 'example', 'chartHelp', 'eyebrow', 'budgetUsedLabel', 'remainingLabel', 'progressHeading',
    'usageBarLabel', 'cycleBarLabel', 'paceHeading', 'all', 'weekdays',
    'averageHeading', 'averageHint', 'allowanceHeading', 'allowanceHint',
    'projectionLabel', 'projectionHint', 'baselinePrefix', 'calendarNote', 'accountHeading',
    'updatedHeading',
    'depletionHeading', 'excessHeading', 'forecastHint', 'historyHeading',
    'statusMetricLabel', 'metricUsed', 'metricRemaining', 'metricCredits', 'metricAllowance', 'metricProjection',
    'copySummary', 'privacyNote', 'statusStyleLabel', 'styleText', 'styleCompact', 'styleBar', 'styleDots',
    'customizationHeading', 'languageLabel',
    'chartStyleLabel', 'chartLine', 'chartColumns', 'metricCumulative', 'metricDaily',
    'rangeLabel', 'rangeCycle', 'rangeWeek', 'rangeFortnight', 'forecastKey', 'todayKey', 'weekLabel', 'historyPartial',
    'historyFileLabel', 'openHistory', 'revealHistory',
    'historyObservedLabel', 'historyWithinLabel', 'historyOverLabel', 'historyBudgetLabel', 'historyColumnsNote',
  ] as const;
  for (const id of labelIds) {
    element(id).textContent = model.text[id];
  }
  element('days').setAttribute('aria-label', model.text.daysAria);
  element('language').textContent = model.text.switchLanguage;
  element('language').setAttribute('aria-label', model.text.switchLanguageAria);

  const valueIds = [
    'today', 'icon', 'provider', 'comparison', 'adjustment', 'summary', 'message', 'used', 'total', 'percentage', 'remaining', 'renewal',
    'dailyAverage', 'allowance', 'projection', 'updated',
    'cycleProgress', 'daysLeft', 'period', 'baseRate', 'accountLabel',
    'depletion', 'excess', 'historyMaximum', 'historyStart', 'historyEnd', 'historyMessage',
    'historyLatest', 'chartStyleName', 'historyMetricLabel', 'historyLatestDate',
    'weeklyComparison', 'historyBudgetTarget', 'historyBudgetTargetHint',
  ] as const;
  for (const id of valueIds) {
    element(id).textContent = model[id];
  }
  element<HTMLSelectElement>('statusMetric').value = model.statusMetric;
  element('privacyLabel').textContent = model.text.privacy;
  const toggle = element('togglePrivacy');
  toggle.textContent = model.privacy ? model.text.enabled : model.text.disabled;
  toggle.setAttribute('aria-pressed', String(model.privacy));
  toggle.setAttribute('aria-label', model.text.privacy + ' · ' + toggle.textContent);
  element('privacyNote').hidden = !model.privacy;
  element('baseline').hidden = model.privacy;
  element('today').hidden = !model.today;
  element('copySummary').hidden = model.usageValue === null && model.used === '—';
  element('compactIcon').style.display = model.previews.compact.startsWith('$(github-copilot)') ? '' : 'none';
  element<HTMLSelectElement>('statusStyle').value = model.statusStyle;
  element<HTMLSelectElement>('chartStyle').value = model.chartStyle;
  element('historyFile').hidden = !model.showHistoryFile;
  element<HTMLButtonElement>('openHistory').disabled = !model.canOpenHistory;
  element<HTMLButtonElement>('revealHistory').disabled = !model.canOpenHistory;
  let fileNote = model.text.historyFileEmpty;
  if (model.demo) fileNote = model.text.historyDemo;
  else if (model.canOpenHistory) fileNote = model.text.historyFileNote;
  element('historyFileNote').textContent = fileNote;
  const chart = element('historyChart');
  element('historyPlot').hidden = model.history.length === 0;
  chart.setAttribute('aria-label', model.historyAria);
  chart.setAttribute('role', 'group');
  element<HTMLSelectElement>('chartRange').value = model.chartRange;
  element('weekSummary').hidden = !model.weeklyComparison;
  element('historyPartial').hidden = !model.history.some(point => point.partial);
  const marker = model.todayX;
  element('historyToday').setAttribute('d', marker === undefined ? '' : `M${marker} ${chartLayout.top - 8}V${chartLayout.bottom - 2}`);
  element('todayKey').hidden = marker === undefined;
  const path = (points: ViewModel['historyBudget']) =>
    points.map((point, index) => (index === 0 ? 'M' : 'L') + point.x + ' ' + point.y).join('');
  element('historyForecast').setAttribute('d', path(model.historyForecast));
  element('forecastKey').hidden = !model.historyForecast.length;
  const budgetPath = path(model.historyBudget);
  element('historyBudget').setAttribute('d', budgetPath);
  const target = element('historyBudgetTargetPosition');
  target.hidden = !model.historyBudgetTarget;
  target.style.top = (model.historyBudgetTargetY / chartLayout.svgHeight * 100) + '%';
  element('historyBudgetLeader').setAttribute('d', model.historyBudgetTarget ? `M${chartLayout.right} ${model.historyBudgetTargetY}H${chartLayout.svgWidth}` : '');
  element('historyWithinClipShape').setAttribute('d', budgetPath ? `${budgetPath}L${chartLayout.right} ${chartLayout.clipBottom}L${chartLayout.left} ${chartLayout.clipBottom}Z` : '');
  element('historyOverClipShape').setAttribute('d', budgetPath ? `${budgetPath}L${chartLayout.right} 0L${chartLayout.left} 0Z` : '');
  element('historyLatest').setAttribute('data-chart-tone', model.historyLatestTone);
  element('historyObservedLabel').hidden = model.historyBudget.length > 0;
  element('historyWithinLabel').hidden = model.historyBudget.length === 0;
  element('historyOverLabel').hidden = model.historyBudget.length === 0;
  element('historyBudgetLabel').hidden = model.historyBudget.length === 0;
  element('historyColumnsNote').hidden = model.chartStyle !== 'columns' || model.chartMetric === 'daily';
  element('chartMetrics').setAttribute('aria-label', model.text.chartMetricAria);
  element('metricCumulative').setAttribute('aria-pressed', String(model.chartMetric === 'cumulative'));
  element('metricDaily').setAttribute('aria-pressed', String(model.chartMetric === 'daily'));
  drawHistory(model);
  drawCalendarTicks(model);
  if (__DEV__) {
    element('demo').hidden = !model.demo;
    const note = element('demoNote');
    note.hidden = !model.demo;
    note.textContent = model.text.simulatedData + ' · ' + model.scenario + ' · ' + model.text.asOf + ' ' + model.referenceDate;
  }

  element('usageLabel').textContent = model.percentage;
  for (const [id, value] of [['usageBar', model.usageValue], ['cycleBar', model.cycleValue]] as const) {
    const bar = element<HTMLProgressElement>(id);
    bar.value = value === null ? 0 : Math.min(100, Math.max(0, value));
    const percentage = id === 'usageBar' ? model.percentage : model.cycleProgress;
    const description = value === null ? model.text.unavailable
      : percentage.replace('%', model.text.percentAria).replace('<', model.text.lessThan);
    bar.setAttribute('aria-valuetext', description);
  }
  element<HTMLButtonElement>('connect').hidden = !model.canConnect;
  element<HTMLButtonElement>('connect').textContent = model.connectLabel;
  for (const id of ['accountHeading', 'accountLabel']) {
    element(id).hidden = !model.accountLabel;
  }
  showSummary(model);
  showTime(model);
  for (const mode of ['all', 'weekdays']) {
    element(mode).setAttribute('aria-pressed', String(model.dayMode === mode));
  }
}

function showSummary(model: ViewModel) {
  const welcome = model.phase === 'disconnected';
  const bounded = model.usageValue !== null;
  const hasUsage = model.used !== '—';
  element('welcome').hidden = !welcome;
  element('welcomeLanguage').hidden = !welcome;
  element('welcomeLanguage').textContent = model.text.switchLanguage;
  element('welcomeLanguage').setAttribute('aria-label', model.text.switchLanguageAria);
  element('overview').hidden = welcome;
  element('identity').hidden = !model.accountLabel;
  element('period').hidden = !hasUsage && !bounded;
  element('usage').hidden = !bounded;
  element('amounts').hidden = !hasUsage;
  element('usageOnlyLabel').textContent = bounded ? '' : model.text.usedHover + ' · ';
  element('ofTotal').hidden = !bounded;
  element('remainingRow').hidden = !bounded;
  element('renewalRow').hidden = !model.renewalAt || (!hasUsage && !bounded);
  element('renewalHeading').textContent = model.text.renewIn;
  element('progress').hidden = !bounded || model.cycleValue === null;
  element('pace').hidden = !bounded || model.cycleValue === null || model.phase !== 'ready';
  element('forecast').hidden = model.projection === '—';
  element('projectionHint').hidden = model.projection === '—';
  element('estimates').hidden = model.depletion === '—';
  element('forecastHint').hidden = model.depletion === '—';
  if (model.balance) {
    element('excessHeading').textContent = model.text.projectedLeft;
    element('excess').textContent = model.balance;
  }
  element('historySection').hidden = !hasUsage || model.cycleValue === null;
  element('averageCard').hidden = model.dailyAverage === '—';
  element('allowanceCard').hidden = model.allowance === '—';
  element('excessCard').hidden = model.excess === '—';
  element('connect').setAttribute('data-primary', String(model.connectLabel !== model.text.switchAccount));
  element('refresh').hidden = welcome;
  element('refresh').textContent = model.busy ? model.text.readingUsage : model.text.refresh;
  element('settings').hidden = welcome;
  element('settings').textContent = model.text.customizationHeading;
  element('preferences').hidden = welcome;
  element('freshness').hidden = model.updatedAt === undefined;
  element('freshness').setAttribute('data-stale', String(model.stale));
  showPreviews(model);
}

function showPreviews(model: ViewModel) {
  element('example').hidden = model.usageValue !== null;
  const names = { text: model.text.styleText, compact: model.text.styleCompact, bar: model.text.styleBar, dots: model.text.styleDots };
  for (const style of ['text', 'compact', 'bar', 'dots'] as const) {
    element('name' + style).textContent = names[style];
    element('row' + style).setAttribute('data-active', String(style === model.statusStyle));
    element('preview' + style).textContent = model.previews[style].replace('$(github-copilot) ', '');
  }
}

show(initialModel);
window.addEventListener('message', (event: MessageEvent<{ type: string; model: ViewModel } | undefined>) => {
  if (event.data && event.data.type === 'state') show(event.data.model);
});
element<HTMLButtonElement>('refresh').addEventListener('click', () => vscode.postMessage({ action: 'refresh' }));
element<HTMLButtonElement>('connect').addEventListener('click', () => vscode.postMessage({ action: 'connect' }));
element<HTMLButtonElement>('openHistory').addEventListener('click', () => vscode.postMessage({ action: 'openHistory' }));
element<HTMLButtonElement>('revealHistory').addEventListener('click', () => vscode.postMessage({ action: 'revealHistory' }));
element('settings').addEventListener('click', () => {
  element<HTMLDetailsElement>('preferences').open = true;
  element('customizationHeading').focus();
});
element('welcomeLanguage').addEventListener('click', () => element('language').click());
element('language').addEventListener('click', () => {
  vscode.postMessage({ action: 'language', value: currentLanguage === 'en' ? 'es-ES' : 'en' });
});
element('togglePrivacy').addEventListener('click', () => vscode.postMessage({ action: 'togglePrivacy' }));
element('copySummary').addEventListener('click', () => vscode.postMessage({ action: 'copySummary' }));
const statusMetric = element<HTMLSelectElement>('statusMetric');
statusMetric.addEventListener('change', () => {
  vscode.postMessage({ action: 'statusMetric', value: statusMetric.value });
});
const statusStyle = element<HTMLSelectElement>('statusStyle');
statusStyle.addEventListener('change', () => {
  vscode.postMessage({ action: 'statusStyle', value: statusStyle.value });
});
const chartRange = element<HTMLSelectElement>('chartRange');
chartRange.addEventListener('change', () => {
  vscode.postMessage({ action: 'chartRange', value: chartRange.value });
});
const chartStyle = element<HTMLSelectElement>('chartStyle');
chartStyle.addEventListener('change', () => {
  vscode.postMessage({ action: 'chartStyle', value: chartStyle.value });
});
for (const mode of ['all', 'weekdays']) {
  element(mode).addEventListener('click', () => vscode.postMessage({ action: 'dayMode', value: mode }));
}
for (const metric of ['Cumulative', 'Daily']) {
  element('metric' + metric).addEventListener('click', () => vscode.postMessage({ action: 'chartMetric', value: metric.toLowerCase() }));
}
vscode.postMessage({ action: 'ready' });
