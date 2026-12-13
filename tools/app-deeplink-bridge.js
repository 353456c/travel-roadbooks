// 内嵌到 script#app-deeplink-bridge。保留网页链接，用户点击后再唤起。
(() => {
  const ua = navigator.userAgent || '';
  const ios = /iPhone|iPad|iPod/i.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (!ios && !/Android/i.test(ua)) return;
  const enc = encodeURIComponent;
  let cleanup;

  function launch(app, web) {
    if (cleanup) cleanup();
    let timer;
    function leave() {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', changed);
      window.removeEventListener('pagehide', leave);
    }
    function changed() { if (document.hidden) leave(); }
    cleanup = leave;
    document.addEventListener('visibilitychange', changed);
    window.addEventListener('pagehide', leave);
    timer = setTimeout(() => {
      leave();
      if (!document.hidden) location.assign(web);
    }, 2800);
    try { location.assign(app); } catch (_) { leave(); location.assign(web); }
  }

  function scheme(a, url) {
    const q = url.searchParams;
    if (url.origin === 'https://m.ctrip.com' && a.dataset.appUrl) {
      const full = 'ctrip://wireless/h5?type=5&url=' + enc(url.href);
      return a.dataset.appUrl === full ? full : '';
    }
    if (url.origin !== 'https://uri.amap.com') return '';
    if (url.pathname === '/search' && q.get('keyword')) {
      const kw = enc(q.get('keyword'));
      return (ios ? 'iosamap' : 'androidamap') + '://poi?sourceApplication=roadbook&' +
        (ios ? 'name=' + kw + '&' : '') + 'keywords=' + kw + '&dev=0';
    }
    if (url.pathname !== '/navigation' || q.get('mode') !== 'car' ||
        q.has('via') || q.has('waypoints') || q.has('viaPoints')) return '';
    const [lon, lat, ...names] = (q.get('to') || '').split(',');
    if (!lon || !lat || ![lon, lat].every(n => /^-?\d+(\.\d+)?$/.test(n)) ||
        Math.abs(Number(lon)) > 180 || Math.abs(Number(lat)) > 90) return '';
    return (ios ? 'iosamap://path' : 'androidamap://route/plan/') +
      '?sourceApplication=roadbook&dlat=' + enc(lat) + '&dlon=' + enc(lon) +
      '&dname=' + enc(names.join(',') || '目的地') + '&dev=0&t=0';
  }

  document.addEventListener('click', event => {
    const a = event.target.closest && event.target.closest('a[href]');
    if (!a || a.hasAttribute('data-web-only') || event.defaultPrevented ||
        event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button) return;
    const url = new URL(a.href);
    const app = scheme(a, url);
    if (!app) return;
    event.preventDefault();
    if (a.dataset.copyName && navigator.clipboard) {
      try { navigator.clipboard.writeText(a.dataset.copyName).catch(() => {}); } catch (_) {}
    }
    const web = new URL(url.href);
    if (web.origin === 'https://uri.amap.com') web.searchParams.set('callnative', '0');
    launch(app, web.href);
  });
})();
