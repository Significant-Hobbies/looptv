import { afterEach, expect, it, vi } from 'vitest';

async function setup() {
  vi.resetModules();
  vi.useFakeTimers();
  const track = vi.fn().mockReturnValue(true);
  const immediate = vi.fn();
  const isIgnored = vi.fn(() => false);
  const flush = vi.fn();
  const doc = Object.assign(new EventTarget(), { visibilityState: 'visible' });
  vi.stubGlobal('document', doc);
  vi.stubGlobal('navigator', { doNotTrack: '0' });
  vi.stubGlobal('window', {
    location: { search: '' },
    YT: { PlayerState: { PLAYING: 1 } },
    appHealth: { trackOnNextBatch: track, track: immediate, flush, isIgnored },
  });
  Object.assign(window, { top: window });
  const state = { time: 0, id: 'fixture', status: 1 };
  const player = {
    getCurrentTime: () => state.time,
    getVideoData: () => ({ video_id: state.id }),
    getPlayerState: () => state.status,
  };
  const { sustainedPlayback } = await import('../sustainedPlayback');
  const measurement = sustainedPlayback();
  const play = () => measurement.start(player, 'fixture');
  return {
    immediate,
    isIgnored,
    state,
    player,
    doc,
    track,
    flush,
    play,
    stop: measurement.stop,
    sustainedPlayback,
  };
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('queues one fixed outcome per document without a forced request or recurring timer', async () => {
  const { play, player, state, track, immediate, flush, sustainedPlayback } = await setup();
  play();
  vi.advanceTimersByTime(29_999);
  play();
  expect(track).not.toHaveBeenCalled();
  expect(vi.getTimerCount()).toBe(1);
  state.time = 30;
  vi.advanceTimersByTime(1);
  sustainedPlayback().start(player, 'fixture');
  vi.advanceTimersByTime(60_000);
  expect(track.mock.calls).toEqual([['looptv.playback.sustained_30s']]);
  expect(immediate).not.toHaveBeenCalled();
  expect(flush).not.toHaveBeenCalled();
  expect(vi.getTimerCount()).toBe(0);
});

it.each([
  { time: 0, id: 'fixture', status: 1 },
  { time: 30, id: 'other', status: 1 },
  { time: 30, id: 'fixture', status: 2 },
  { time: Number.NaN, id: 'fixture', status: 1 },
])('rejects a stalled, stale or inactive player %j', async (end) => {
  const { play, state, track } = await setup();
  play();
  Object.assign(state, end);
  vi.advanceTimersByTime(30_000);
  expect(track).not.toHaveBeenCalled();
  expect(vi.getTimerCount()).toBe(0);
});

it('discards hidden time and cancels on teardown', async () => {
  const { play, doc, state, track, stop } = await setup();
  play();
  vi.advanceTimersByTime(20_000);
  doc.visibilityState = 'hidden';
  doc.dispatchEvent(new Event('visibilitychange'));
  state.time = 60;
  vi.advanceTimersByTime(40_000);
  doc.visibilityState = 'visible';
  doc.dispatchEvent(new Event('visibilitychange'));
  state.time += 20;
  vi.advanceTimersByTime(20_000);
  stop();
  doc.dispatchEvent(new Event('visibilitychange'));
  vi.advanceTimersByTime(60_000);
  expect(track).not.toHaveBeenCalled();
  expect(vi.getTimerCount()).toBe(0);
});

it('does not throw or retry on tracker failure', async () => {
  const { play, state, track } = await setup();
  track.mockImplementation(() => {
    throw new Error('blocked');
  });
  play();
  state.time = 30;
  vi.advanceTimersByTime(30_000);
  play();
  expect(track).toHaveBeenCalledOnce();
  expect(vi.getTimerCount()).toBe(0);
});

it.each(['dnt', 'gpc', 'qa', 'internal', 'ignore', 'opt-out after playback', 'old SDK'])(
  'skips the outcome for %s',
  async (mode) => {
    const { play, state, track, immediate, flush, isIgnored } = await setup();
    if (mode === 'dnt') vi.stubGlobal('navigator', { doNotTrack: '1' });
    if (mode === 'gpc') vi.stubGlobal('navigator', { globalPrivacyControl: true });
    if (mode === 'ignore') isIgnored.mockReturnValue(true);
    if (mode === 'old SDK') delete window.appHealth?.trackOnNextBatch;
    window.location.search = `?fleet_${mode}=1`;
    play();
    state.time = 30;
    if (mode === 'opt-out after playback') isIgnored.mockReturnValue(true);
    vi.advanceTimersByTime(30_000);
    expect(track).not.toHaveBeenCalled();
    expect(immediate).not.toHaveBeenCalled();
    expect(flush).not.toHaveBeenCalled();
  }
);

it('drops a declined outcome without starting a batch or retrying', async () => {
  const { play, state, track, immediate, flush } = await setup();
  track.mockReturnValue(false);
  play();
  state.time = 30;
  vi.advanceTimersByTime(30_000);
  play();
  expect(track).toHaveBeenCalledOnce();
  expect(immediate).not.toHaveBeenCalled();
  expect(flush).not.toHaveBeenCalled();
  expect(vi.getTimerCount()).toBe(0);
});
