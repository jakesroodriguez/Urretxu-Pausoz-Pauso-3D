/**
 * Unified mobile device detection heuristic shared across scene, camera, HUD,
 * POI, and touch controls so all subsystems agree on mobile vs desktop budgets.
 */
export function isMobileDevice() {
  if (typeof window === 'undefined') return false;
  const coarse = Boolean(window.matchMedia?.('(pointer: coarse)').matches);
  const narrow = Math.min(window.innerWidth, window.innerHeight) <= 820;
  const touch = typeof navigator !== 'undefined' && (navigator.maxTouchPoints || 0) > 0;
  const ua =
    typeof navigator !== 'undefined' &&
    /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '');
  return coarse || ua || (narrow && touch);
}
