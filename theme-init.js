/**
 * BriefReady — FOUC-prevention theme initializer
 * Runs synchronously in <head> right after <meta name="color-scheme">.
 */
(function () {
  try {
    var stored = localStorage.getItem('color-scheme');
    var meta = document.querySelector('meta[name="color-scheme"]');
    if (meta && (stored === 'light' || stored === 'dark')) {
      meta.content = stored;
    }
  } catch (_) {
    // Ignore storage errors in restricted contexts; CSS falls back to system preference.
  }
})();
