/** ADM Lexos Empodera relay v5.9.6 — ISOLATED world. */
(function() {
  'use strict';
  if (globalThis.__ADM_LEXOS_EMPODERA_CONTENT__) return;
  globalThis.__ADM_LEXOS_EMPODERA_CONTENT__ = true;
  function notifyBackground(message) {
    try { chrome.runtime.sendMessage(message).catch(() => {}); } catch (_) {}
  }
  window.addEventListener('__BA360_EMPODERA_AUTH_HEADERS__', (event) => {
    const detail = event.detail || {};
    if (detail.authorization || detail.token) notifyBackground({
      type: 'EMPODERA_STORE_HEADERS', authorization: detail.authorization || null, token: detail.token || null
    });
  });
  window.addEventListener('__BA360_EMPODERA_AUTH_STATUS__', (event) => {
    const detail = event.detail || {};
    notifyBackground({ type: 'EMPODERA_AUTH_UPDATE', hasAuthorization: !!detail.hasAuthorization, hasToken: !!detail.hasToken });
  });
  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg.type === 'EMPODERA_CHECK_AUTH') {
      let completed = false;
      const finish = (detail) => {
        if (completed) return;
        completed = true;
        clearTimeout(timeout);
        window.removeEventListener('__BA360_EMPODERA_AUTH_HEADERS__', handler);
        // Values stay within the extension channel. ADM receives booleans only.
        sendResponse({ received: true, hasAuth: !!detail.authorization, hasToken: !!detail.token,
          authorization: detail.authorization || null, token: detail.token || null });
      };
      const handler = (event) => finish(event.detail || {});
      const timeout = setTimeout(() => finish({}), 1500);
      window.addEventListener('__BA360_EMPODERA_AUTH_HEADERS__', handler);
      window.dispatchEvent(new CustomEvent('__BA360_EMPODERA_GET_STATUS__'));
      return true;
    }
    if (msg.type === 'EMPODERA_FETCH_REQUEST') {
      let completed = false;
      const finish = (detail) => {
        if (completed) return;
        completed = true;
        clearTimeout(timeout);
        window.removeEventListener('__BA360_EMPODERA_FETCH_RESULT__', handler);
        sendResponse({ ok: detail.ok, status: detail.status, statusText: detail.statusText, text: detail.text });
      };
      const handler = (event) => { if (event.detail?.id === msg.id) finish(event.detail); };
      const timeout = setTimeout(() => finish({ ok: false, status: 0, statusText: 'Timeout', text: 'Request timed out after 90s' }), 90000);
      window.addEventListener('__BA360_EMPODERA_FETCH_RESULT__', handler);
      window.dispatchEvent(new CustomEvent('__BA360_EMPODERA_FETCH__', {
        detail: { id: msg.id, url: msg.url, method: msg.method, headers: msg.headers }
      }));
      return true;
    }
  });
  window.dispatchEvent(new CustomEvent('__BA360_EMPODERA_GET_STATUS__'));
})();
