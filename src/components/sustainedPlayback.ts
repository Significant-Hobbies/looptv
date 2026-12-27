// At most one outcome per document. Never transmit the selection or force a flush.
let reported = false;
const windowMs = 30_000;

function allowed() {
  try {
    const params = new URLSearchParams(window.location.search);
    return (
      window === window.top &&
      navigator.doNotTrack !== '1' &&
      !(navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl &&
      window.appHealth?.isIgnored?.() === false &&
      typeof window.appHealth.trackOnNextBatch === 'function' &&
      !params.getAll('fleet_qa').includes('1') &&
      !params.getAll('fleet_internal').includes('1')
    );
  } catch {
    return false;
  }
}

interface Media {
  getCurrentTime(): number;
  getPlayerState(): number;
  getVideoData(): { video_id?: string };
}

function position(player: Media, selection: string) {
  try {
    if (
      !selection ||
      document.visibilityState !== 'visible' ||
      player.getPlayerState() !== window.YT.PlayerState.PLAYING ||
      player.getVideoData()?.video_id !== selection
    )
      return null;
    const time = player.getCurrentTime();
    return Number.isFinite(time) && time >= 0 ? time : null;
  } catch {
    return null;
  }
}

export function sustainedPlayback() {
  let cleanup: (() => void) | undefined;

  function stop() {
    cleanup?.();
    cleanup = undefined;
  }

  function start(player: Media, selection: string) {
    if (reported || cleanup || !allowed()) return;

    let timer: ReturnType<typeof setTimeout> | undefined;
    function observe() {
      clearTimeout(timer);
      const from = position(player, selection);
      if (from === null) {
        if (document.visibilityState === 'visible') stop();
        return;
      }
      timer = setTimeout(() => {
        stop();
        const to = position(player, selection);
        // Allow quarter-speed playback, with a small margin for iframe timing.
        if (reported || to === null || to - from < 7) return;
        reported = true;
        try {
          // Older SDKs lack the no-extra-request contract. Never fall back to track().
          if (allowed()) window.appHealth?.trackOnNextBatch?.('looptv.playback.sustained_30s');
        } catch {
          // Optional measurement must not disturb the player.
        }
      }, windowMs);
    }
    document.addEventListener('visibilitychange', observe);
    cleanup = () => {
      document.removeEventListener('visibilitychange', observe);
      clearTimeout(timer);
    };
    observe();
  }

  return { start, stop };
}
