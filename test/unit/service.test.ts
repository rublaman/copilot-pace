import * as assert from 'node:assert/strict';
import { QuotaService } from '../../src/service';
import { boundedFixture, MockSessions, MockTransport } from '../../src/mocks';
import { demoClock } from '../fixtures';
import { SafeError, type HttpResponse, type HttpTransport, type Session, type SessionProvider } from '../../src/transport';
import { createViewModel } from '../../src/view';

const ok = (total = 3900, used = 1950): HttpResponse => ({ status: 200, headers: {}, body: boundedFixture(total, used, demoClock.now()) });
const account = { id: 'account', label: 'Test' };
function setup(transport: HttpTransport, sessions: SessionProvider = new MockSessions('3900-on-track')) {
  let time = Date.parse('2026-10-16T00:00Z');
  const service = new QuotaService({ transport, sessions, dataClock: demoClock, wallClock: { now: () => new Date(time) } }, () => { });
  return { service, advance: (ms: number) => { time += ms; } };
}
describe('Quota service', () => {
  it('ignores refresh requests after disposal without looking up an account', async () => {
    const { service } = setup({ request: async () => assert.fail('Unexpected quota request') },
      { get: async () => assert.fail('Unexpected session lookup') });
    service.dispose();
    await service.refresh();
    await service.refresh(true);
  });

  it('backs off after an unexpected transport exception without exposing its contents', async () => {
    const { service, advance } = setup({ request: async () => { throw new Error('private response body'); } });
    try {
      await service.refresh();
      assert.equal(service.current.failure?.code, 'network');
      assert.doesNotMatch(service.current.failure!.message, /private response body/);
      const firstRetry = service.nextAllowedAt;
      assert.equal(firstRetry, Date.parse('2026-10-16T00:00:30Z'));
      advance(30_000);
      await service.refresh();
      assert.equal(service.nextAllowedAt, firstRetry + 60_000);
    } finally { service.dispose(); }
  });

  it('preserves safe configuration errors, clears old quota and never queries an unrelated host', async () => {
    let invalid = false;
    let requests = 0;
    const { service } = setup({
      request: async () => {
        requests++;
        return ok();
      }
    }, {
      get: async () => {
        if (invalid) throw new SafeError('configuration', 'Safe configuration guidance.');
        return { id: 'session', accessToken: 'synthetic', account };
      }
    });
    await service.refresh();
    assert.ok(service.current.snapshot);
    invalid = true;
    await service.refresh();
    assert.equal(service.current.failure?.code, 'configuration');
    assert.equal(service.current.snapshot, undefined);
    assert.equal(service.nextAllowedAt, 0);
    assert.equal(requests, 1);
    assert.match(createViewModel(service.current, demoClock, 'all', false, '', 0, 'es-ES').message, /GitHub Enterprise/);
  });
  it('deduplicates concurrent requests', async () => {
    let requests = 0;
    let complete!: (response: HttpResponse) => void;
    const { service } = setup({
      request: async () => {
        requests++;
        return new Promise(resolve => { complete = resolve; });
      }
    });
    const first = service.refresh();
    const second = service.refresh();
    assert.equal(first, second);
    await Promise.resolve();
    assert.equal(requests, 1);
    complete(ok());
    await first;
    assert.equal(service.current.phase, 'ready');
  });
  it('resolves the session again after a pending read and deduplicates concurrent rechecks', async () => {
    let complete!: (session: Session | undefined) => void;
    let calls = 0;
    const { service } = setup({ request: async () => ok() }, {
      get: async () => ++calls === 1 ? new Promise(resolve => { complete = resolve; })
        : { id: 'current', accessToken: 'synthetic', account },
    });
    const background = service.refresh();
    const recheck = service.refreshAfterCurrent();
    const anotherRecheck = service.refreshAfterCurrent();
    assert.equal(calls, 1);
    complete(undefined);
    await Promise.all([background, recheck, anotherRecheck]);
    assert.equal(calls, 2);
    assert.equal(service.current.phase, 'ready');
  });
  for (const action of ['reset', 'dispose'] as const) {
    it(`cancels a pending session recheck on ${action}`, async () => {
      let complete!: (session: Session | undefined) => void;
      let calls = 0;
      const { service } = setup({ request: async () => assert.fail('Must not access the network') }, {
        get: async () => {
          calls++;
          return new Promise(resolve => { complete = resolve; });
        },
      });
      const background = service.refresh();
      const recheck = service.refreshAfterCurrent();
      service[action]();
      complete({ id: 'removed', accessToken: 'synthetic', account });
      await Promise.all([background, recheck]);
      assert.equal(calls, 1);
      assert.equal(service.current.account, undefined);
      assert.equal(service.current.snapshot, undefined);
    });
  }
  for (const failure of ['rateLimited', 'timeout'] as const) {
    it(`preserves ${failure} cooldown before rechecking a session`, async () => {
      let complete!: (response: HttpResponse) => void;
      let calls = 0;
      const { service, advance } = setup({ request: async () => {
        if (++calls > 1) return ok();
        const response = await new Promise<HttpResponse>(resolve => { complete = resolve; });
        if (failure === 'timeout') throw new SafeError('timeout', 'Request timed out.');
        return response;
      } });
      const background = service.refresh();
      await Promise.resolve();
      const recheck = service.refreshAfterCurrent();
      complete({ status: 429, headers: { 'retry-after': '120' }, body: undefined });
      await Promise.all([background, recheck]);
      assert.equal(calls, 1);
      assert.equal(service.current.failure?.code, failure);
      advance(failure === 'rateLimited' ? 120_000 : 30_000);
      await service.refreshAfterCurrent();
      assert.equal(calls, 2);
      assert.equal(service.current.phase, 'ready');
    });
  }
  it('queues and deduplicates an explicit connection during silent authentication', async () => {
    let complete!: (session: Session | undefined) => void;
    const calls: boolean[] = [];
    const { service } = setup({ request: async () => ok() }, {
      get: async interactive => {
        calls.push(interactive);
        return interactive ? { id: 'connected', accessToken: 'synthetic', account } : new Promise(resolve => { complete = resolve; });
      }
    });
    const background = service.refresh();
    const connect = service.refresh(true);
    assert.equal(service.refresh(true), connect);
    complete(undefined);
    await Promise.all([background, connect]);
    assert.deepEqual(calls, [false, true]);
    assert.equal(service.current.phase, 'ready');
  });
  it('deduplicates refreshes while an interactive connection is in progress', async () => {
    let complete!: (session: Session | undefined) => void;
    const calls: boolean[] = [];
    const { service } = setup({ request: async () => ok() }, {
      get: async interactive => {
        calls.push(interactive);
        return new Promise(resolve => { complete = resolve; });
      }
    });
    const connect = service.refresh(true);
    assert.equal(service.refresh(true), connect);
    assert.equal(service.refresh(), connect);
    complete({ id: 'connected', accessToken: 'synthetic', account });
    await connect;
    assert.deepEqual(calls, [true]);
    assert.equal(service.current.phase, 'ready');
  });
  it('keeps a queued connection when another background read starts first', async () => {
    let complete!: (session: Session | undefined) => void;
    const calls: boolean[] = [];
    const { service } = setup({ request: async () => ok() }, {
      get: async interactive => {
        calls.push(interactive);
        if (calls.length === 1) return new Promise(resolve => { complete = resolve; });
        return { id: 'session', accessToken: 'synthetic', account };
      }
    });
    const background = service.refresh();
    const nextBackground = background.then(() => service.refresh());
    const connect = service.refresh(true);
    complete(undefined);
    await Promise.all([background, nextBackground, connect]);
    assert.deepEqual(calls, [false, false, true]);
    assert.equal(service.current.phase, 'ready');
  });
  for (const action of ['reset', 'dispose'] as const) {
    it(`cancels a queued connection on ${action}`, async () => {
      let complete!: (session: Session | undefined) => void;
      const calls: boolean[] = [];
      const { service } = setup({ request: async () => assert.fail('Must not access the network') }, {
        get: async interactive => {
          calls.push(interactive);
          return new Promise(resolve => { complete = resolve; });
        }
      });
      const background = service.refresh();
      const connect = service.refresh(true);
      service[action]();
      complete(undefined);
      await Promise.all([background, connect]);
      assert.deepEqual(calls, [false]);
      assert.equal(service.current.snapshot, undefined);
    });
  }
  it('honors a new rate limit before running a queued connection', async () => {
    let complete!: (response: HttpResponse) => void;
    const calls: boolean[] = [];
    const { service } = setup({ request: async () => new Promise(resolve => { complete = resolve; }) }, {
      get: async interactive => {
        calls.push(interactive);
        return { id: 'session', accessToken: 'synthetic', account };
      }
    });
    const background = service.refresh();
    await Promise.resolve();
    const connect = service.refresh(true);
    complete({ status: 429, headers: { 'retry-after': '120' }, body: undefined });
    await Promise.all([background, connect]);
    assert.deepEqual(calls, [false]);
    assert.equal(service.current.failure?.code, 'rateLimited');
  });
  it('discards a late response after cancelling and clearing the session', async () => {
    let complete!: (response: HttpResponse) => void;
    let signal!: AbortSignal;
    const { service } = setup({
      request: async (_token, received) => {
        signal = received;
        return new Promise(resolve => { complete = resolve; });
      }
    });
    const pending = service.refresh();
    await Promise.resolve();
    service.reset();
    assert.equal(signal.aborted, true);
    complete(ok());
    await pending;
    assert.equal(service.current.snapshot, undefined);
    assert.equal(service.current.phase, 'loading');
    assert.equal(service.current.account, undefined);
  });
  it('does not publish after disposal', async () => {
    let complete!: (response: HttpResponse) => void;
    const { service } = setup({ request: async () => new Promise(resolve => { complete = resolve; }) });
    const pending = service.refresh();
    await Promise.resolve();
    service.dispose();
    complete(ok());
    await pending;
    assert.equal(service.current.snapshot, undefined);
  });
  it('does not call the transport when disconnected', async () => {
    const { service } = setup({ request: async () => assert.fail('Must not access the network') }, new MockSessions('disconnected'));
    await service.refresh();
    assert.equal(service.current.phase, 'disconnected');
  });
  it('authenticates silently except on explicit connection', async () => {
    const calls: boolean[] = [];
    const { service } = setup(new MockTransport('3900-on-track'), {
      get: async interactive => {
        calls.push(interactive);
        return undefined;
      }
    });
    await service.refresh();
    await service.refresh(true);
    assert.deepEqual(calls, [false, true]);
  });
  it('does not expose raw authentication errors', async () => {
    const { service } = setup(new MockTransport('3900-on-track'), { get: async () => { throw new Error('secret-token'); } });
    await service.refresh();
    assert.equal(service.current.failure?.code, 'auth');
    assert.ok(!JSON.stringify(service.current).includes('secret-token'));
  });
  it('reauthenticates after a 401 only on explicit connection and survives a cancelled login', async () => {
    const calls: Array<[boolean, boolean | undefined]> = [];
    let interactiveAttempts = 0;
    const { service } = setup({
      request: async token => token === 'renewed'
        ? ok() : { status: 401, headers: {}, body: undefined }
    }, {
      get: async (interactive, forceNewSession) => {
        calls.push([interactive, forceNewSession]);
        if (interactive && ++interactiveAttempts === 1) throw new Error('Login cancelled');
        return { id: 'session', accessToken: interactive ? 'renewed' : 'expired', account };
      },
    });
    await service.refresh();
    await service.refresh();
    assert.equal(service.current.failure?.code, 'unauthorized');
    assert.deepEqual(service.current.account, account);
    await service.refresh(true);
    assert.equal(service.current.failure?.code, 'auth');
    assert.deepEqual(service.current.account, account);
    await service.refresh(true);
    assert.equal(service.current.phase, 'ready');
    assert.deepEqual(service.current.account, account);
    assert.ok(!JSON.stringify(service.current).includes('accessToken'));
    await service.refresh(true);
    assert.deepEqual(calls, [[false, false], [false, false], [true, true], [true, true], [true, false]]);
  });
  for (const [status, code] of [[401, 'unauthorized'], [403, 'forbidden'], [500, 'server']] as const) {
    it(`classifies HTTP ${status} without treating the response as quota`, async () => {
      const { service } = setup({ request: async () => ({ status, headers: {}, body: ok().body }) });
      await service.refresh();
      assert.equal(service.current.failure?.code, code);
      assert.equal(service.current.snapshot, undefined);
    });
  }
  it('respects Retry-After even on manual refresh', async () => {
    let calls = 0;
    const { service, advance } = setup({
      request: async () => {
        calls++;
        return { status: 429, headers: { 'retry-after': '120' }, body: undefined };
      }
    });
    await service.refresh();
    await service.refresh(true);
    assert.equal(calls, 1);
    advance(120000);
    await service.refresh();
    assert.equal(calls, 2);
  });
  it('blocks again when the first permitted retry returns a second rate limit', async () => {
    let calls = 0;
    const { service, advance } = setup({
      request: async () => {
        calls++;
        if (calls > 2) return ok();
        return { status: 429, headers: { 'retry-after': String(calls * 60) }, body: undefined };
      },
    });
    await service.refresh();
    const first = service.nextAllowedAt;
    advance(60000);
    await service.refresh();
    assert.equal(service.nextAllowedAt, first + 120000);
    advance(119999);
    await service.refresh(true);
    assert.equal(calls, 2);
    advance(1);
    await service.refresh();
    assert.equal(service.current.phase, 'ready');
    assert.equal(calls, 3);
  });
  it('respects X-RateLimit-Reset and date-based Retry-After', async () => {
    for (const headers of [{ 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(Date.parse('2026-10-16T00:02Z') / 1000) }, { 'retry-after': 'Fri, 16 Oct 2026 00:02:00 GMT' }]) {
      const { service } = setup({ request: async () => ({ status: 403, headers, body: undefined }) });
      await service.refresh();
      assert.equal(service.nextAllowedAt, Date.parse('2026-10-16T00:02Z'));
    }
  });
  it('preserves stale data on transient failure and recovers', async () => {
    let attempt = 0;
    const { service, advance } = setup({
      request: async () => {
        if (++attempt === 2) throw new SafeError('timeout', 'Timeout');
        return ok(3900, attempt === 1 ? 1950 : 2000);
      }
    });
    await service.refresh();
    await service.refresh();
    assert.equal(service.current.phase, 'error');
    assert.equal(service.current.snapshot?.kind, 'bounded');
    await service.refresh();
    assert.equal(attempt, 2);
    advance(30000);
    await service.refresh();
    assert.equal(service.current.phase, 'ready');
    const snapshot = service.current.snapshot;
    if (snapshot?.kind !== 'bounded') return assert.fail();
    assert.equal(snapshot.used, 2000);
    assert.equal(service.nextAllowedAt, 0);
  });
  it('keeps reported daily totals through a transient failure and clears them after authorization loss', async () => {
    let now = demoClock.now().getTime();
    let status = 200;
    const dailyUsage = [{ day: Date.UTC(2026, 9, 12), used: 50, partial: false }];
    const service = new QuotaService({
      sessions: new MockSessions('3900-on-track'), dataClock: demoClock, wallClock: { now: () => new Date(now) },
      dailyUsage: { nextAllowedAt: 0, reset() {}, read: async () => dailyUsage },
      transport: { request: async () => ({ ...ok(), status }) },
    }, () => {});
    try {
      await service.refresh();
      assert.deepEqual(service.current.dailyUsage, dailyUsage);
      status = 503;
      await service.refresh();
      assert.equal(service.current.phase, 'error');
      assert.deepEqual(service.current.dailyUsage, dailyUsage);
      now = service.nextAllowedAt;
      status = 401;
      await service.refresh();
      assert.equal(service.current.dailyUsage, undefined);
      assert.equal(service.current.snapshot, undefined);
    } finally {
      service.dispose();
    }
  });
  it('clears previous data when session identity changes', async () => {
    let id = 'first';
    let attempt = 0;
    const { service } = setup({
      request: async () => {
        if (++attempt === 2) throw new SafeError('network', 'Offline');
        return ok();
      }
    }, { get: async () => ({ id, accessToken: 'synthetic', account }) });
    await service.refresh();
    id = 'second';
    await service.refresh();
    assert.equal(service.current.snapshot, undefined);
  });
  for (const sameSession of [false, true]) {
    it(`clears old quota while switching accounts with ${sameSession ? 'the same' : 'a new'} session id`, async () => {
      let selected = account;
      let complete!: (response: HttpResponse) => void;
      let requests = 0;
      const { service } = setup({ request: async () => ++requests === 1 ? ok() : new Promise(resolve => { complete = resolve; }) }, {
        get: async () => ({ id: sameSession ? 'session' : selected.id, accessToken: 'synthetic', account: selected }),
      });
      await service.refresh();
      assert.deepEqual(service.current.account, account);
      selected = { id: 'other-account', label: 'Other' };
      const switching = service.refresh(true);
      await Promise.resolve();
      assert.equal(service.current.phase, 'loading');
      assert.deepEqual(service.current.account, selected);
      assert.equal(Object.hasOwn(service.current, 'snapshot'), false);
      assert.equal(service.current.updatedAt, undefined);
      complete(ok(10000, 4000));
      await switching;
      assert.deepEqual(service.current.account, selected);
      assert.equal(service.current.snapshot?.kind === 'bounded' && service.current.snapshot.used, 4000);
    });
  }
  it('clears the account on disconnect and reset', async () => {
    let connected = true;
    const { service } = setup(new MockTransport('3900-on-track'), {
      get: async () => connected ? { id: 'session', accessToken: 'synthetic', account } : undefined,
    });
    await service.refresh();
    connected = false;
    await service.refresh();
    assert.equal(service.current.phase, 'disconnected');
    assert.equal(service.current.account, undefined);
    assert.equal(service.current.snapshot, undefined);
    connected = true;
    await service.refresh();
    service.reset();
    assert.equal(service.current.account, undefined);
    assert.equal(service.current.snapshot, undefined);
  });
  it('clears previous data when GitHub rejects authorization', async () => {
    let attempt = 0;
    const { service } = setup({ request: async () => ++attempt === 1 ? ok() : { status: 401, headers: {}, body: undefined } });
    await service.refresh();
    await service.refresh();
    assert.equal(service.current.snapshot, undefined);
  });
  it('replaces the budget without accumulating usage', async () => {
    let total = 3900;
    const { service } = setup({ request: async () => ok(total) });
    await service.refresh();
    total = 10000;
    await service.refresh();
    const snapshot = service.current.snapshot;
    if (snapshot?.kind !== 'bounded') return assert.fail();
    assert.equal(snapshot.used, 1950);
    assert.equal(snapshot.usedPercent, 19.5);
  });
});
