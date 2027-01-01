import { randomUUID } from 'node:crypto';
import { link, mkdir, readFile, readdir, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { calculatePace, type DayMode } from './domain';
import type { ServiceState } from './service';

export type Alert = number | 'overPace';

export function usageAlerts(state: ServiceState, now: Date, mode: DayMode, demo: boolean,
  settings: { enabled: boolean; thresholds: unknown; overPace: boolean }): Alert[] {
  const snapshot = state.snapshot;
  if (!settings.enabled || demo || !state.account || state.phase !== 'ready' || state.failure ||
      snapshot?.kind !== 'bounded' || !snapshot.cycle || snapshot.asOf > now.getTime() ||
      now.getTime() >= snapshot.cycle.end) return [];
  const pace = calculatePace(snapshot, new Date(snapshot.asOf), mode);
  if (pace.kind !== 'available') return [];
  const thresholds: unknown[] = Array.isArray(settings.thresholds) ? settings.thresholds : [];
  const valid = thresholds.filter((value): value is number =>
    typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 100 && value <= snapshot.usedPercent);
  const alerts: Alert[] = [...new Set(valid)].sort((a, b) => a - b);
  if (settings.overPace && pace.label === 'Over pace' && snapshot.used < snapshot.total) alerts.push('overPace');
  return alerts;
}

// Each revision records the entire set. Exclusive creation gives one window the
// right to display a batch without leaving a lock behind if the host exits.
export async function claimAlerts(storage: string, identity: string, cycleStart: number, alerts: Alert[]): Promise<Alert[]> {
  const directory = join(storage, 'alerts', identity, String(cycleStart));
  await mkdir(directory, { recursive: true });
  const files = await readdir(directory);
  let revision = Math.max(0, ...files.filter(name => /^\d+$/.test(name)).map(Number));
  // A competing window can publish a different subset. Recheck its revision
  // before giving up on thresholds that only this window saw.
  while (Number.isSafeInteger(revision) && revision < Number.MAX_SAFE_INTEGER) {
    const previous = revision ? (await readFile(join(directory, String(revision)), 'utf8')).split(',') : [];
    const pending = alerts.filter(alert => !previous.includes(String(alert)));
    if (!pending.length) return [];
    const temporary = join(directory, randomUUID());
    await writeFile(temporary, [...previous, ...pending].join(','), { flag: 'wx' });
    try {
      await link(temporary, join(directory, String(revision + 1)));
      return pending;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      revision++;
    } finally {
      await unlink(temporary);
    }
  }
  return [];
}
