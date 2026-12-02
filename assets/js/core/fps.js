/**
 * Frame-rate limiting shared by the Configurator preview and the OBS Browser Source overlay.
 *
 * Why a separate module:
 *   • `requestAnimationFrame` always ticks at the display refresh rate (60/120/144 Hz),
 *     so the only way to give the streamer a stable, predictable GPU load is to *pace*
 *     the heavy render call inside the loop.
 *   • The pacer is pure math (no WebGL / DOM), so it can be unit-tested headlessly.
 *
 * Rules of the product:
 *   • Default = 60 FPS (native, smooth "standard" look).
 *   • Minimum = 30 FPS — below that the 3D animation stops feeling smooth.
 *   • Values are whole numbers inside [FPS_MIN, FPS_MAX]; anything invalid falls back.
 */

export const FPS_MIN = 30;
export const FPS_MAX = 60;
export const FPS_DEFAULT = 60;

/** Sensible slider stops for the UI (default 60 first). */
export const FPS_PRESETS = [60, 45, 30];

/**
 * Clamps any user/URL/JSON value into the supported 30…60 range.
 * Non-numeric / empty values fall back to `fallback` (default 60).
 */
export function clampFrameRate(value, fallback = FPS_DEFAULT) {
  // `null`, `undefined`, booleans and empty strings are "not set" — not 0 FPS.
  // (Number(null) === 0, which would otherwise silently clamp a cleared field to 30.)
  const isUnset =
    value === null ||
    value === undefined ||
    typeof value === 'boolean' ||
    (typeof value === 'string' && value.trim() === '');
  const n = isUnset ? NaN : Math.round(Number(value));
  if (!Number.isFinite(n)) return fallback;
  return Math.max(FPS_MIN, Math.min(FPS_MAX, n));
}

/**
 * Human label for the UI badge, e.g. `60 FPS` or `45 / 60 FPS`.
 */
export function describeFrameRate(fps) {
  const v = clampFrameRate(fps);
  return v >= FPS_MAX ? `${v} FPS` : `${v} / ${FPS_MAX} FPS`;
}

/**
 * Drift-free frame pacer.
 *
 * `shouldRender(now)` returns `true` when the current rAF timestamp belongs to the
 * target cadence. The schedule advances by exact intervals (instead of resetting from
 * `now`), so the average rate does not drift on displays whose refresh is not an exact
 * multiple of the target:
 *
 *   target 30 @ 60 Hz  → renders every 2nd frame  → 30 FPS
 *   target 60 @ 60 Hz  → renders every frame      → 60 FPS
 *   target 45 @ 60 Hz  → 2/1 alternating pattern  → ≈45 FPS
 *
 * A ¼-interval tolerance absorbs normal vsync jitter so a target equal to the refresh
 * rate (the common 60 Hz OBS case) never silently halves to 30 FPS.
 */
export function createFramePacer(initialFps = FPS_DEFAULT) {
  let targetFps = clampFrameRate(initialFps);
  let interval = 1000 / targetFps;
  let nextDue = 0;
  let primed = false;

  function syncInterval() {
    interval = 1000 / targetFps;
  }

  return {
    get fps() {
      return targetFps;
    },
    get intervalMs() {
      return interval;
    },

    /** Applies a new limit; returns the value actually applied. */
    setFps(value) {
      const next = clampFrameRate(value, targetFps);
      if (next !== targetFps) {
        targetFps = next;
        syncInterval();
        // Re-prime so a change takes effect on the very next frame.
        nextDue = 0;
        primed = false;
      }
      return targetFps;
    },

    /** Call after start()/unpause() so the first frame after a gap is not delayed. */
    reset(now = 0) {
      nextDue = now;
      primed = false;
    },

    /**
     * @param {number} now `performance.now()`-style timestamp in milliseconds.
     * @returns {boolean} whether this frame should be rendered.
     */
    shouldRender(now) {
      if (!Number.isFinite(now)) return true;
      if (!primed) {
        primed = true;
        nextDue = now + interval;
        return true;
      }
      const tolerance = interval * 0.25;
      if (now < nextDue - tolerance) return false;

      nextDue += interval;
      // If we fell more than one interval behind (tab was throttled, heavy hitch),
      // resynchronise instead of rendering a catch-up burst.
      if (nextDue <= now) nextDue = now + interval;
      return true;
    },
  };
}
