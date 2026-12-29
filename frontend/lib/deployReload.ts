declare global {
  interface Window {
    /** Reloads to pick up a new deploy. False when it has given up. */
    __reloadForDeploy?: () => boolean;
  }
}

/**
 * A deploy removes the previous version's files, so a page from that version can ask for files
 * that no longer exist. Reloading fetches the new version. This runs inline in <head>, because
 * the missing file may be one of the app's own scripts.
 *
 * Gives up after 3 reloads in 2 minutes, so a file that is really broken can't cause a loop.
 */
export const DEPLOY_RELOAD_SCRIPT = `(function () {
  var KEY = 'geoclass_deploy_reloads', WAITS = [500, 3000, 8000], pending = false, loaded = false;
  window.__reloadForDeploy = function () {
    if (pending) return true;
    if (!navigator.onLine) return false;
    try {
      var now = Date.now();
      var recent = JSON.parse(sessionStorage.getItem(KEY) || '[]').filter(function (t) { return now - t < 120000; });
      if (recent.length >= WAITS.length) return false;
      var wait = WAITS[recent.length];
      sessionStorage.setItem(KEY, JSON.stringify(recent.concat(now)));
      pending = true;
      setTimeout(function () { location.reload(); }, wait);
      return true;
    } catch (e) {
      return false;
    }
  };
  // Only while the page first loads. Later failures reach the error page, which decides.
  window.addEventListener('load', function () { loaded = true; });
  window.addEventListener('error', function (e) {
    var el = e.target, tag = el && el.tagName;
    var url = tag === 'SCRIPT' ? el.src : tag === 'LINK' && el.rel === 'stylesheet' ? el.href : '';
    if (!loaded && url.indexOf('/_next/static/') > -1) window.__reloadForDeploy();
  }, true);
})();`;

export const isMissingFileError = (error: Error) =>
  error.name === 'ChunkLoadError' || /Failed to load chunk|Loading chunk .* failed/.test(error.message);
