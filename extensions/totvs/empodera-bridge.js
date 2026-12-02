/** ADM Lexos Empodera Bridge v5.9.10 — MAIN world, document_start. */
(function() {
  'use strict';
  if (window.__BA360_EMPODERA_BRIDGE__) {
    window.dispatchEvent(new CustomEvent('__BA360_EMPODERA_GET_STATUS__'));
    return;
  }
  window.__BA360_EMPODERA_BRIDGE__ = true;
  const state = {
    authorization: null, token: null, tokenSource: null, recentHeaders: [],
    originalFetch: window.fetch,
    originalXHROpen: XMLHttpRequest.prototype.open,
    originalXHRSetRequestHeader: XMLHttpRequest.prototype.setRequestHeader,
    originalXHRSend: XMLHttpRequest.prototype.send
  };
  function sameOriginUrl(value) {
    try { return new URL(String(value || ''), window.location.href).origin === 'https://empodera.totvs.com'; }
    catch (_) { return false; }
  }
  function allowedApiUrl(value) {
    if (!sameOriginUrl(value)) return false;
    const path = new URL(String(value), window.location.href).pathname;
    return path.startsWith('/services/api/') || path.startsWith('/api/');
  }
  function headersToObject(headers) {
    const out = {};
    try { new Headers(headers || {}).forEach((value, name) => { out[name.toLowerCase()] = value; }); } catch (_) {}
    return out;
  }
  function refreshLocalToken() {
    // Empodera keeps its active API token here; never copy it to DOM events/storage of the extension.
    try {
      const raw = window.localStorage.getItem('empoderaToken');
      let stored = raw;
      try { stored = JSON.parse(raw); } catch (_) {}
      const candidate = typeof stored === 'string' ? stored : stored?.token || stored?.access_token || stored?.accessToken;
      const token = typeof candidate === 'string' ? candidate.trim() : '';
      if (token && !/^(null|undefined)$/i.test(token)) {
        state.token = token;
        state.tokenSource = 'localStorage';
      } else if (state.tokenSource === 'localStorage') {
        state.token = null;
        state.tokenSource = null;
      }
    } catch (_) { /* Storage may be disabled; explicit request headers remain supported. */ }
  }
  function authStatus() {
    return {
      version: '5.9.10', hasAuthorization: !!state.authorization, hasToken: !!state.token,
      authSource: state.token ? state.tokenSource : state.authorization ? 'headers' : null,
      headersCount: state.recentHeaders.length
    };
  }
  function updateIndicator() {
    const indicator = document.getElementById('adm-lexos-empodera-indicator');
    if (!indicator) return;
    indicator.textContent = state.authorization || state.token ? 'ADM Lexos: autenticação disponível' : 'ADM Lexos: aguardando autenticação';
  }
  function publishAuth() {
    refreshLocalToken();
    // Diagnostics expose presence/source only, never the credential itself.
    const detail = authStatus();
    window.dispatchEvent(new CustomEvent('__BA360_EMPODERA_AUTH_HEADERS__', { detail }));
    window.dispatchEvent(new CustomEvent('__BA360_EMPODERA_AUTH_STATUS__', { detail }));
    updateIndicator();
  }
  function rememberHeaders(url, headers) {
    if (!sameOriginUrl(url)) return;
    const lower = headersToObject(headers);
    const auth = lower.authorization;
    const token = lower.token || lower['x-token'] || lower['x-access-token'];
    if (auth) state.authorization = auth;
    if (token) { state.token = token; state.tokenSource = 'headers'; }
    state.recentHeaders.unshift({ url: String(url), headers: lower });
    state.recentHeaders = state.recentHeaders.slice(0, 50);
    publishAuth();
  }
  function relevantHeadersFor(url) {
    const target = new URL(url, window.location.href);
    const exact = state.recentHeaders.find(record => new URL(record.url, window.location.href).pathname === target.pathname);
    // Do not reuse arbitrary page/navigation headers for the API.
    return exact?.headers || state.recentHeaders.find(record => allowedApiUrl(record.url))?.headers || {};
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
      if (!allowedApiUrl(req.url)) throw new Error('Consulta fora da API Empodera não permitida.');
      if (String(req.method || 'GET').toUpperCase() !== 'GET') throw new Error('Somente consultas GET são permitidas na bridge Empodera.');
      refreshLocalToken();
      const headers = Object.assign({}, relevantHeadersFor(req.url), headersToObject(req.headers));
      if (state.authorization) headers.authorization = state.authorization;
      if (state.token) headers.token = state.token;
      // Never reuse a stale token from the header history after local logout/rotation.
      else if (headers.token) delete headers.token;
      // Contracts service requires Authorization; the customers API accepts Token only.
      // Always derive it from the current token rather than replaying stale captured credentials.
      const path = new URL(req.url, window.location.href).pathname;
      if (/^\/services\/api\/v1\/contracts(?:\/|$)/.test(path) && state.token) {
        headers.authorization = /^(Bearer|Basic)\s/i.test(state.token) ? state.token : `Bearer ${state.token}`;
      }
      if (!headers.accept) headers.accept = 'application/json, text/plain, */*';
      const response = await state.originalFetch.call(window, req.url, { method: 'GET', headers, credentials: 'include' });
      const text = await response.text();
      window.dispatchEvent(new CustomEvent('__BA360_EMPODERA_FETCH_RESULT__', {
        detail: { id: req.id, ok: response.ok, status: response.status, statusText: response.statusText, text }
      }));
      publishAuth();
    } catch (error) {
      window.dispatchEvent(new CustomEvent('__BA360_EMPODERA_FETCH_RESULT__', {
        detail: { id: req.id, ok: false, status: 0, statusText: 'BridgeError', text: String(error?.message || error) }
      }));
    }
  });
  window.addEventListener('__BA360_EMPODERA_GET_STATUS__', publishAuth);
  window.addEventListener('storage', event => { if (event.key === 'empoderaToken' || event.key === null) publishAuth(); });
  function showIndicator() {
    if (!document.body || document.getElementById('adm-lexos-empodera-indicator')) return;
    const indicator = document.createElement('div');
    indicator.id = 'adm-lexos-empodera-indicator';
    indicator.style.cssText = 'position:fixed;bottom:8px;right:8px;background:#1e40af;color:white;padding:4px 10px;border-radius:4px;font-size:11px;z-index:999999;opacity:0.8;cursor:pointer;';
    indicator.title = 'Extensão ADM Lexos v5.9.10 — presença de credencial; disponibilidade da API é verificada na consulta';
    document.body.appendChild(indicator);
    updateIndicator();
  }
  refreshLocalToken();
  if (document.body) showIndicator();
  else document.addEventListener('DOMContentLoaded', showIndicator, { once: true });
  publishAuth();
  console.log('[ADM Lexos Empodera Bridge] v5.9.10 carregado');
})();
