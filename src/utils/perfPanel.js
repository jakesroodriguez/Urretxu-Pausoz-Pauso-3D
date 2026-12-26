/**
 * Developer performance HUD. Only mounted when the URL contains `?perf=1`.
 * Reports FPS, frame-time p50/p95 (rolling 240 frames), draw calls, triangles,
 * live GPU geometries/textures/programs and JS heap (Chromium only).
 */
export function isPerfPanelRequested() {
  if (typeof window === 'undefined') return false;
  try {
    return new URLSearchParams(window.location.search).get('perf') === '1';
  } catch {
    return false;
  }
}

export function createPerfPanel(renderer) {
  const SAMPLES = 240;
  const frameTimes = new Float32Array(SAMPLES);
  const sorted = new Float32Array(SAMPLES);
  let writeIdx = 0;
  let filled = 0;
  let lastNow = 0;
  let uiAccum = 0;

  // Accumulate draw stats across all composer passes for one full frame.
  renderer.info.autoReset = false;

  const el = document.createElement('pre');
  el.id = 'perf-panel';
  el.setAttribute('aria-hidden', 'true');
  Object.assign(el.style, {
    position: 'fixed',
    left: '8px',
    bottom: '8px',
    zIndex: '100000',
    margin: '0',
    padding: '8px 10px',
    font: '11px/1.35 ui-monospace, SFMono-Regular, Consolas, monospace',
    color: '#E8F3FF',
    background: 'rgba(10, 16, 26, 0.78)',
    borderRadius: '8px',
    pointerEvents: 'none',
    whiteSpace: 'pre',
  });
  document.body.appendChild(el);

  const stats = {
    fps: 0,
    p50: 0,
    p95: 0,
    calls: 0,
    triangles: 0,
    geometries: 0,
    textures: 0,
    programs: 0,
    heapMb: 0,
  };

  function percentile(p) {
    const n = filled;
    if (n === 0) return 0;
    sorted.set(n === SAMPLES ? frameTimes : frameTimes.subarray(0, n));
    const view = sorted.subarray(0, n);
    view.sort();
    return view[Math.min(n - 1, Math.floor(p * (n - 1)))];
  }

  function updateStatsSnapshot() {
    const info = renderer.info;
    stats.p50 = Math.round(percentile(0.5) * 100) / 100;
    stats.p95 = Math.round(percentile(0.95) * 100) / 100;
    stats.fps = stats.p50 > 0 ? Math.round((1000 / stats.p50) * 10) / 10 : 0;
    stats.calls = info.render.calls;
    stats.triangles = info.render.triangles;
    stats.geometries = info.memory.geometries;
    stats.textures = info.memory.textures;
    stats.programs = info.programs ? info.programs.length : 0;
    const mem = typeof performance !== 'undefined' ? performance.memory : null;
    stats.heapMb = mem ? Math.round((mem.usedJSHeapSize / 1048576) * 10) / 10 : 0;
  }

  function begin(now) {
    if (lastNow > 0) {
      const dt = now - lastNow;
      if (dt > 0 && dt < 1000) {
        frameTimes[writeIdx] = dt;
        writeIdx = (writeIdx + 1) % SAMPLES;
        filled = Math.min(SAMPLES, filled + 1);
        uiAccum += dt;
      }
    }
    lastNow = now;
    renderer.info.reset();
  }

  function end() {
    if (uiAccum < 500) return;
    uiAccum = 0;
    updateStatsSnapshot();
    el.textContent =
      `FPS ${stats.fps.toFixed(0).padStart(3)}  p50 ${stats.p50.toFixed(1)}ms  p95 ${stats.p95.toFixed(1)}ms\n` +
      `draws ${stats.calls}  tris ${(stats.triangles / 1000).toFixed(0)}k\n` +
      `geo ${stats.geometries}  tex ${stats.textures}  prog ${stats.programs}` +
      (stats.heapMb ? `  heap ${stats.heapMb.toFixed(0)}MB` : '');
  }

  function getStats() {
    updateStatsSnapshot();
    return { ...stats };
  }

  function dispose() {
    renderer.info.autoReset = true;
    el.remove();
  }

  return { begin, end, getStats, dispose };
}
