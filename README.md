![Copilot Pace — GitHub Copilot credits and daily usage pace](images/social-preview/copilot-pace.png)

# Copilot Pace

[![GitHub release](https://img.shields.io/github/v/release/rublaman/copilot-pace)](https://github.com/rublaman/copilot-pace/releases/latest)
[![CI (main)](https://github.com/rublaman/copilot-pace/actions/workflows/ci.yml/badge.svg?branch=main&event=push)](https://github.com/rublaman/copilot-pace/actions/workflows/ci.yml?query=branch%3Amain+event%3Apush)
[![VS Code 1.120+](https://img.shields.io/badge/VS_Code-1.120%2B-007ACC)](https://marketplace.visualstudio.com/items?itemName=rubenblancomanzano.copilot-pace)
[![MIT license](https://img.shields.io/github/license/rublaman/copilot-pace)](https://github.com/rublaman/copilot-pace/blob/main/LICENSE)

Copilot Pace is a VS Code extension that displays GitHub Copilot credit usage and estimates consumption at the next renewal. It supports personal and Business accounts on GitHub.com and GitHub Enterprise (GHE) accounts on Windows, with VS Code 1.120 or later.

Copilot Pace uses VS Code's GitHub sign-in. It does not store your GitHub token, send telemetry, or read your code or Copilot chats. Credit history stays on your device. See [Privacy](#privacy) for what the extension stores and sends.

[Get started](#get-started) · [Commands](#commands) · [Settings](#settings) · [Report an issue](https://github.com/rublaman/copilot-pace/issues)

## Usage

- **Status bar:** percentage and pace, compact icon, segmented bar or dots, with colors based on projected pace.
- **Hover:** selected account, remaining credits, daily allowance, projection and last update.
- **Detail panel:** usage and cycle progress, daily average and allowance, estimated exhaustion, projected excess, renewal date and account controls.
- **Usage history:** cumulative and daily credit charts against the budget pace, separated by account and server.
- **Calendar:** Every day or Mon–Fri, without a public holiday calendar.
- **Language:** English by default; Spanish (Spain) is available in the detail panel.
- **Refresh:** every 15 minutes by default, or manually from the panel or Command Palette.

Hover over the status item for a quick summary. Click it to open the detail panel beside your editor.

### Status bar and tooltip

By default, the status bar shows your used percentage with **Calculating pace** in the default VS Code text color at the start of a cycle. The pace color appears on the first refresh after one full day in the selected UTC calendar (Every day or Mon–Fri).

Open **Preferences** from the panel header to preview **Text and pace** (default), **Compact**, **Segmented bar** and **Dots**. The hover shows the balance, daily adjustment, forecast, last update and account. When GitHub limits requests or a refresh fails temporarily, the panel counts down to the next attempt and the hover shows when you can refresh.

![Preferences with all four status styles at 45% usage, language selection and chart style](docs/images/preferences-dark.png)

## Detail panel

The header shows your account, provider and last update. Hover over the update time or focus it with Tab to see the UTC timestamp. A failed refresh keeps the last known figures dated and hides daily advice until fresh data arrives.

The two bars compare credits used with elapsed time in your selected calendar. At 45% of a 3,900-credit budget and 50.5% elapsed, usage is 214.5 credits below the reference. The renewal countdown always includes weekends. **Mon–Fri** excludes weekends from the daily calculation.

<p align="center">
  <img src="docs/images/panel-dark.png" width="47%" alt="Dark panel showing 2,145 credits remaining and a cumulative chart below budget pace" />
  <img src="docs/images/panel-light.png" width="47%" alt="Light panel showing 60% used, an over-budget forecast and daily credit columns" />
</p>

*All screenshots use synthetic data. [Full dark panel](docs/images/panel-dark.png) · [Full light panel](docs/images/panel-light.png)*

The daily adjustment compares your allowance with your average. A positive difference shows room to spend more. A negative difference shows the reduction needed to stay within budget. The forecast shows the projected balance or the expected excess and estimated exhaustion date.

![Over-pace example with a daily reduction of 47.8 credits and a projected excess of 733.7 credits](docs/images/forecast-light.png)

### Usage charts

Switch between **Cumulative** and **Daily** above the chart. Choose **Line** or **Columns** in **Preferences**. **Range** opens on the full cycle. The 7-day and 14-day views include today in UTC and only show days in the current cycle. Changing the range keeps the original budget pace and cumulative totals. Closing the panel resets the range.

The vertical line marks today, even when the last reading is older. The dashed line shows the budget pace. In the cumulative line chart, a dotted line extends a current reading to the projected total when renewal falls within view. Hover over a point or focus it to see its UTC date, usage, partial status and difference from the expected amount when a budget is available.

Tab enters the chart once. Use the arrow keys to move between observations, Home and End to jump to the first and last, Escape to hide details and Tab to leave.

![Daily credit columns with a dashed budget reference and a partial value for October 16](docs/images/daily-light.png)

### What the colors mean

The color follows **projected usage at renewal**, calculated from your average consumption so far. In the examples above, 45% and 60% used project to 89.1% and 118.8% of the budget respectively. The same used percentage can have a different color at another point in the cycle.

| Status | Projected usage at renewal | Meaning |
| --- | --- | --- |
| **Comfortable** · green | Below 90% of budget | Your current pace leaves room in the cycle's budget. |
| **On track** · yellow | 90–100% of budget | Your projection is close to the cycle's budget. |
| **Over pace** · red | Above 100% of budget | You may exceed your budget before renewal. |

## Get started

Version 1.4.12 is available on the [VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=rubenblancomanzano.copilot-pace).

1. In VS Code, open **Extensions** (`Ctrl+Shift+X`) and search for **Copilot Pace** by **Ruben Blanco Manzano**. Select **Install**.
2. Click Copilot Pace in the status bar and choose **Connect GitHub**, or run **Copilot Pace: Connect GitHub** from the Command Palette (`Ctrl+Shift+P`). Authorize access through VS Code and select the account with Copilot.
3. Find Copilot Pace on the right side of the status bar. Hover for a summary or click for details.

You can also download the stable VSIX from [GitHub Releases](https://github.com/rublaman/copilot-pace/releases/latest). In Extensions, choose **Install from VSIX…**, select the file and reload VS Code.

### Choose the right account

Copilot Pace uses VS Code's GitHub authentication and shows the selected account in the hover and detail panel. Use **Switch GitHub account…** to choose another account or **Reconnect GitHub** to renew authorization. This selection is independent of Copilot's account.

By default, Copilot Pace follows Copilot's configured authentication provider and otherwise uses GitHub.com. When a corporate instance is configured, **Connect GitHub** offers **GitHub.com** for personal and Business accounts or **GitHub Enterprise** for GHE accounts. VS Code handles account selection and sign-in. The choice is saved only for Copilot Pace; use `copilotPace.authProvider: "auto"` to follow Copilot again.

For GHE, configure one hosted instance in VS Code's GitHub Enterprise settings using `https://<instance>.ghe.com`. Recent VS Code versions use `github-enterprise.uris`. Older versions use `github-enterprise.uri`.

After changing the Enterprise instance settings, reload VS Code before reconnecting.

To sign out, use VS Code's **Accounts** menu. Pace clears the previous usage when that provider's session changes, then checks for an authorized session without opening a login dialog. If none is available, it shows **Connect GitHub**. If other authorized accounts remain signed in, VS Code may return one of them; check the displayed account or use **Switch GitHub account…** to choose explicitly.

## Commands

Open the Command Palette and type **Copilot Pace**:

![VS Code Command Palette showing Connect GitHub, Refresh Usage and Show Details](docs/images/commands.png)

| Command | What it does |
| --- | --- |
| **Copilot Pace: Show Details** | Opens the usage and pace panel. |
| **Copilot Pace: Refresh Usage** | Requests the latest usage for the selected account. |
| **Copilot Pace: Connect GitHub** | Opens the interactive GitHub account flow to connect, switch or reconnect. |
| **Copilot Pace: Toggle Privacy Mode** | Hides or restores account details and credit amounts. |

**Copy summary** copies the current cycle, usage, balance, daily estimates, forecast, pace and renewal in the panel language. It omits account identifiers and flags stale readings. **Privacy mode** in Preferences also hides amounts from copies, previews and the status bar. It hides the chart and history shortcuts. Local history files retain their contents.

The panel also offers **Refresh usage** and the appropriate account action. **Every day / Mon–Fri** changes the calendar used for the estimate.

Use **Spanish** on the sign-in screen or in **Preferences** to switch to Spanish (Spain), and **Inglés** to switch back. The saved preference is independent of VS Code's display language. Text, numbers and dates update immediately; calculations continue to use UTC.

Choose **Status bar appearance** in the same section to switch between **Text and pace**, **Compact**, **Segmented bar** and **Dots**. These change the indicator you hover over, while its hover retains the usage details. Colors continue to follow projected pace. Errors and pending estimates remain visible in every style.

**Status bar metric** lets you switch from percentage used to percentage left, credits left, daily allowance or projected usage at renewal. Only the two current percentages use segments or dots. Privacy mode substitutes the remaining percentage for credits left and hides the daily allowance.

Notifications are off by default. Enable **Notifications** in VS Code Settings to receive one message for all thresholds reached at a refresh. Alerts start once a full eligible day has elapsed and Pace has a current reading with a known budget. The optional over-pace alert warns when the projection exceeds the budget before exhaustion. Alerts contain no account names or credit amounts. Each threshold and projection warning appears at most once per account and cycle across windows sharing local storage.

**Usage chart** selects **Line** or **Columns**. Existing Gradient area preferences display as Line. Use **Cumulative / Daily** above the chart to compare cycle totals or credits consumed per UTC day. In cumulative mode, columns show the last observed account total per day. In daily mode, columns show that day's consumption. The metric and style are saved independently of the status bar appearance.

Green marks values within the budget pace; red marks values above it. Daily charts compare each day with its calendar-adjusted daily budget. Cumulative charts compare usage with the expected budget at that point in the cycle. Lines change color where they cross the dashed reference; columns use the color of their total. Without a known budget, the chart stays neutral. Partial values remain partial regardless of their color.

The label beside the chart shows the cycle budget in Cumulative mode or the average daily limit in Daily mode. Mon–Fri daily charts label the Saturday/Monday transitions with short UTC dates. **Projected at renewal** estimates the total credits used by renewal if your cycle average continues; its explanation appears below the estimate. The status hover also shows total credits used.

Expand **Observed usage file** and choose **Show location** to reveal the most recent observed-usage file in the system file manager or **Open file** to inspect it in VS Code. This section is hidden without a connected account and reappears after sign-in. Pace stores separate journals per UTC day and VS Code window. Both actions use the active account and remain disabled until a journal exists; file paths are not displayed in the panel.

## How the estimate works

All amounts represent **credits**. The budget and used percentage come from GitHub's Copilot quota snapshot; Copilot Pace does not guess your budget from a plan name.

| Measure | Calculation |
| --- | --- |
| **Your average** | Used credits ÷ elapsed eligible days |
| **Available per day** | Remaining credits ÷ eligible days left |
| **Cycle baseline** | Budget ÷ eligible days in the cycle |
| **Projected at renewal** | Used credits + daily average × eligible days left |
| **Estimated exhaustion** | Last observation + remaining credits ÷ observed daily average, skipping weekends in Mon–Fri mode |
| **Projected over budget** | Projected credits minus budget, with a minimum of zero |

Calculations use **UTC**, include partial days and require a known budget and a recognized monthly cycle. **Mon–Fri** excludes Saturdays and Sundays, without a public holiday calendar. Before one eligible day has elapsed, the extension shows **Calculating pace**.

**Daily allowance** in the hover is the panel's **Available per day**: remaining credits divided by eligible days left. **Today (UTC)** shows reported consumption or the sum of observed intervals. The reference divides the original cycle budget by eligible days. Only a complete report can show a daily balance. Excluded weekends have no daily allocation.

The exhaustion estimate uses the cycle average at the last successful observation. It shows **Not before renewal at this pace** when the budget is expected to last, and **Budget already exhausted** when no credits remain. Exhaustion and excess estimates are hidden after a failed refresh. Projected excess is a credit shortfall, not a bill or permission to spend more.

### Usage history

Pace saves successful quota observations in local extension storage and displays the current account's current cycle. **Cumulative** shows recorded account totals. Gaps longer than two hours, downward corrections and budget changes are not connected. The dashed budget line follows the selected calendar.

**Daily** automatically tries GitHub's AI-credit billing API for personal, organization-billed and enterprise-billed accounts using the current session. Billing permissions or company policies can prevent access. Pace then uses differences between nearby observations within the same UTC day, without another login or a data-source setting. Reported days take precedence over local observations; local intervals and the ongoing day are marked **Partial**. Missing days stay empty, and differences across midnight, offline gaps, budget changes or corrections are not assigned to a day. Billing reports can arrive late.

Billing queries are limited to the current cycle and cached in memory. Ambiguous billing accounts and unsupported reports use the observed fallback. The current session is not guaranteed to have billing access, and Pace does not request broader permissions or a separate token. See the [personal and organization API requirements](https://docs.github.com/en/rest/billing/usage) and [enterprise requirements](https://docs.github.com/en/enterprise-cloud@latest/rest/billing/usage).

The weekly comparison uses the last seven completed UTC days and the seven before them, independently of the visible range. Both weeks must fit in the current cycle. **Mon–Fri** excludes weekends from both totals. A missing or partial eligible day prevents comparison. When the earlier week totals zero, Pace shows the credit difference without a percentage.

Account observations can reflect usage from other devices. Daily journals are separated by authentication provider, server and account. The chart loads only the current cycle; journals are retained for 90 days. Cleanup runs when the extension starts and at each new UTC day while it remains active, including when signed out. Files that cannot be deleted are retried on the next cleanup. Damaged or unsupported journals are skipped and preserved until they expire; new observations use a new journal if the active file is damaged. Demo data is never saved or sent to billing. Storage errors do not prevent quota refreshes. Neither chart attributes consumption to models or projects.

## Settings

Search for **Copilot Pace** in VS Code Settings, or edit these application-level settings:

| Setting | Default | Options |
| --- | --- | --- |
| `copilotPace.authProvider` | `"auto"` | `"auto"` follows Copilot; `"github"` uses GitHub.com; `"github-enterprise"` uses the configured corporate instance |
| `copilotPace.language` | `"en"` | `"en"` for English; `"es-ES"` for Spanish (Spain) |
| `copilotPace.dayMode` | `"all"` | `"all"` for every day; `"weekdays"` for Monday–Friday |
| `copilotPace.statusMetric` | `"used"` | `"used"`, `"remaining"`, `"remainingCredits"`, `"dailyAllowance"` or `"projection"` |
| `copilotPace.privacyMode` | `false` | Hide account details and absolute credit amounts |
| `copilotPace.notifications.enabled` | `false` | Enable usage notifications |
| `copilotPace.notifications.thresholds` | `[80, 90, 100]` | Unique integer percentages from 1 to 100 |
| `copilotPace.notifications.overPace` | `false` | Include projected exhaustion when notifications are enabled |
| `copilotPace.statusStyle` | `"text"` | `"text"`, `"compact"`, `"bar"` or `"dots"` |
| `copilotPace.chartStyle` | `"line"` | `"line"` or `"columns"` |
| `copilotPace.chartMetric` | `"cumulative"` | `"cumulative"` or `"daily"`; data-source selection is automatic |
| `copilotPace.pollIntervalMinutes` | `15` | Automatic refresh interval, from 5 to 120 minutes |

```json
{
  "copilotPace.language": "en",
  "copilotPace.dayMode": "weekdays",
  "copilotPace.pollIntervalMinutes": 15
}
```

## Privacy

- VS Code's built-in GitHub authentication provider handles sign-in. Copilot Pace requests `read:user` and uses the token in memory to query quota and, when available, daily billing.
- Copilot Pace sends those requests over HTTPS to `api.github.com` or `api.<instance>.ghe.com`, using VS Code's proxy and certificate settings.
- The extension does not read workspace files or conversations, send telemetry, or log tokens or complete response bodies.
- If you enable notifications, Pace records which thresholds and projection warnings it has already announced for each cycle under the same hashed account/server key as local history. Privacy mode hides the panel details and keeps these local records.
- Local history stores observation times, credit amounts, known budgets and cycle boundaries under a hashed account/server key. It contains no account labels, credentials, prompts or responses and is not sent by Pace to another service.

## Compatibility

Supports **GitHub.com personal and Business accounts** and **GitHub Enterprise (GHE) accounts** on desktop VS Code for Windows, version 1.120 or later. Enterprise usage queries require a single hosted instance at `https://<instance>.ghe.com`.

Copilot Pace uses an internal GitHub endpoint that may change. Browser-based VS Code is unsupported.

The quota endpoint provides aggregate credits. Daily billing access is optional and depends on the account, session permissions and API availability. Pace does not estimate tokens or provide individual-session or per-model analytics.

### When a value is unavailable

- **No known limit / Quota unavailable:** GitHub has not supplied enough information to display a budget or estimate. The extension does not invent missing values.
- **Calculating pace:** wait until one eligible day has elapsed in the recognized cycle.
- **Out of date:** a refresh failed and the last successful snapshot is still displayed. Check the message, then refresh or reconnect as appropriate.
- **Waiting:** GitHub has rate-limited requests. The extension respects the retry delay before trying again.

## Feedback and development

[Report a bug or request a feature](https://github.com/rublaman/copilot-pace/issues). Include the extension version, VS Code version, operating system and steps to reproduce. Remove account identifiers from screenshots and never include tokens or complete API responses.

For local builds, tests and demo scenarios, see [CONTRIBUTING.md](CONTRIBUTING.md). See the [changelog](CHANGELOG.md) for version history and the [release guide](docs/RELEASING.md) for distribution details.

Licensed under [MIT](LICENSE).
