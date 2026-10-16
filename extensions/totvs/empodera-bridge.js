/** ADM Lexos Empodera Bridge v5.9.6 — MAIN world, document_start. */
(function() {
  'use strict';
  if (window.__BA360_EMPODERA_BRIDGE__) {
    window.dispatchEvent(new CustomEvent('__BA360_EMPODERA_GET_STATUS__'));
    return;
  }
  window.__BA360_EMPODERA_BRIDGE__ = true;
  const state = {
    authorization: null, token: null, recentHeaders: [],
    originalFetch: window.fetch,
    originalXHROpen: XMLHttpRequest.prototype.open,
    originalXHRSetRequestHeader: XMLHttpRequest.prototype.setRequestHeader,
    originalXHRSend: XMLHttpRequest.prototype.send
  };
  function allowedUrl(value) {
    try {
      const url = new URL(String(value || ''), window.location.href);
      return url.origin === 'https://empodera.totvs.com' &&
        (url.pathname.startsWith('/services/api/') || url.pathname.startsWith('/api/'));
    } catch (_) { return false; }
  }
  function headersToObject(headers) {
    const out = {};
    try { new Headers(headers || {}).forEach((value, name) => { out[name.toLowerCase()] = value; }); } catch (_) {}
    return out;
  }
  function publishAuth() {
    window.dispatchEvent(new CustomEvent('__BA360_EMPODERA_AUTH_HEADERS__', {
      detail: { authorization: state.authorization, token: state.token }
    }));
    window.dispatchEvent(new CustomEvent('__BA360_EMPODERA_AUTH_STATUS__', {
      detail: { hasAuthorization: !!state.authorization, hasToken: !!state.token, headersCount: state.recentHeaders.length }
    }));
  }
  function rememberHeaders(url, headers) {
    if (!allowedUrl(url)) return;
    const lower = headersToObject(headers);
    const auth = lower.authorization;
    const token = lower.token || lower['x-token'] || lower['x-access-token'];
    if (auth) state.authorization = auth;
    if (token) state.token = token;
    state.recentHeaders.unshift({ url: String(url), headers: lower });
    state.recentHeaders = state.recentHeaders.slice(0, 50);
    if (state.authorization || state.token) publishAuth();
  }
  function relevantHeadersFor(url) {
    const target = new URL(url, window.location.href);
    const exact = state.recentHeaders.find(record => new URL(record.url, window.location.href).pathname === target.pathname);
    return exact?.headers || state.recentHeaders[0]?.headers || {};
  }
  window.fetch = function patchedFetch(input, init) {
    const url = typeof input === 'string' || input instanceof URL ? String(input) : input?.url;
    try {
      const headers = init?.headers !== undefined ? init.headers : input?.headers;
      rememberHeaders(url, headers);
    } catch (_) {}
    return state.originalFetch.apply(this, arguments);
  };
  XMLHttpRequest.prototype.open = function patchedOpen(method, url) {
    this.__ba360_url = url;
    this.__ba360_headers = {};
    return state.originalXHROpen.apply(this, arguments);
  };
  XMLHttpRequest.prototype.setRequestHeader = function patchedSetRequestHeader(name, value) {
    this.__ba360_headers = this.__ba360_headers || {};
    this.__ba360_headers[name] = value;
    return state.originalXHRSetRequestHeader.apply(this, arguments);
  };
  XMLHttpRequest.prototype.send = function patchedSend() {
    try { rememberHeaders(this.__ba360_url, this.__ba360_headers); } catch (_) {}
    return state.originalXHRSend.apply(this, arguments);
  };
  window.addEventListener('__BA360_EMPODERA_FETCH__', async (event) => {
    const req = event.detail || {};
    try {
      if (!allowedUrl(req.url)) throw new Error('Consulta fora da API Empodera não permitida.');
      const headers = Object.assign({}, relevantHeadersFor(req.url), headersToObject(req.headers));
      if (state.authorization) headers.authorization = state.authorization;
      if (state.token) headers.token = state.token;
      if (!headers.accept) headers.accept = 'application/json, text/plain, */*';
      const response = await state.originalFetch.call(window, req.url, {
        method: req.method || 'GET', headers, credentials: 'include'
      });
      const text = await response.text();
      window.dispatchEvent(new CustomEvent('__BA360_EMPODERA_FETCH_RESULT__', {
        detail: { id: req.id, ok: response.ok, status: response.status, statusText: response.statusText, text }
      }));
    } catch (error) {
      window.dispatchEvent(new CustomEvent('__BA360_EMPODERA_FETCH_RESULT__', {
        detail: { id: req.id, ok: false, status: 0, statusText: 'BridgeError', text: String(error?.message || error) }
      }));
    }
  });
  window.addEventListener('__BA360_EMPODERA_GET_STATUS__', publishAuth);
  function showIndicator() {
    if (!document.body || document.getElementById('adm-lexos-empodera-indicator')) return;
    const indicator = document.createElement('div');
    indicator.id = 'adm-lexos-empodera-indicator';
    indicator.style.cssText = 'position:fixed;bottom:8px;right:8px;background:#1e40af;color:white;padding:4px 10px;border-radius:4px;font-size:11px;z-index:999999;opacity:0.8;cursor:pointer;';
    indicator.textContent = 'ADM Lexos conectado';
    indicator.title = 'Extensão ADM Lexos v5.9.6 — captura de autenticação Empodera';
    document.body.appendChild(indicator);
  }
  if (document.body) showIndicator();
  else document.addEventListener('DOMContentLoaded', showIndicator, { once: true });
  console.log('[ADM Lexos Empodera Bridge] v5.9.6 carregado');
})();
