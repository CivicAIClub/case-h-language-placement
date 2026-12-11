// One shared animation loop for every guide on the page.
//
// It runs on requestAnimationFrame only (no timers), so it does nothing while the tab
// is hidden, and it stops completely when the page reports itself hidden.
const callbacks = new Set();
let frame = null;
export const tickerStats = {frames: 0};

function loop(now) {
  frame = null;
  if (typeof document !== 'undefined' && document.hidden) return;
  tickerStats.frames++;
  for (const callback of callbacks) callback(now);
  wake();
}

function wake() {
  if (frame !== null || !callbacks.size || typeof requestAnimationFrame !== 'function') return;
  if (typeof document !== 'undefined' && document.hidden) return;
  frame = requestAnimationFrame(loop);
}

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { if (frame !== null) cancelAnimationFrame(frame); frame = null; }
    else wake();
  });
}

// Returns a function that removes the callback again.
export function onEveryFrame(callback) {
  callbacks.add(callback);
  wake();
  return () => {
    callbacks.delete(callback);
    if (!callbacks.size && frame !== null) { cancelAnimationFrame(frame); frame = null; }
  };
}
