(() => {
  if (location.origin !== 'https://direcciones507.com') return;
  const page = location.pathname.match(/^\/(AD507-[A-Z0-9_-]+)\/(?:index\.html)?$/i);
  const marker = [...document.childNodes]
    .filter(node => node.nodeType === Node.COMMENT_NODE)
    .map(node => node.data.trim().match(/^AD507-CUTOVER:([a-f0-9-]{36}):([a-f0-9]{64})$/))
    .find(Boolean);
  if (!page || !marker) return;

  const root = document.documentElement;
  const loading = 'data-historical-card-loading';
  const guarded = document.getElementById('historical-card-loading') !== null;
  if (guarded && !root.hasAttribute(loading)) return;

  const origin = new URL(document.currentScript.src).origin;
  const code = page[1].toUpperCase();
  const frame = document.createElement('iframe');
  frame.title = document.title;
  frame.allow = 'web-share; clipboard-write';
  frame.referrerPolicy = 'no-referrer';
  frame.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;border:0;visibility:hidden';
  frame.src = origin + '/v1/historical-card/' + marker[1] + '/' + marker[2] + '/' + code;

  function receive(event) {
    if (event.origin !== origin || event.source !== frame.contentWindow ||
        event.data !== 'ad507-historical-card-ready:' + code) return;
    if (guarded && !root.hasAttribute(loading)) {
      fallback();
      return;
    }
    clearTimeout(timeout);
    window.removeEventListener('message', receive);
    document.body.replaceChildren(frame);
    document.body.style.overflow = 'hidden';
    frame.style.visibility = 'visible';
    root.removeAttribute(loading);
  }

  function fallback() {
    clearTimeout(timeout);
    window.removeEventListener('message', receive);
    frame.remove();
    root.removeAttribute(loading);
  }

  const timeout = setTimeout(fallback, 8000);
  window.addEventListener('message', receive);
  document.body.append(frame);
})();
