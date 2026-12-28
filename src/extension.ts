import * as vscode from 'vscode';
import { randomBytes } from 'node:crypto';
import { systemClock, type DayMode } from './domain';
import { getDemoSource, registerDemoCommands } from './development';
import { createViewModel, renderHtml, renderHover, hoverCommands, type ViewModel } from './presentation';
import { QuotaService, type ServiceState } from './service';
import { GitHubSessions } from './sessions';
import { GitHubTransport } from './transport';
import { BillingUsage } from './billing';
import { getStrings, resolveLanguage, type Language } from './i18n';
import { defaultConnection, resolveConnection, type AuthProvider } from './connection';
import { HistoryStore, historyIdentity, observation, retainObservations, type Observation } from './history';
import { usageSummary } from './view';
import { claimAlerts, usageAlerts } from './alerts';
import { UTC_DAY } from './daily';
import { resolveStatusMetric, type StatusMetric, resolveStatusStyle, type StatusStyle } from './status';
import { resolveChartMetric, resolveChartStyle, type ChartMetric, type ChartRange, type ChartStyle } from './chart';

export interface TestApi {
  getState(): ServiceState;
  getModel(): ViewModel;
  getRenderedModel(): ViewModel;
  getStatus(): { text: string; color: string | vscode.ThemeColor | undefined; alignment: vscode.StatusBarAlignment; priority: number | undefined };
  getPanel(): vscode.WebviewPanel | undefined;
  getTooltip(): vscode.MarkdownString | undefined;
  isPanelReady(): boolean;
  receiveMessage(message: unknown): Promise<void>;
  dispose(): void;
}

class CopilotPace implements vscode.Disposable {
  private readonly subscriptions: vscode.Disposable[] = [];
  private readonly status = vscode.window.createStatusBarItem('copilotPace.status', vscode.StatusBarAlignment.Right, 100.05);
  private readonly imageDirectory: vscode.Uri;
  private service!: QuotaService;
  private renderedModel!: ViewModel;
  private readonly clock = systemClock;
  private demo = false;
  private scenario = '';
  private readonly developmentEnabled: boolean;
  private dayMode: DayMode = 'all';
  private language: Language = 'en';
  private storage?: string;
  private privacy = false;
  private statusMetric: StatusMetric = 'used';
  private statusStyle: StatusStyle = 'text';
  private chartStyle: ChartStyle = 'line';
  private chartRange: ChartRange = 'cycle';
  private chartMetric: ChartMetric = 'cumulative';
  private readonly historyStore?: HistoryStore;
  private history: Observation[] = [];
  private historyKey = '';
  private historyContext = '';
  private historyGeneration = 0;
  private historyFailed = false;
  private historyFile?: string;
  private lastObservation?: object;
  private sourceKey = '';
  private connection = defaultConnection;
  private enterpriseConfigurationKey?: string;
  private enterpriseRequiresReload = false;
  private sessionRevision = 0;
  private connecting?: Promise<void>;
  private panel?: vscode.WebviewPanel;
  private panelReady = false;
  private timer?: ReturnType<typeof setTimeout>;
  private rolloverTimer?: ReturnType<typeof setTimeout>;
  private historyTimer?: ReturnType<typeof setTimeout>;
  private disposed = false;
  constructor(context: vscode.ExtensionContext) {
    this.imageDirectory = vscode.Uri.joinPath(context.extensionUri, 'images');
    this.storage = context.globalStorageUri?.fsPath;
    if (context.globalStorageUri) this.historyStore = new HistoryStore(context.globalStorageUri.fsPath);
    this.developmentEnabled = __DEV__ && (context.extensionMode === vscode.ExtensionMode.Development || context.extensionMode === vscode.ExtensionMode.Test);
    this.status.name = 'Copilot Pace';
    this.status.command = 'copilotPace.showDetails';
    this.subscriptions.push(this.status,
      vscode.commands.registerCommand('copilotPace.showDetails', () => this.showDetails()),
      vscode.commands.registerCommand('copilotPace.refresh', () => this.manualRefresh()),
      vscode.commands.registerCommand('copilotPace.togglePrivacyMode', () => this.updateConfig('privacyMode', !this.privacy)),
      vscode.commands.registerCommand('copilotPace.connect', () => this.connect()),
      vscode.workspace.onDidChangeConfiguration(event => {
        if (!this.disposed && ['copilotPace', 'github.copilot.advanced', 'github-enterprise'].some(key => event.affectsConfiguration(key))) {
          this.configure(event.affectsConfiguration('copilotPace.pollIntervalMinutes'));
        }
      }),
      vscode.workspace.onDidGrantWorkspaceTrust(() => { if (!this.disposed) this.configure(); }),
      vscode.authentication.onDidChangeSessions(event => {
        if (!this.disposed && event.provider.id === this.connection.provider && !this.demo) {
          this.sessionRevision++;
          this.service.reset();
          void this.refresh();
        }
      }),
    );
    if (__DEV__ && this.developmentEnabled) {
      void vscode.commands.executeCommand('setContext', 'copilotPace.development', true);
      this.subscriptions.push(...registerDemoCommands(vscode, (key, value) => this.updateConfig(key, value), () => this.language));
    }
    this.configure();
    this.status.show();
    void this.maintainHistory();
  }
  private configure(reschedule = false) {
    const config = vscode.workspace.getConfiguration('copilotPace');
    this.dayMode = config.get<string>('dayMode') === 'weekdays' ? 'weekdays' : 'all';
    this.language = resolveLanguage(config.get('language'));
    this.privacy = config.get('privacyMode') === true;
    this.statusMetric = resolveStatusMetric(config.get('statusMetric'));
    this.statusStyle = resolveStatusStyle(config.get('statusStyle'));
    this.chartStyle = resolveChartStyle(config.get('chartStyle'));
    this.chartMetric = resolveChartMetric(config.get('chartMetric'));
    const enterprise = vscode.workspace.getConfiguration('github-enterprise');
    const trusted = vscode.workspace.isTrusted;
    const contributions = vscode.extensions?.getExtension('vscode.github-authentication')?.packageJSON?.contributes?.configuration;
    const supportsPlural = (Array.isArray(contributions) ? contributions : [contributions])
      .some(contribution => contribution?.properties && Object.hasOwn(contribution.properties, 'github-enterprise.uris'));
    const plural = enterprise.inspect<unknown>('uris');
    const hasPlural = supportsPlural && plural && (
      plural.globalValue !== undefined ||
      (trusted && (plural.workspaceValue !== undefined || plural.workspaceFolderValue !== undefined))
    );
    const instanceValue = (key: string) => trusted ? enterprise.get<unknown>(key) : enterprise.inspect<unknown>(key)?.globalValue;
    const copilot = vscode.workspace.getConfiguration('github.copilot');
    const connection = resolveConnection({
      provider: config.get('authProvider'),
      copilotProvider: copilot.get<{ authProvider?: unknown }>('advanced')?.authProvider,
      enterpriseUri: instanceValue('uri'),
      enterpriseUris: hasPlural ? instanceValue('uris') : undefined,
    });
    const enterpriseKey = JSON.stringify([connection.invalid, connection.origins]);
    if (this.enterpriseConfigurationKey !== undefined && enterpriseKey !== this.enterpriseConfigurationKey) {
      this.enterpriseRequiresReload = true;
    }
    this.enterpriseConfigurationKey = enterpriseKey;
    // The provider applies instance changes asynchronously. Stable sessions have no
    // issuer metadata, so reload before pairing a token with a different host.
    this.connection = connection.provider === 'github-enterprise' && this.enterpriseRequiresReload
      ? Object.freeze({ ...connection, requiresReload: true, key: `${connection.key}:reload` }) : connection;
    const source = __DEV__ && this.developmentEnabled ? getDemoSource(vscode, config, this.clock) : undefined;
    const key = source?.key ?? this.connection.key;
    if (key !== this.sourceKey) {
      this.service?.dispose();
      this.sourceKey = key;
      this.demo = source !== undefined;
      this.scenario = source?.label ?? '';
      const transport = new GitHubTransport(vscode.version, undefined, undefined, this.connection);
      this.service = new QuotaService({
        sessions: source?.sessions ?? new GitHubSessions(vscode.authentication, () => this.language, this.connection),
        transport: source?.transport ?? transport,
        dataClock: this.clock,
        dailyUsage: source ? undefined : new BillingUsage(transport, this.clock),
      }, state => {
        if (this.service.nextAllowedAt > this.clock.now().getTime()) this.schedule();
        this.observe(state);
        this.render();
      });
      void this.refresh();
    } else {
      this.render();
      if (reschedule) this.schedule();
    }
  }
  private blocked(): boolean {
    if (this.service.nextAllowedAt <= this.clock.now().getTime()) return false;
    const model = this.model;
    void vscode.window.showInformationMessage(model.delayReason + ' ' + model.retry + ' · ' + model.countdown);
    return true;
  }
  private async manualRefresh() {
    if (!this.disposed && !this.connecting && !this.blocked()) await this.refresh();
  }
  private connect(): Promise<void> {
    if (this.disposed) return Promise.resolve();
    if (this.connecting) return this.connecting;
    if (this.blocked()) return Promise.resolve();
    const operation = this.chooseAndConnect().finally(() => {
      if (this.connecting === operation) {
        this.connecting = undefined;
        this.render();
      }
    });
    this.connecting = operation;
    this.render();
    return operation;
  }
  private async chooseAndConnect() {
    if (this.demo) {
      await this.refresh();
      return;
    }
    const originalService = this.service;
    if (this.connection.enterpriseAvailable) {
      const text = getStrings(this.language);
      const choices: Array<vscode.QuickPickItem & { provider: AuthProvider }> = [
        { label: 'GitHub.com', description: text.githubAccounts, provider: 'github' },
        { label: 'GitHub Enterprise', description: text.enterpriseAccounts, provider: 'github-enterprise' },
      ];
      choices.sort((a, b) => Number(b.provider === this.connection.provider) - Number(a.provider === this.connection.provider));
      const selected = await vscode.window.showQuickPick(choices, { title: text.chooseConnection, ignoreFocusOut: true });
      if (!selected || this.disposed || this.service !== originalService) return;
      // This application preference belongs to Pace; never change Copilot's settings.
      if (vscode.workspace.getConfiguration('copilotPace').get('authProvider') !== selected.provider) {
        await this.updateConfig('authProvider', selected.provider);
      }
    }
    if (!this.disposed) await this.refresh(true);
  }
  private async updateConfig(key: string, value: string | boolean) {
    await vscode.workspace.getConfiguration('copilotPace').update(key, value, vscode.ConfigurationTarget.Global);
    // Apply before the command resolves; the later configuration event is idempotent.
    if (!this.disposed) this.configure();
  }
  async refresh(interactive = false) {
    const service = this.service;
    const sessionRevision = this.sessionRevision;
    await service.refresh(interactive);
    if (!this.disposed && this.service === service) {
      // Session events can arrive before getSession saves access and preferences.
      // Wait for any earlier lookup, then resolve the saved preference afresh.
      if (interactive && sessionRevision !== this.sessionRevision) await service.refreshAfterCurrent();
      if (!this.disposed && this.service === service) this.schedule();
    }
  }
  private schedule() {
    if (this.timer) clearTimeout(this.timer);
    if (this.disposed) return;
    const configured = vscode.workspace.getConfiguration('copilotPace').get<number>('pollIntervalMinutes', 15);
    const minutes = Number.isFinite(configured) ? Math.min(120, Math.max(5, configured)) : 15;
    const now = this.clock.now().getTime();
    const delay = this.service.nextAllowedAt > now ? this.service.nextAllowedAt - now : minutes * 60_000;
    this.timer = setTimeout(() => { void this.refresh(); }, Math.min(delay, 2_147_483_647));
    this.timer.unref();
  }
  private async maintainHistory() {
    if (this.disposed || !this.historyStore) return;
    try { await this.historyStore.prune(this.clock.now().getTime()); }
    catch {
      // Maintenance uses normal storage permissions and must not block quota or history reads.
    }
    if (this.disposed) return;
    const now = this.clock.now();
    const nextDay = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1);
    this.historyTimer = setTimeout(() => { void this.maintainHistory(); }, nextDay - now.getTime());
    this.historyTimer.unref();
  }
  private observe(state: ServiceState) {
    const key = !this.demo && state.account ? historyIdentity(this.connection.provider,
      this.connection.provider === 'github' ? 'https://github.com' : this.connection.origins[0] ?? '', state.account.id) : '';
    const cycle = state.snapshot?.cycle;
    const context = key && cycle ? `${key}:${cycle.start}:${cycle.end}` : '';
    if (key !== this.historyKey || context !== this.historyContext) {
      const generation = ++this.historyGeneration;
      this.historyKey = key;
      this.historyContext = context;
      this.history = [];
      this.historyFailed = false;
      this.historyFile = undefined;
      this.lastObservation = undefined;
      if (key && cycle && this.historyStore) {
        void this.historyStore.read(key, this.clock.now().getTime(), cycle).then(items => {
          if (this.disposed || this.historyGeneration !== generation) return;
          // A refresh may have completed while storage was being read.
          this.history = retainObservations([...items, ...this.history], this.clock.now().getTime());
          this.render();
          void this.updateHistoryFile(key);
        }).catch(() => {
          if (!this.disposed && this.historyGeneration === generation) {
            this.historyFailed = true;
            this.render();
          }
        });
      }
    }
    if (!key || state.phase !== 'ready' || !state.snapshot || state.snapshot === this.lastObservation) return;
    this.lastObservation = state.snapshot;
    void this.notify(state, key);
    const item = observation(state.snapshot);
    if (!item) return;
    this.history = retainObservations([...this.history, item], this.clock.now().getTime());
    if (this.historyStore) {
      const generation = this.historyGeneration;
      void this.historyStore.append(key, item).then(items => {
        if (this.disposed || this.historyGeneration !== generation) return;
        this.history = retainObservations([...items, ...this.history], this.clock.now().getTime());
        this.historyFailed = false;
        this.render();
        void this.updateHistoryFile(key);
      }).catch(() => {
        if (!this.disposed && this.historyGeneration === generation) {
          this.historyFailed = true;
          this.render();
        }
      });
    }
  }
  private eligibleAlerts(state: ServiceState) {
    const config = vscode.workspace.getConfiguration('copilotPace');
    return usageAlerts(state, this.clock.now(), this.dayMode, this.demo, {
      enabled: config.get('notifications.enabled') === true,
      thresholds: config.get('notifications.thresholds'),
      overPace: config.get('notifications.overPace') === true,
    });
  }
  private async notify(state: ServiceState, key: string) {
    const cycle = state.snapshot?.cycle;
    if (!this.storage || !cycle) return;
    const alerts = this.eligibleAlerts(state);
    if (!alerts.length) return;
    try {
      const claimed = await claimAlerts(this.storage, key, cycle.start, alerts);
      if (!claimed.length || this.disposed || this.historyKey !== key || this.service.current.snapshot !== state.snapshot) return;
      const eligible = this.eligibleAlerts(this.service.current);
      const pending = claimed.filter(alert => eligible.includes(alert));
      if (!pending.length) return;
      const text = getStrings(this.language);
      const percentages = pending.filter(value => typeof value === 'number').map(value => value + '%');
      const lines = ['Copilot Pace'];
      if (percentages.length) lines.push(text.reached + ' ' + percentages.join(', '));
      if (pending.includes('overPace')) lines.push(text.overAlert);
      const choice = await vscode.window.showInformationMessage(lines.join(' · '), text.openDetails, text.dismiss);
      if (!this.disposed && choice === text.openDetails) this.showDetails();
    } catch {
      // Skip the notification if storage cannot guarantee deduplication.
    }
  }
  private async updateHistoryFile(key: string) {
    try {
      const file = await this.historyStore?.latestFile(key);
      if (!this.disposed && this.historyKey === key) {
        this.historyFile = file;
        this.render();
      }
    } catch {
      if (!this.disposed && this.historyKey === key) {
        this.historyFile = undefined;
        this.render();
      }
    }
  }
  private async showHistoryFile(action: 'open' | 'reveal') {
    if (this.privacy || this.demo || !this.historyKey || !this.historyStore) return;
    const key = this.historyKey;
    try {
      // The panel chooses an action, never a file path or another account's identity.
      const file = await this.historyStore.latestFile(key);
      if (this.disposed || this.privacy || this.historyKey !== key) return;
      if (!file) {
        this.historyFile = undefined;
        this.render();
        void vscode.window.showInformationMessage(getStrings(this.language).historyFileUnavailable);
        return;
      }
      const uri = vscode.Uri.file(file);
      if (action === 'reveal') {
        await vscode.commands.executeCommand('revealFileInOS', uri);
        return;
      }
      const document = await vscode.workspace.openTextDocument(uri);
      if (!this.disposed && !this.privacy && this.historyKey === key) await vscode.window.showTextDocument(document, { preview: true });
    } catch {
      if (!this.disposed && this.historyKey === key) {
        const text = getStrings(this.language);
        void vscode.window.showErrorMessage(action === 'reveal' ? text.historyLocationError : text.historyFileOpenError);
      }
    }
  }
  get model(): ViewModel {
    return createViewModel(this.service.current, this.clock, this.dayMode, this.demo, this.scenario,
      this.service.nextAllowedAt, this.language, {
        provider: this.connection.provider, connecting: !!this.connecting,
        privacy: this.privacy, statusMetric: this.statusMetric,
        statusStyle: this.statusStyle, chartStyle: this.chartStyle, chartMetric: this.chartMetric, chartRange: this.chartRange,
        history: this.history, historyFailed: this.historyFailed,
        historyFileAvailable: !this.demo && !!this.historyFile,
      });
  }
  private render() {
    if (this.disposed) return;
    const model = this.model;
    this.renderedModel = model;
    // A long retry window can outlast the quota cycle. Expire the guidance locally.
    if (this.rolloverTimer) clearTimeout(this.rolloverTimer);
    if (model.renewalAt) {
      this.rolloverTimer = setTimeout(() => this.render(), Math.min(model.renewalAt - model.now, UTC_DAY - model.now % UTC_DAY));
      this.rolloverTimer.unref();
    }
    this.status.text = model.statusText;
    const color = { good: 'charts.green', watch: 'charts.yellow', over: 'charts.red', neutral: undefined }[model.tone];
    this.status.color = color ? new vscode.ThemeColor(color) : undefined;
    const tooltip = new vscode.MarkdownString(renderHover(model), true);
    tooltip.isTrusted = { enabledCommands: __DEV__ && this.developmentEnabled ? [...hoverCommands, 'copilotPace.demo'] : hoverCommands };
    // Native Markdown sanitizes this HTML; renderHover only adds a fixed theme-colored status span.
    tooltip.supportHtml = true;
    this.status.tooltip = tooltip;
    this.status.accessibilityInformation = { label: `Copilot Pace: ${model.statusDescription}` };
    if (this.panel) void this.panel.webview.postMessage({ type: 'state', model });
  }
  private showDetails() {
    if (this.panel) {
      this.panel.reveal();
      this.render();
      return;
    }
    const iconPath = vscode.Uri.joinPath(this.imageDirectory, 'copilot-pace-ui.svg');
    const darkIconPath = vscode.Uri.joinPath(this.imageDirectory, 'copilot-pace-ui-dark.svg');
    const panel = vscode.window.createWebviewPanel('copilotPace.details', 'Copilot Pace', vscode.ViewColumn.Beside, {
      enableScripts: true, retainContextWhenHidden: true, localResourceRoots: [this.imageDirectory],
    });
    panel.iconPath = { light: iconPath, dark: darkIconPath };
    this.panel = panel;
    this.panelReady = false;
    const webviewIcon = panel.webview.asWebviewUri(iconPath).toString();
    // VS Code retains the initial HTML. Keep account data out of it even if privacy changes later.
    // The ready handshake supplies the current model, including any intervening account switch.
    const initial = createViewModel({ phase: 'loading' }, this.clock, this.dayMode, this.demo, '',
      this.service.nextAllowedAt, this.language, { privacy: this.privacy });
    const receiver = panel.webview.onDidReceiveMessage((message: unknown) => { void this.receiveMessage(message); });
    panel.webview.html = renderHtml(initial, randomBytes(18).toString('hex'), webviewIcon, panel.webview.cspSource);
    panel.onDidDispose(() => {
      receiver.dispose();
      if (this.panel === panel) {
        this.panel = undefined;
        this.chartRange = 'cycle';
        this.panelReady = false;
      }
    });
  }
  async receiveMessage(message: unknown) {
    if (this.disposed || !message || typeof message !== 'object') return;
    const data = message as { action?: unknown; value?: unknown };
    if (data.action === 'ready') {
      this.panelReady = true;
      this.render();
    } else if (data.action === 'refresh') {
      await this.manualRefresh();
    } else if (data.action === 'connect') {
      await this.connect();
    } else if (data.action === 'togglePrivacy' && data.value === undefined) {
      await this.updateConfig('privacyMode', !this.privacy);
    } else if (data.action === 'copySummary' && data.value === undefined) {
      const model = this.model;
      if (model.usageValue === null && model.used === '—') return;
      try {
        await vscode.env.clipboard.writeText(usageSummary(model));
        void vscode.window.showInformationMessage(model.text.copied);
      } catch {
        void vscode.window.showErrorMessage(model.text.copyFailed);
      }
    } else if (data.action === 'statusMetric' && typeof data.value === 'string' && resolveStatusMetric(data.value) === data.value) {
      await this.updateConfig('statusMetric', data.value);
    } else if (data.action === 'openHistory') {
      await this.showHistoryFile('open');
    } else if (data.action === 'revealHistory') {
      await this.showHistoryFile('reveal');
    } else if (data.action === 'dayMode' && (data.value === 'all' || data.value === 'weekdays')) {
      await this.updateConfig('dayMode', data.value);
    } else if (data.action === 'language' && (data.value === 'en' || data.value === 'es-ES')) {
      await this.updateConfig('language', data.value);
    } else if (data.action === 'statusStyle' && typeof data.value === 'string' && resolveStatusStyle(data.value) === data.value) {
      await this.updateConfig('statusStyle', data.value);
    } else if (data.action === 'chartStyle' && typeof data.value === 'string' && resolveChartStyle(data.value) === data.value) {
      await this.updateConfig('chartStyle', data.value);
    } else if (data.action === 'chartRange' && (data.value === 'cycle' || data.value === '7' || data.value === '14')) {
      this.chartRange = data.value;
      this.render();
    } else if (data.action === 'chartMetric' && typeof data.value === 'string' && resolveChartMetric(data.value) === data.value) {
      await this.updateConfig('chartMetric', data.value);
    }
  }
  get testApi(): TestApi {
    return {
      getState: () => this.service.current, getModel: () => this.model,
      getRenderedModel: () => this.renderedModel,
      getTooltip: () => this.status.tooltip instanceof vscode.MarkdownString ? this.status.tooltip : undefined,
      getStatus: () => ({ text: this.status.text, color: this.status.color, alignment: this.status.alignment, priority: this.status.priority }),
      getPanel: () => this.panel, isPanelReady: () => this.panelReady, receiveMessage: message => this.receiveMessage(message), dispose: () => this.dispose(),
    };
  }
  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    if (this.timer) clearTimeout(this.timer);
    if (this.historyTimer) clearTimeout(this.historyTimer);
    if (this.rolloverTimer) clearTimeout(this.rolloverTimer);
    this.service.dispose();
    this.panel?.dispose();
    for (const subscription of this.subscriptions) subscription.dispose();
  }
}

export function activate(context: vscode.ExtensionContext): TestApi | undefined {
  const app = new CopilotPace(context);
  context.subscriptions.push(app);
  return context.extensionMode === vscode.ExtensionMode.Test ? app.testApi : undefined;
}
