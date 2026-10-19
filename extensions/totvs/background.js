/**
 * ADM Lexos — TOTVS Extension Background (v5.9.8)
 *
 * v5.6.3 CHANGES:
 * - Fix: Contatos job agora usa endpoints corretos (/api/contatos-extension/*)
 *   em vez de /api/clientes-extension/* para create-job e complete-job
 * - Fix: sendContatosBatch agora envia jobId no body do receive-batch,
 *   permitindo que o servidor atualize os contadores de progresso
 * 
 * v5.6.2 CHANGES:
 * - Tag 'Importado RPS': registros importados via fallback agora enviam source: 'rps'
 *
 * v5.6.1 CHANGES:
 * - Inconsistência "Cliente não localizado": quando createCustomerSession retorna HTTP 500
 *   (cliente não encontrado no portal TOTVS), reporta ao servidor como inconsistência.
 * - Auto-resolve: se o cliente é encontrado com sucesso em uma importação futura,
 *   a inconsistência é automaticamente resolvida.
 *
 * v5.6 CHANGES:
 * - Guia de Atendimento: após fallback NF Consulta, busca a Guia de Atendimento
 *   para cada RPS para extrair o breakdown de itens (descrição, qtde, preço, valor).
 * - Match automático com tabela de planos: envia descrições ao servidor que faz
 *   match fuzzy com descricao_produto da tabela de planos, retornando codigo_produto.
 * - Registros individuais por produto: em vez de 1 registro genérico por parcela,
 *   gera 1 registro por item da Guia × parcela, com produto e valores corretos.
 *
 * v5.5 CHANGES:
 * - Fallback automático NF Consulta: quando generateBillingReportPlatDig falha para um
 *   cliente (todas as tentativas), a extensão automaticamente tenta o caminho alternativo
 *   via nextPayment + pendingInvoiceDetail para extrair dados de faturamento com valores.
 *   Filtra parcelas pelo período solicitado (dateFrom/dateTo) e mapeia para o mesmo
 *   formato de registros do SpreadsheetML.
 *
 * v5.4 CHANGES:
 * - Fix HTTP 500 com body válido: TOTVS retorna status 500 com Content-Length mismatch
 *   mas body contém XLS válido. Agora lê o body em respostas 500 e trata como sucesso
 *   se body > 1000 chars e contém <?xml ou <Workbook ou content-type octet-stream
 * - Fix contador "5/4": retry pass agora envia flag isRetry=true ao servidor,
 *   que não incrementa processed_clients novamente (evita ultrapassar totalClients)
 *
 * v5.3 CHANGES:
 * - Fetch timeout explícito de 60s (AbortController) — evita "Failed to fetch" indefinido
 * - Backoff agressivo: 5s, 15s, 30s, 45s, 60s entre tentativas (era 2s, 4s, 6s)
 * - Máximo de 5 tentativas por cliente (era 3)
 * - Concorrência reduzida: 2 simultâneos (era 3), max 3 (era 5)
 * - Delay entre batches: 1.5s mínimo 800ms (era 400ms/200ms)
 * - Pausa de 500ms entre criação de sessão e download
 * - Retry pass: espera 15s antes de começar, 3s entre clientes
 * - Logs detalhados de cada tentativa com tempo de backoff
 *
 * v8.1 CHANGES:
 * - Opção useFallback: quando false, pula o fallback NF Consulta (mais rápido para muitos clientes)
 *
 * v8.0 CHANGES:
 * - Persistent state via chrome.storage.local (survives SW restart)
 * - Auto-resume on Service Worker wake-up
 * - chrome.alarms for reliable keep-alive (replaces setInterval)
 * - Faturamento + Contratos concurrent processing
 */

// ========== Constants ==========
const API_BASE = 'https://suporte.totvs.com';
const SESSION_PATH = '/customer-portal-wdgt-self-service-business/api/rest/cstmenu/createCustomerSession';
const DOWNLOAD_PATH = '/customer-portal-wdgt-self-service-business/api/rest/cst/generateBillingReportPlatDig';
const EMPODERA_API_BASE = 'https://empodera.totvs.com/services/api/v1/contracts';
const TERMOS_BUSCA = ['lexos', 'mktp'];

// NF Consulta fallback endpoints
const NF_NEXT_PAYMENT_PATH = '/customer-portal-wdgt-self-service-business/api/rest/cst/nextPayment';
const NF_HEADER_PATH = '/customer-portal-wdgt-self-service-business/api/rest/cst/header';
const NF_DETAIL_PATH = '/customer-portal-wdgt-self-service-business/api/rest/cst/pendingInvoiceDetail';

// Mirrors shared/clientCode.ts; tested against the same fixtures for the standalone extension.
function normalizeClientCode(value) {
  if (typeof value !== 'string' && typeof value !== 'number') return '';
  const code = String(value).trim().toUpperCase();
  return ['', '(VAZIO)', 'VAZIO', 'NULL', '(NULL)', 'UNDEFINED', '(UNDEFINED)'].includes(code) ? '' : code;
}
function sanitizeClientCodes(values) {
  return Array.isArray(values) ? [...new Set(values.map(normalizeClientCode).filter(Boolean))] : [];
}

// In-memory volatile state (non-critical, rebuilt on resume)
let empoderaAuthState = { hasAuthorization: false, hasToken: false, authSource: null };
let empoderaTabId = null;
let faturamentoRunning = false;
let contratosRunning = false;
let clientesRunning = false;
let contatosRunning = false;
let faturamentoAbort = false;
let contratosAbort = false;
let clientesAbort = false;
let contatosAbort = false;

// Restore only the tab ID. Credentials remain in the Empodera page, never in this worker's storage.
const empoderaAuthReady = new Promise(resolve => {
  chrome.storage.local.get(['ba360_empodera_tab'], stored => {
    if (!Number.isInteger(empoderaTabId)) empoderaTabId = stored.ba360_empodera_tab ?? null;
    chrome.storage.local.remove(['ba360_empodera_headers'], resolve);
  });
});
let empoderaRecovery = null;

// ========== chrome.alarms keep-alive ==========
chrome.alarms.create('ba360-keepalive', { periodInMinutes: 0.4 }); // every 24s

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name === 'ba360-keepalive') {
    // Check if there's a running job that needs resuming
    const state = await getJobState();
    if (state && state.status === 'running') {
      if (state.type === 'faturamento' && !faturamentoRunning) {
        console.log('[BA360 BG] Resuming faturamento job from alarm');
        resumeFaturamentoJob(state);
      } else if (state.type === 'contratos' && !contratosRunning) {
        console.log('[BA360 BG] Resuming contratos job from alarm');
        resumeContratosJob(state);
      } else if (state.type === 'clientes' && !clientesRunning) {
        console.log('[BA360 BG] Resuming clientes job from alarm');
        resumeClientesJob(state);
      } else if (state.type === 'contatos' && !contatosRunning) {
        console.log('[BA360 BG] Resuming contatos job from alarm');
        resumeContatosJob(state);
      }
    }
  }
});

// ========== Persistent State Helpers ==========
async function getJobState() {
  return new Promise(resolve => {
    chrome.storage.local.get(['ba360_job_state'], (r) => {
      resolve(r.ba360_job_state || null);
    });
  });
}

async function saveJobState(state) {
  return new Promise(resolve => {
    chrome.storage.local.set({ ba360_job_state: state }, resolve);
  });
}

async function clearJobState() {
  return new Promise(resolve => {
    chrome.storage.local.remove(['ba360_job_state'], resolve);
  });
}

function getStoredConfig() {
  return new Promise((resolve) => {
    chrome.storage.local.get(['ba360_token', 'ba360_app_url'], (result) => {
      resolve({ token: result.ba360_token || null, appUrl: result.ba360_app_url || null });
    });
  });
}

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

// ========== Message Handler ==========
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  switch (msg.type) {
    case 'CHECK_TOTVS_SESSION':
      checkTotvsSession().then(sendResponse);
      return true;

    case 'GENERATE_BATCH_WITH_CONFIG':
      console.log('[BA360 BG] GENERATE_BATCH_WITH_CONFIG:', { clients: msg.clients?.length, dateFrom: msg.dateFrom, dateTo: msg.dateTo, useFallback: msg.useFallback });
      faturamentoAbort = false;
      getStoredConfig().then((config) => {
        if (!config || !config.token || !config.appUrl) {
          sendResponse({ success: false, error: 'Token não configurado na extensão. Configure primeiro.' });
          return;
        }
        startFaturamentoJob(msg.clients, msg.dateFrom, msg.dateTo, config.appUrl, config.token, msg.useFallback !== false)
          .then(result => sendResponse(result))
          .catch(err => sendResponse({ success: false, error: err.message }));
      });
      return true;

    case 'GENERATE_BATCH':
      console.log('[BA360 BG] GENERATE_BATCH (legacy):', { clients: msg.clients?.length });
      faturamentoAbort = false;
      startFaturamentoJob(msg.clients, msg.dateFrom, msg.dateTo, msg.appUrl, msg.token)
        .then(result => sendResponse(result))
        .catch(err => sendResponse({ success: false, error: err.message }));
      return true;

    case 'ABORT_GENERATION':
      console.log('[BA360 BG] ABORT faturamento requested');
      faturamentoAbort = true;
      sendResponse({ success: true });
      return false;

    // ========== Contratos (Empodera) Messages ==========
    case 'BA360_START_CONTRATOS':
      console.log('[BA360 BG] START_CONTRATOS:', { clients: msg.clients?.length });
      contratosAbort = false;
      getStoredConfig().then(async (config) => {
        if (!config || !config.token || !config.appUrl) {
          sendResponse({ success: false, error: 'Token não configurado na extensão. Configure primeiro.' });
          return;
        }
        if (!(await recoverEmpoderaAuth()).hasAuth) {
          sendResponse({ success: false, error: 'Autenticação Empodera não capturada. Recarregue a aba Empodera (F5), abra Clientes e clique em Verificar conexão.' });
          return;
        }
        if (!await resolveEmpoderaTabId()) {
          sendResponse({ success: false, error: 'Nenhuma guia válida do Empodera está aberta. Abra o Empodera, aguarde carregar e tente novamente.' });
          return;
        }
        startContratosJob(msg.clients, config.appUrl, config.token)
          .then(result => sendResponse(result))
          .catch(err => sendResponse({ success: false, error: err.message }));
      });
      return true;

    case 'BA360_ABORT_CONTRATOS':
      console.log('[BA360 BG] ABORT_CONTRATOS requested');
      contratosAbort = true;
      sendResponse({ success: true });
      return false;

    // ========== Clientes (Empodera) Messages ==========
    case 'BA360_START_CLIENTES':
      console.log('[BA360 BG] START_CLIENTES');
      clientesAbort = false;
      getStoredConfig().then(async (config) => {
        if (!config || !config.token || !config.appUrl) {
          sendResponse({ success: false, error: 'Token n\u00e3o configurado na extens\u00e3o. Configure primeiro.' });
          return;
        }
        if (!(await recoverEmpoderaAuth()).hasAuth) {
          sendResponse({ success: false, error: 'Autenticação Empodera não capturada. Recarregue a aba Empodera (F5), abra Clientes e clique em Verificar conexão.' });
          return;
        }
        if (!await resolveEmpoderaTabId()) {
          sendResponse({ success: false, error: 'Nenhuma guia válida do Empodera está aberta. Abra o Empodera, aguarde carregar e tente novamente.' });
          return;
        }
        startClientesJob(config.appUrl, config.token)
          .then(result => sendResponse(result))
          .catch(err => sendResponse({ success: false, error: err.message }));
      });
      return true;

    case 'BA360_ABORT_CLIENTES':
      console.log('[BA360 BG] ABORT_CLIENTES requested');
      clientesAbort = true;
      sendResponse({ success: true });
      return false;

    // ========== Contatos (Empodera) Messages ==========
    case 'BA360_START_CONTATOS':
      console.log('[BA360 BG] START_CONTATOS');
      contatosAbort = false;
      getStoredConfig().then(async (config) => {
        if (!config || !config.token || !config.appUrl) {
          sendResponse({ success: false, error: 'Token não configurado na extensão. Configure primeiro.' });
          return;
        }
        if (!(await recoverEmpoderaAuth()).hasAuth) {
          sendResponse({ success: false, error: 'Autenticação Empodera não capturada. Recarregue a aba Empodera (F5), abra Clientes e clique em Verificar conexão.' });
          return;
        }
        if (!await resolveEmpoderaTabId()) {
          sendResponse({ success: false, error: 'Nenhuma guia válida do Empodera está aberta. Abra o Empodera, aguarde carregar e tente novamente.' });
          return;
        }
        startContatosJob(config.appUrl, config.token)
          .then(result => sendResponse(result))
          .catch(err => sendResponse({ success: false, error: err.message }));
      });
      return true;

    case 'BA360_ABORT_CONTATOS':
      console.log('[BA360 BG] ABORT_CONTATOS requested');
      contatosAbort = true;
      sendResponse({ success: true });
      return false;

    case 'BA360_REIMPORT_SINGLE':
      console.log('[BA360 BG] REIMPORT_SINGLE for', msg.codT);
      getStoredConfig().then(async (config) => {
        if (!config || !config.token || !config.appUrl) {
          sendResponse({ success: false, error: 'Token não configurado na extensão.' });
          return;
        }
        if (!(await recoverEmpoderaAuth()).hasAuth) {
          sendResponse({ success: false, error: 'Autenticação Empodera não capturada. Recarregue a aba Empodera (F5), abra Clientes e clique em Verificar conexão.' });
          return;
        }
        try {
          const codT = msg.codT;
          const customerId = msg.customerId || '';
          const customerData = await fetchCustomerContatosData(codT, customerId);
          if (!customerData) {
            sendResponse({ success: false, error: `Nenhum dado encontrado para ${codT}` });
            return;
          }
          // Send directly to receive-batch
          const res = await fetch(`${config.appUrl}/api/contatos-extension/receive-batch`, {
            method: 'POST',
            headers: { 'Authorization': `Bearer ${config.token}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({ customers: [customerData] })
          });
          if (!res.ok) {
            const err = await res.json().catch(() => ({}));
            sendResponse({ success: false, error: err.error || `HTTP ${res.status}` });
            return;
          }
          const result = await res.json();
          console.log(`[BA360 BG] REIMPORT_SINGLE ${codT}: ext=${result.contatosExternos}, int=${result.contatosInternos}, uv=${result.unidadesVenda}`);
          sendResponse({ success: true, ...result });
        } catch (err) {
          sendResponse({ success: false, error: err.message });
        }
      });
      return true;

    case 'BA360_CHECK_EMPODERA_AUTH':
      recoverEmpoderaAuth().then(sendResponse).catch(() => sendResponse({
        hasAuth: false, hasToken: false, error: 'Não foi possível verificar a aba Empodera.'
      }));
      return true;

    case 'EMPODERA_AUTH_UPDATE':
    case 'EMPODERA_STORE_HEADERS':
      if (!isEmpoderaTab(sender?.tab)) { sendResponse({ success: false }); return false; }
      empoderaAuthState = {
        hasAuthorization: msg.hasAuthorization === true,
        hasToken: msg.hasToken === true,
        authSource: msg.authSource === 'localStorage' ? 'localStorage' : msg.authSource === 'headers' ? 'headers' : null
      };
      persistEmpoderaTabId(sender.tab.id).catch(() => {});
      sendResponse({ received: true, success: true });
      return false;

    case 'GENERATE_SINGLE':
      downloadForClient(msg.clientCode, msg.dateFrom, msg.dateTo)
        .then(sendResponse);
      return true;

    case 'GET_STORED_CONFIG':
      chrome.storage.local.get(['ba360_token', 'ba360_app_url'], (result) => {
        sendResponse({ token: result.ba360_token || null, appUrl: result.ba360_app_url || null });
      });
      return true;

    case 'SAVE_CONFIG':
      chrome.storage.local.set({ ba360_token: msg.token, ba360_app_url: msg.appUrl }, () => {
        console.log('[BA360 BG] Config saved, appUrl:', msg.appUrl);
        sendResponse({ success: true });
      });
      return true;

    case 'VALIDATE_TOKEN':
      validateToken(msg.token, msg.appUrl).then(sendResponse);
      return true;

    case 'GET_CURRENT_JOB_ID':
      getJobState().then(state => {
        sendResponse({ jobId: state?.jobId || null });
      });
      return true;

    case 'GET_STATUS':
      getJobState().then(state => {
        sendResponse({
          jobId: state?.jobId || null,
          isRunning: faturamentoRunning || contratosRunning || clientesRunning || contatosRunning,
          abortRequested: faturamentoAbort || contratosAbort || clientesAbort || contatosAbort,
          empoderaAuth: !!(empoderaAuthState.hasAuthorization || empoderaAuthState.hasToken),
        });
      });
      return true;

    default:
      sendResponse({ error: 'Unknown message type' });
      return false;
  }
});

// ========== Startup: check for pending jobs ==========
console.log('[BA360 BG] Service Worker started at', new Date().toISOString());

(async () => {
  await empoderaAuthReady;

  // Check for pending job to resume
  const state = await getJobState();
  if (state && state.status === 'running') {
    console.log(`[BA360 BG] Found pending ${state.type} job, resuming...`, state.jobId);
    if (state.type === 'faturamento') {
      resumeFaturamentoJob(state);
    } else if (state.type === 'contratos') {
      resumeContratosJob(state);
    } else if (state.type === 'clientes') {
      resumeClientesJob(state);
    } else if (state.type === 'contatos') {
      resumeContatosJob(state);
    }
  }
})();

// ========== Empodera Fetch via Content Script ==========
let fetchSeq = 0;

function isEmpoderaTab(tab) {
  return Boolean(tab && Number.isInteger(tab.id) && /^https:\/\/empodera\.totvs\.com(?:\/|$)/i.test(String(tab.url || '')));
}

function getTabById(tabId) {
  return new Promise((resolve) => {
    if (!Number.isInteger(tabId)) {
      resolve(null);
      return;
    }
    chrome.tabs.get(tabId, (tab) => {
      if (chrome.runtime.lastError) {
        resolve(null);
        return;
      }
      resolve(tab || null);
    });
  });
}

function queryEmpoderaTabs() {
  return new Promise((resolve) => {
    chrome.tabs.query({ url: 'https://empodera.totvs.com/*' }, (tabs) => {
      if (chrome.runtime.lastError) {
        console.warn('[BA360 BG] Falha ao localizar guias do Empodera:', chrome.runtime.lastError.message);
        resolve([]);
        return;
      }
      resolve((tabs || []).filter(isEmpoderaTab));
    });
  });
}

async function persistEmpoderaTabId(tabId) {
  empoderaTabId = Number.isInteger(tabId) ? tabId : null;
  await new Promise((resolve) => {
    if (empoderaTabId) chrome.storage.local.set({ ba360_empodera_tab: empoderaTabId }, resolve);
    else chrome.storage.local.remove(['ba360_empodera_tab'], resolve);
  });
}

async function resolveEmpoderaTabId() {
  if (Number.isInteger(empoderaTabId)) {
    const currentTab = await getTabById(empoderaTabId);
    if (isEmpoderaTab(currentTab)) return empoderaTabId;
    console.warn(`[BA360 BG] Guia Empodera armazenada (${empoderaTabId}) não existe mais; procurando outra guia aberta.`);
    await persistEmpoderaTabId(null);
  }

  const tabs = await queryEmpoderaTabs();
  if (tabs.length === 0) return null;
  const selected = tabs
    .slice()
    .sort((left, right) => Number(Boolean(right.active)) - Number(Boolean(left.active)) || Number(right.lastAccessed || 0) - Number(left.lastAccessed || 0))[0];
  await persistEmpoderaTabId(selected.id);
  console.log('[BA360 BG] Guia Empodera recuperada automaticamente:', selected.id);
  return selected.id;
}

chrome.tabs.onRemoved.addListener((tabId) => {
  if (tabId === empoderaTabId) persistEmpoderaTabId(null).catch(() => {});
});

async function reinjectEmpoderaScripts(allowTabRefresh = true) {
  const tabId = await resolveEmpoderaTabId();
  if (!tabId) return false;
  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      files: ['empodera-bridge.js'],
      world: 'MAIN'
    });
    await chrome.scripting.executeScript({
      target: { tabId },
      files: ['empodera-content.js']
    });
    await new Promise(resolve => setTimeout(resolve, 250));
    console.log('[BA360 BG] Scripts do Empodera reinjetados após perda do canal.');
    return true;
  } catch (error) {
    console.warn('[BA360 BG] Falha ao reinjetar scripts do Empodera:', error);
    if (allowTabRefresh && /No tab with id|Invalid tab ID|The tab was closed/i.test(String(error && error.message ? error.message : error))) {
      await persistEmpoderaTabId(null);
      return reinjectEmpoderaScripts(false);
    }
    return false;
  }
}

function requestEmpoderaHeaders(tabId) {
  return new Promise(resolve => {
    let completed = false;
    const finish = value => {
      if (completed) return;
      completed = true;
      clearTimeout(timeout);
      resolve(value);
    };
    const timeout = setTimeout(() => finish(null), 2500);
    try {
      chrome.tabs.sendMessage(tabId, { type: 'EMPODERA_CHECK_AUTH' }, response => {
        if (chrome.runtime.lastError) { finish(null); return; }
        finish(response || null);
      });
    } catch (_) { finish(null); }
  });
}

async function recoverEmpoderaAuth() {
  if (empoderaRecovery) return empoderaRecovery;
  empoderaRecovery = (async () => {
    await empoderaAuthReady;
    const tabId = await resolveEmpoderaTabId();
    if (!tabId) return { hasAuth: false, hasToken: false, hasTab: false,
      error: 'Abra o Empodera no mesmo perfil do Chrome e mantenha a aba aberta.' };
    let response = await requestEmpoderaHeaders(tabId);
    if ((!response || typeof response.hasToken !== 'boolean') && await reinjectEmpoderaScripts()) {
      response = await requestEmpoderaHeaders(empoderaTabId);
    }
    const hasAuthorization = response?.hasAuthorization === true;
    const hasToken = response?.hasToken === true;
    const hasAuth = hasAuthorization || hasToken;
    empoderaAuthState = { hasAuthorization, hasToken,
      authSource: response?.authSource === 'localStorage' ? 'localStorage' : hasAuth ? 'headers' : null };
    return { hasAuth, hasAuthorization, hasToken, hasTab: true,
      authSource: empoderaAuthState.authSource, version: response?.version || null,
      headersCount: Number(response?.headersCount || 0),
      error: hasAuth ? null : 'Sessão Empodera não detectada. Atualize a extensão para v5.9.8, recarregue o Empodera e verifique a conexão.' };
  })();
  try { return await empoderaRecovery; } finally { empoderaRecovery = null; }
}

function empoderaFetch(url, options = {}) {
  return new Promise((resolve, reject) => {
    resolveEmpoderaTabId().then((initialTabId) => {
      if (!initialTabId) {
        reject(new Error('Nenhuma guia válida do Empodera está aberta. Abra o Empodera, aguarde carregar e tente novamente.'));
        return;
      }

      const id = `bg_fetch_${Date.now()}_${fetchSeq++}`;
      const timeout = setTimeout(() => reject(new Error(`Timeout ao consultar ${url}`)), 90000);

      const sendRequest = (tabId, allowReinject = true) => {
        chrome.tabs.sendMessage(tabId, {
          type: 'EMPODERA_FETCH_REQUEST',
          id,
          url,
          method: options.method || 'GET',
          headers: options.headers || {},
        }, async (response) => {
          if (chrome.runtime.lastError) {
            const message = chrome.runtime.lastError.message || '';
            const missingReceiver = /Receiving end does not exist|Could not establish connection|No tab with id|Invalid tab ID|The tab was closed/i.test(message);
            if (allowReinject && missingReceiver && await reinjectEmpoderaScripts()) {
              sendRequest(empoderaTabId, false);
              return;
            }
            clearTimeout(timeout);
            reject(new Error(`Erro ao comunicar com aba Empodera: ${message}`));
            return;
          }
          clearTimeout(timeout);
          if (response) {
            if (!response.ok) {
              reject(new Error(`HTTP ${response.status} em ${url}\n${(response.text || response.statusText || '').slice(0, 500)}`));
            } else {
              resolve(response.text || '');
            }
          } else {
            reject(new Error('Sem resposta da aba Empodera'));
          }
        });
      };
      sendRequest(initialTabId);
    }).catch(reject);
  });
}

async function empoderaFetchJson(url) {
  const text = await empoderaFetch(url, { headers: { Accept: 'application/json, text/plain, */*' } });
  try { return JSON.parse(text); } catch (err) { throw new Error(`Resposta não é JSON em ${url}\n${text.slice(0, 500)}`); }
}

// ========== Contract Extraction Helpers ==========
const ALIASES = {
  codigoCadastroCliente: ['code', 'codigoCadastroCliente', 'codigoCliente', 'customerCode', 'clientCode'],
  numeroContrato: ['contract', 'numeroContrato', 'contractNumber', 'contractCode'],
  codigoAgrupador: ['cod_grouping', 'codGrouping', 'codigoAgrupador'],
  agrupador: ['grouping', 'agrupador', 'groupName'],
  dataAssinaturaItem: ['item_subscription_date', 'subscription_item_date', 'date_subscription_item', 'item_signature_date', 'signature_date_item', 'data_assinatura_item', 'data_assinatura_do_item', 'dataAssinaturaItem', 'dataAssinaturaDoItem', 'subscription_item', 'subscriptionItem', 'signature_date', 'signatureDate'],
  centroCusto: ['cost_center', 'costCenter', 'centroCusto'],
  codigoProduto: ['cod_product', 'codProduct', 'codigoProduto', 'productCode'],
  descricaoProduto: ['product_description', 'productDescription', 'descricaoProduto', 'descriptionProduct', 'description'],
  descricaoGrupoProduto: ['group_description', 'groupDescription', 'descricaoGrupoProduto'],
  numeroProposta: ['proposal', 'numeroProposta', 'proposalNumber'],
  quantidadeItem: ['amount', 'quantidadeItem', 'quantity', 'qtd'],
  valorUnitario: ['unitary_value', 'unitaryValue', 'valorUnitario'],
  valorTotalBrutoContrato: ['total_gross_value', 'totalGrossValue', 'valorTotalBrutoContrato'],
  valorTotalContrato: ['total_contracted_amount', 'totalContractedAmount', 'valorTotalContrato'],
  statusContrato: ['contract_status', 'contractStatus', 'statusContrato', 'status'],
  dataSituacao: ['situation_date', 'situationDate', 'dataSituacao'],
  dataCancelamento: ['cancellation_request_date', 'request_cancellation_date', 'cancellation_date', 'cancellationDate', 'data_do_cancelamento', 'data_cancelamento_solicitacao', 'data_cancelamento', 'dataCancelamento'],
  statusCancelamento: ['cancellation_status', 'status_cancellation', 'status_do_cancelamento', 'status_cancelamento', 'statusCancelamento'],
  periodoAvisoPrevio: ['prior_notice_period', 'notice_period', 'period_notice', 'periodo_aviso_previo', 'periodoAvisoPrevio'],
  inicioAvisoPrevio: ['prior_notice_start_date', 'notice_start_date', 'start_notice_date', 'inicio_aviso_previo', 'data_inicio_aviso_previo', 'inicioAvisoPrevio'],
  fimAvisoPrevio: ['prior_notice_end_date', 'notice_end_date', 'end_notice_date', 'cancellation_competence', 'cancellationCompetence', 'competencia_cancelamento', 'competenciaCancelamento', 'final_do_aviso_previo_cancelamento', 'fim_aviso_previo', 'data_fim_aviso_previo', 'fimAvisoPrevio'],
  tipoBonificacao: ['bonification_types', 'bonification_type', 'bonus_types', 'bonus_type', 'type_bonus', 'tipos_bonificacao', 'tipo_bonificacao', 'tipoBonificacao'],
  inicioBonificacao: ['bonification_start_date', 'bonus_start_date', 'start_bonification', 'start_bonus', 'inicio_bonificacao', 'data_inicio_bonificacao', 'inicioBonificacao'],
  fimBonificacao: ['bonification_end_date', 'bonus_end_date', 'end_bonification', 'end_bonus', 'final_bonificacao', 'fim_bonificacao', 'data_fim_bonificacao', 'fimBonificacao'],
  valorBonificacao: ['bonification_value', 'bonus_value', 'value_bonification', 'value_bonus', 'valor_bonificacao', 'valorBonificacao'],
  tipoFaturamento: ['billing_type', 'type_billing', 'invoice_type', 'tipo_faturamento', 'tipoFaturamento'],
  dataVencimentoItem: ['item_billing_due_date', 'billing_item_due_date', 'item_due_date', 'due_date_item', 'billing_due_date', 'data_vencimento_item', 'data_vencimento_item_faturamento', 'dataVencimentoItem'],
  item: ['item', 'itemNumber', 'item_number']
};

const CAMPOS_CONTRATOS = [
  'codigoCadastroCliente', 'numeroContrato', 'codigoAgrupador', 'agrupador', 'dataAssinaturaItem', 'centroCusto',
  'codigoProduto', 'descricaoProduto', 'descricaoGrupoProduto', 'numeroProposta', 'quantidadeItem', 'valorUnitario',
  'valorTotalBrutoContrato', 'valorTotalContrato', 'statusContrato', 'dataSituacao', 'dataCancelamento',
  'statusCancelamento', 'periodoAvisoPrevio', 'inicioAvisoPrevio', 'fimAvisoPrevio', 'tipoBonificacao', 'inicioBonificacao',
  'fimBonificacao', 'valorBonificacao', 'tipoFaturamento', 'dataVencimentoItem', 'item'
];

function limpar(value) {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') return String(Math.round(value * 100) / 100);
  if (typeof value === 'boolean') return value ? 'Sim' : 'Não';
  if (typeof value === 'object') return '';
  return String(value).replace(/\t/g, ' ').replace(/\r?\n/g, ' ').replace(/\s+/g, ' ').trim();
}

function normalizarTexto(value) {
  return String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
}

function normalizarChave(value) {
  return String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '').trim();
}

function flattenObject(obj, prefix = '', out = {}) {
  if (!obj || typeof obj !== 'object') return out;
  for (const [key, value] of Object.entries(obj)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (value === null || value === undefined) out[path] = '';
    else if (Array.isArray(value)) value.forEach((item, i) => item && typeof item === 'object' ? flattenObject(item, `${path}.${i}`, out) : out[`${path}.${i}`] = item);
    else if (typeof value === 'object') flattenObject(value, path, out);
    else out[path] = value;
  }
  return out;
}

function objetoPareceLinhaContrato(flat) {
  const keys = Object.keys(flat).map(k => k.split('.').pop());
  const temProduto = keys.includes('cod_product') || keys.includes('codProduct') || keys.includes('codigoProduto') || keys.includes('productCode');
  const temDescricao = keys.includes('product_description') || keys.includes('productDescription') || keys.includes('descricaoProduto') || keys.includes('descriptionProduct');
  const temStatus = keys.includes('contract_status') || keys.includes('contractStatus') || keys.includes('statusContrato');
  const temProposta = keys.includes('proposal') || keys.includes('numeroProposta') || keys.includes('proposalNumber');
  const temValor = keys.includes('total_contracted_amount') || keys.includes('total_gross_value') || keys.includes('unitary_value');
  return temProduto && temDescricao && (temStatus || temProposta || temValor);
}

function objetoContemLexosOuMktp(flat) {
  const camposDescricao = new Set([
    'productdescription', 'descricaoproduto', 'descriptionproduct',
    'groupdescription', 'descricaogrupoproduto', 'grouping', 'agrupador'
  ]);
  const texto = normalizarTexto(Object.entries(flat)
    .filter(([key]) => camposDescricao.has(normalizarChave(key.split('.').pop())))
    .map(([, value]) => value)
    .join(' '));
  return TERMOS_BUSCA.some(t => texto.includes(t));
}

function valorPorAliases(flat, aliases) {
  const entries = Object.entries(flat);
  const aliasesNorm = aliases.map(normalizarChave);
  for (const alias of aliasesNorm) {
    for (const [key, value] of entries) {
      const ultimo = key.split('.').pop();
      if (normalizarChave(ultimo) === alias) return value;
    }
  }
  for (const alias of aliasesNorm) {
    for (const [key, value] of entries) {
      const kn = normalizarChave(key);
      if (kn.endsWith(alias) || kn.includes(alias)) return value;
    }
  }
  return '';
}

function formatarData(value) {
  const texto = limpar(value);
  const m = texto.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : texto;
}

function calcularFimAvisoPrevio(inicio, periodo) {
  const inicioTexto = limpar(inicio);
  const meses = parseInt(String(periodo || '').match(/\d+/)?.[0] || '0', 10);
  if (!inicioTexto || !meses) return '';
  let ano;
  let mes;
  let dia = null;
  let match = inicioTexto.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (match) {
    dia = Number(match[1]);
    mes = Number(match[2]);
    ano = Number(match[3]);
  } else {
    match = inicioTexto.match(/^(\d{2})\/(\d{4})$/);
    if (!match) return '';
    mes = Number(match[1]);
    ano = Number(match[2]);
  }
  const fim = new Date(ano, mes - 1 + meses, dia || 1);
  const mm = String(fim.getMonth() + 1).padStart(2, '0');
  return dia
    ? `${String(fim.getDate()).padStart(2, '0')}/${mm}/${fim.getFullYear()}`
    : `${mm}/${fim.getFullYear()}`;
}

function coletarContratos(data) {
  const candidatos = [];
  function walk(node) {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      for (const item of node) {
        if (item && typeof item === 'object' && !Array.isArray(item)) {
          const flat = flattenObject(item);
          if (objetoPareceLinhaContrato(flat) && objetoContemLexosOuMktp(flat)) candidatos.push(item);
        }
        walk(item);
      }
      return;
    }
    for (const v of Object.values(node)) walk(v);
  }
  walk(data);
  return candidatos;
}

function contratoToRow(obj, codigoCliente) {
  const flat = flattenObject(obj);
  const row = {};
  for (const campo of CAMPOS_CONTRATOS) row[campo] = limpar(valorPorAliases(flat, ALIASES[campo] || []));
  if (!row.codigoCadastroCliente) row.codigoCadastroCliente = codigoCliente;
  if (!row.codigoAgrupador) row.codigoAgrupador = limpar(flat.cod_grouping || '');
  if (!row.agrupador) row.agrupador = limpar(flat.grouping || '');
  if (!row.codigoProduto) row.codigoProduto = limpar(flat.cod_product || '');
  if (!row.descricaoProduto) row.descricaoProduto = limpar(flat.product_description || '');
  if (!row.descricaoGrupoProduto) row.descricaoGrupoProduto = limpar(flat.group_description || '');
  if (!row.numeroProposta) row.numeroProposta = limpar(flat.proposal || '');
  if (!row.centroCusto) row.centroCusto = limpar(flat.cost_center || '');
  if (!row.quantidadeItem) row.quantidadeItem = limpar(flat.amount || '');
  if (!row.valorUnitario) row.valorUnitario = limpar(flat.unitary_value || '');
  if (!row.valorTotalBrutoContrato) row.valorTotalBrutoContrato = limpar(flat.total_gross_value || '');
  if (!row.valorTotalContrato) row.valorTotalContrato = limpar(flat.total_contracted_amount || '');
  if (!row.statusContrato) row.statusContrato = limpar(flat.contract_status || '');
  if (!row.dataSituacao) row.dataSituacao = limpar(flat.situation_date || '');
  if (!row.dataCancelamento) row.dataCancelamento = limpar(flat.cancellation_request_date || flat.request_cancellation_date || flat.cancellation_date || flat.data_do_cancelamento || flat.data_cancelamento || '');
  if (!row.statusCancelamento) row.statusCancelamento = limpar(flat.cancellation_status || flat.status_cancellation || flat.status_do_cancelamento || flat.status_cancelamento || '');
  if (!row.periodoAvisoPrevio) row.periodoAvisoPrevio = limpar(flat.prior_notice_period || flat.notice_period || flat.periodo_aviso_previo || '');
  if (!row.inicioAvisoPrevio) row.inicioAvisoPrevio = limpar(flat.prior_notice_start_date || flat.notice_start_date || flat.inicio_aviso_previo || flat.data_inicio_aviso_previo || '');
  if (!row.fimAvisoPrevio) row.fimAvisoPrevio = limpar(flat.prior_notice_end_date || flat.notice_end_date || flat.cancellation_competence || flat.competencia_cancelamento || flat.final_do_aviso_previo_cancelamento || flat.fim_aviso_previo || flat.data_fim_aviso_previo || '');
  if (!row.tipoBonificacao) row.tipoBonificacao = limpar(flat.bonification_types || flat.bonification_type || flat.bonus_type || flat.tipo_bonificacao || '');
  if (!row.inicioBonificacao) row.inicioBonificacao = limpar(flat.bonification_start_date || flat.bonus_start_date || flat.inicio_bonificacao || '');
  if (!row.fimBonificacao) row.fimBonificacao = limpar(flat.bonification_end_date || flat.bonus_end_date || flat.fim_bonificacao || '');
  if (!row.valorBonificacao) row.valorBonificacao = limpar(flat.bonification_value || flat.bonus_value || flat.valor_bonificacao || '');
  if (!row.tipoFaturamento) row.tipoFaturamento = limpar(flat.billing_type || flat.type_billing || flat.tipo_faturamento || '');
  if (!row.dataVencimentoItem) row.dataVencimentoItem = limpar(flat.item_billing_due_date || flat.billing_item_due_date || flat.item_due_date || flat.data_vencimento_item || '');
  if (!row.dataAssinaturaItem) row.dataAssinaturaItem = limpar(flat.item_subscription_date || flat.subscription_item_date || flat.date_subscription_item || flat.subscription_item || flat.signature_date || '');
  if (!row.item) row.item = limpar(flat.item || flat.item_number || '');
  row.dataAssinaturaItem = formatarData(row.dataAssinaturaItem);
  row.dataSituacao = formatarData(row.dataSituacao);
  row.dataCancelamento = formatarData(row.dataCancelamento);
  row.inicioAvisoPrevio = formatarData(row.inicioAvisoPrevio);
  row.fimAvisoPrevio = formatarData(row.fimAvisoPrevio) || calcularFimAvisoPrevio(row.inicioAvisoPrevio, row.periodoAvisoPrevio);
  row.inicioBonificacao = formatarData(row.inicioBonificacao);
  row.fimBonificacao = formatarData(row.fimBonificacao);
  row.dataVencimentoItem = formatarData(row.dataVencimentoItem);
  return row;
}

function dedupeRows(rows) {
  const selected = new Map();

  function logicalKey(row) {
    return [row.codigoCadastroCliente, row.numeroContrato, row.item, row.codigoProduto]
      .map(value => normalizarChave(value))
      .join('|');
  }

  function dateRank(value) {
    const text = limpar(value);
    let match = text.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
    if (match) return Number(`${match[3]}${match[2]}${match[1]}`);
    match = text.match(/^(\d{2})\/(\d{4})$/);
    if (match) return Number(`${match[2]}${match[1]}01`);
    return 0;
  }

  function versionScore(row) {
    const status = normalizarTexto(row.statusContrato).toUpperCase();
    const statusRank = { CANCELADO: 5, SUSPENSO: 4, ATIVO: 3, GRATUITO: 2, TROCADO: 1 }[status] || 0;
    const latestDate = Math.max(
      dateRank(row.dataCancelamento),
      dateRank(row.fimAvisoPrevio),
      dateRank(row.dataSituacao),
      dateRank(row.dataAssinaturaItem),
    );
    const completeness = CAMPOS_CONTRATOS.reduce((total, field) => total + (limpar(row[field]) ? 1 : 0), 0);
    return latestDate * 1000 + statusRank * 100 + completeness;
  }

  for (const r of rows) {
    const key = logicalKey(r);
    const current = selected.get(key);
    if (!current || versionScore(r) > versionScore(current)) selected.set(key, r);
  }
  return [...selected.values()];
}

async function fetchContratosCliente(code) {
  code = normalizeClientCode(code);
  if (!code) throw new Error('Código T inválido: cliente sem identificador válido.');
  const base = `${EMPODERA_API_BASE}/${encodeURIComponent(code)}`;

  async function tentarUrl(url) {
    const json = await empoderaFetchJson(url);
    const objs = coletarContratos([json]);
    return objs.map(o => contratoToRow(o, code));
  }

  const erros = [];
  const respostas = [];
  try {
    respostas.push(...await tentarUrl(base));
  } catch (err) {
    erros.push(err);
    if (/HTTP 403|HTTP 401|Unauthorized|Forbidden/i.test(String(err.message || err))) throw err;
  }

  const urlsFallback = [
    `${base}?contract_status=ATIVO`,
    `${base}?contract_status=TROCADO`,
    `${base}?contract_status=CANCELADO`,
    `${base}?contract_status=GRATUITO`,
    `${base}?contract_status=SUSPENSO`,
  ];
  for (const url of urlsFallback) {
    await sleep(350);
    try {
      respostas.push(...await tentarUrl(url));
    } catch (err) {
      erros.push(err);
      if (/HTTP 403|HTTP 401|Unauthorized|Forbidden/i.test(String(err.message || err))) throw err;
    }
  }

  const rows = dedupeRows(respostas);
  if (rows.length === 0 && erros.length === urlsFallback.length + 1) throw erros[0];
  return rows;
}

// ========== FATURAMENTO JOB ==========
async function startFaturamentoJob(clients, dateFrom, dateTo, appUrl, token, useFallback = true) {
  const jobId = `job_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;

  // Create job on server
  try {
    const createRes = await fetch(`${appUrl}/api/totvs-extension/create-job`, {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ jobId, totalClients: clients.length, dateFrom, dateTo })
    });
    if (!createRes.ok) {
      const err = await createRes.json().catch(() => ({}));
      return { success: false, error: err.error || 'Erro ao criar job no servidor' };
    }
  } catch (e) {
    return { success: false, error: `Erro de conexão com o servidor: ${e.message}` };
  }

  // Save state for resume
  const state = {
    type: 'faturamento',
    status: 'running',
    jobId,
    clients,
    dateFrom,
    dateTo,
    appUrl,
    token,
    useFallback,
    index: 0,
    successCount: 0,
    errorCount: 0,
    sendFailures: 0,
    startedAt: Date.now(),
  };
  await saveJobState(state);

  // Run the job
  return runFaturamentoLoop(state);
}

async function resumeFaturamentoJob(state) {
  if (faturamentoRunning) return;
  console.log(`[BA360 BG] Resuming faturamento from index ${state.index}/${state.clients.length}`);
  runFaturamentoLoop(state);
}

async function runFaturamentoLoop(state) {
  if (faturamentoRunning) return { success: false, error: 'Already running' };
  faturamentoRunning = true;
  faturamentoAbort = false;

  const { jobId, clients, dateFrom, dateTo, appUrl, token, useFallback = true } = state;
  let { index, successCount, errorCount, sendFailures } = state;

  const cfg = {
    concurrency: 2,       // v5.3.0: reduced from 3 to avoid overloading TOTVS
    minConcurrency: 1,
    maxConcurrency: 3,    // v5.3.0: reduced from 5
    delay: 1500,          // v5.3.0: increased from 400ms to 1500ms between batches
    minDelay: 800,        // v5.3.0: increased from 200ms to 800ms
    maxDelay: 5000,       // v5.3.0: increased from 3000ms
    stableToSpeedUp: 30,  // v5.3.0: need more consecutive successes before speeding up
  };

  let okSeguidos = 0;
  let sessionExpired = false;
  const MAX_CONSECUTIVE_SEND_FAILURES = 5;
  const fallbackSuccessClients = new Set(); // v5.5.4: track clients recovered via fallback (skip retry)

  function acelerarSeEstavel() {
    okSeguidos++;
    if (okSeguidos < cfg.stableToSpeedUp) return;
    okSeguidos = 0;
    if (cfg.delay > cfg.minDelay) {
      cfg.delay = Math.max(cfg.minDelay, Math.round(cfg.delay * 0.75));
    } else if (cfg.concurrency < cfg.maxConcurrency) {
      cfg.concurrency++;
    }
  }

  function reduzirRitmo() {
    okSeguidos = 0;
    cfg.delay = Math.min(cfg.maxDelay, Math.max(cfg.delay + 1000, Math.round(cfg.delay * 1.8))); // v5.3.0: more aggressive slowdown
    if (cfg.concurrency > cfg.minConcurrency) cfg.concurrency--;
    console.log(`[BA360 BG] Ritmo reduzido: delay=${cfg.delay}ms, concurrency=${cfg.concurrency}`);
  }

  while (index < clients.length && !faturamentoAbort && !sessionExpired) {
    const batchSize = Math.min(cfg.concurrency, clients.length - index);
    const batch = clients.slice(index, index + batchSize);

    const results = await Promise.all(batch.map(async (clientCode) => {
      let result = await downloadForClient(clientCode, dateFrom, dateTo);
      // v5.5.1: If download fails (not expired, not session failure), try fallback immediately
      if (useFallback && !result.success && !result.expired && !result.sessionFailed) {
        console.log(`[BA360 BG] ${clientCode} download falhou, tentando fallback NF Consulta...`);
        await sleep(500);
        result = await fallbackNFConsulta(clientCode, dateFrom, dateTo);
        if (result.success) fallbackSuccessClients.add(clientCode); // v5.5.4
      }
      return { clientCode, result };
    }));

    for (const { clientCode, result } of results) {
      if (faturamentoAbort) break;

      // v5.6.0: Detect "Cliente não localizado" (sessionFailed with HTTP 500 on createCustomerSession)
      if (result.sessionFailed && !result.expired) {
        try {
          await fetch(`${appUrl}/api/totvs-extension/report-inconsistency`, {
            method: 'POST',
            headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({
              clientCode,
              type: 'client_not_found',
              message: `Cliente não localizado no portal TOTVS (HTTP ${result.httpStatus || 500})`,
              jobId
            })
          });
          console.log(`[BA360 BG] ${clientCode} inconsistência reportada: client_not_found`);
        } catch (e) {
          console.warn(`[BA360 BG] ${clientCode} falha ao reportar inconsistência:`, e.message);
        }
      }

      // v5.6.0: If session succeeded (client was found), resolve any previous inconsistency
      if (result.success || (!result.sessionFailed && !result.expired)) {
        try {
          await fetch(`${appUrl}/api/totvs-extension/resolve-inconsistency`, {
            method: 'POST',
            headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({ clientCode, type: 'client_not_found' })
          });
        } catch (e) { /* ignore */ }
      }

      const sent = await sendResultsWithRetry(appUrl, token, {
        jobId,
        clientCode,
        records: result.success ? result.rows : [],
        error: result.success ? null : result.error,
        dateFrom,
        dateTo
      });

      if (sent) {
        sendFailures = 0;
        if (result.success) { successCount++; acelerarSeEstavel(); }
        else {
          errorCount++;
          reduzirRitmo(); // v5.3.0: slow down on download errors too
          if (result.expired) { sessionExpired = true; break; }
        }
      } else {
        sendFailures++;
        reduzirRitmo();

        if (sendFailures >= MAX_CONSECUTIVE_SEND_FAILURES) {
          console.error(`[BA360 BG] ${MAX_CONSECUTIVE_SEND_FAILURES} consecutive send failures. Pausing 30s.`);
          await sleep(30000);
          const retried = await sendResultsWithRetry(appUrl, token, {
            jobId, clientCode,
            records: result.success ? result.rows : [],
            error: result.success ? null : result.error,
            dateFrom, dateTo
          });
          if (!retried) {
            // Save state for potential resume and stop
            state.index = index;
            state.successCount = successCount;
            state.errorCount = errorCount;
            state.sendFailures = sendFailures;
            await saveJobState(state);
            faturamentoRunning = false;
            return { success: false, error: 'Servidor indisponível. Importação pausada (tentará retomar automaticamente).', jobId, successCount, errorCount, totalClients: clients.length, stoppedAt: index };
          } else {
            sendFailures = 0;
            if (result.success) successCount++; else errorCount++;
          }
        }
      }
    }

    index += batchSize;

    // Persist progress every batch
    state.index = index;
    state.successCount = successCount;
    state.errorCount = errorCount;
    state.sendFailures = sendFailures;
    await saveJobState(state);

    if (index < clients.length && !faturamentoAbort && !sessionExpired) {
      await sleep(cfg.delay);
    }
  }

  // ========== Retry pass for failed clients ==========
  // Collect clients that failed with retryable errors (HTTP 500, network)
  // We track them by checking which clients had errors sent to the server
  if (!faturamentoAbort && !sessionExpired && errorCount > 0) {
    console.log(`[BA360 BG] Retry pass: re-tentando clientes que falharam (${errorCount} erros)...`);
    // v5.3.0: Wait 15s before retry pass to let TOTVS server recover (was 5s)
    await sleep(15000);

    // Re-process all clients and only retry those that don't have successful results
    // We ask the server which clients failed
    try {
      const failedRes = await fetch(`${appUrl}/api/totvs-extension/failed-clients?jobId=${jobId}`, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (failedRes.ok) {
        let { failedClients: retryClients } = await failedRes.json();
        // v5.5.4: Skip clients that were already recovered via fallback
        if (retryClients && retryClients.length > 0 && fallbackSuccessClients.size > 0) {
          const before = retryClients.length;
          retryClients = retryClients.filter(c => !fallbackSuccessClients.has(c));
          if (before !== retryClients.length) {
            console.log(`[BA360 BG] Retry pass: ${before - retryClients.length} clientes já recuperados via fallback (pulando)`);
          }
        }
        if (retryClients && retryClients.length > 0) {
          console.log(`[BA360 BG] Retry pass: ${retryClients.length} clientes para re-tentar`);
          let retrySuccess = 0;
          let retryFail = 0;

          for (let i = 0; i < retryClients.length && !faturamentoAbort; i++) {
            const clientCode = retryClients[i];
            await sleep(3000); // v5.3.0: 3s between retries (was 1s)
            let result = await downloadForClient(clientCode, dateFrom, dateTo, 3);

            // v5.5: If download still fails, try NF Consulta fallback
            if (useFallback && !result.success && !result.expired && !result.sessionFailed) {
              console.log(`[BA360 BG] ${clientCode} retry falhou, tentando fallback NF Consulta...`);
              await sleep(1000);
              result = await fallbackNFConsulta(clientCode, dateFrom, dateTo);
            }

            const sent = await sendResultsWithRetry(appUrl, token, {
              jobId,
              clientCode,
              records: result.success ? result.rows : [],
              error: result.success ? null : result.error,
              dateFrom,
              dateTo,
              isRetry: true
            });
            if (sent && result.success) {
              retrySuccess++;
              successCount++;
              errorCount--;
              if (result.fallback) {
                console.log(`[BA360 BG] ${clientCode} recuperado via fallback NF Consulta (${result.rowCount} registros)`);
              }
            } else {
              retryFail++;
            }
          }
          console.log(`[BA360 BG] Retry pass concluído: ${retrySuccess} recuperados, ${retryFail} ainda com erro`);
        }
      }
    } catch (e) {
      console.error('[BA360 BG] Retry pass error:', e);
    }
  }

  // Complete job
  const aborted = faturamentoAbort;
  if (aborted) {
    try {
      await fetch(`${appUrl}/api/totvs-extension/complete-job`, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ jobId, aborted: true })
      });
    } catch { /* ignore */ }
  } else if (sessionExpired) {
    try {
      await fetch(`${appUrl}/api/totvs-extension/complete-job`, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ jobId })
      });
    } catch { /* ignore */ }
  } else {
    try {
      await fetch(`${appUrl}/api/totvs-extension/complete-job`, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ jobId })
      });
    } catch (e) {
      console.error('[BA360 BG] complete-job failed:', e);
    }
  }

  await clearJobState();
  faturamentoRunning = false;

  if (sessionExpired) {
    return { success: false, error: 'Sessão TOTVS expirada. Faça login novamente.', jobId, successCount, errorCount, totalClients: clients.length, stoppedAt: index };
  }

  return { success: !aborted, aborted, jobId, successCount, errorCount, totalClients: clients.length };
}

// ========== CONTRATOS JOB ==========
async function startContratosJob(clients, appUrl, token) {
  clients = sanitizeClientCodes(clients);
  if (!clients.length) return { success: false, error: 'Nenhum Código T válido selecionado para importar contratos.' };
  const jobId = `cjob_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;

  try {
    const createRes = await fetch(`${appUrl}/api/contratos-extension/create-job`, {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ jobId, totalClients: clients.length, clientCodes: clients })
    });
    if (!createRes.ok) {
      const err = await createRes.json().catch(() => ({}));
      return { success: false, error: err.error || 'Erro ao criar job no servidor' };
    }
  } catch (e) {
    return { success: false, error: `Erro de conexão com o servidor: ${e.message}` };
  }

  const state = {
    type: 'contratos',
    status: 'running',
    jobId,
    clients,
    appUrl,
    token,
    index: 0,
    successCount: 0,
    errorCount: 0,
    totalRecords: 0,
    sendFailures: 0,
    startedAt: Date.now(),
  };
  await saveJobState(state);

  return runContratosLoop(state);
}

async function resumeContratosJob(state) {
  if (contratosRunning) return;
  if (!(await recoverEmpoderaAuth()).hasAuth) {
    console.warn('[BA360 BG] Cannot resume contratos: no empodera auth');
    return;
  }
  console.log(`[BA360 BG] Resuming contratos from index ${state.index}/${state.clients.length}`);
  runContratosLoop(state);
}

async function runContratosLoop(state) {
  if (contratosRunning) return { success: false, error: 'Already running' };
  contratosRunning = true;
  contratosAbort = false;

  const { jobId, clients, appUrl, token } = state;
  let { index, successCount, errorCount, totalRecords, sendFailures } = state;

  const cfg = {
    minConcurrency: 1,
    maxConcurrency: 3,
    concurrency: 2,
    minDelay: 450,
    maxDelay: 5000,
    delay: 650,
    stableToSpeedUp: 35,
    cooldown403: 18000
  };

  let okSeguidos = 0;
  let pausadoPorAuth = false;
  let paradaPorEmpodera = '';
  const MAX_CONSECUTIVE_SEND_FAILURES = 5;

  function acelerarSeEstavel() {
    okSeguidos++;
    if (okSeguidos < cfg.stableToSpeedUp) return;
    okSeguidos = 0;
    if (cfg.delay > cfg.minDelay) cfg.delay = Math.max(cfg.minDelay, Math.round(cfg.delay * 0.75));
    else if (cfg.concurrency < cfg.maxConcurrency) cfg.concurrency++;
  }

  function reduzirRitmo() {
    okSeguidos = 0;
    cfg.delay = Math.min(cfg.maxDelay, Math.max(cfg.delay + 800, Math.round(cfg.delay * 1.8)));
    if (cfg.concurrency > cfg.minConcurrency) cfg.concurrency--;
  }

  async function processarCliente(code) {
    try {
      const rows = await fetchContratosCliente(code);
      acelerarSeEstavel();
      return { ok: true, code, rows };
    } catch (err) {
      const msg = String(err && err.message ? err.message : err);
      if (/HTTP 401|Unauthorized/i.test(msg)) {
        await sleep(10000);
        try {
          const rows = await fetchContratosCliente(code);
          acelerarSeEstavel();
          return { ok: true, code, rows };
        } catch (err2) {
          pausadoPorAuth = true;
          return { ok: false, code, error: String(err2.message || err2).slice(0, 500), stop: true };
        }
      }
      if (/HTTP 403|Forbidden/i.test(msg)) {
        reduzirRitmo();
        await sleep(cfg.cooldown403);
        try {
          const rows = await fetchContratosCliente(code);
          acelerarSeEstavel();
          return { ok: true, code, rows };
        } catch (err2) {
          if (/HTTP 403|Forbidden/i.test(String(err2.message || err2))) reduzirRitmo();
          return { ok: false, code, error: String(err2.message || err2).slice(0, 500) };
        }
      }
      if (/Nenhuma guia válida do Empodera|No tab with id|Erro ao comunicar com aba Empodera/i.test(msg)) {
        paradaPorEmpodera = 'A guia do Empodera foi fechada ou ficou indisponível. Abra o Empodera, aguarde carregar e inicie a importação novamente.';
        return { ok: false, code, error: paradaPorEmpodera, stop: true };
      }
      return { ok: false, code, error: msg.slice(0, 500) };
    }
  }

  while (index < clients.length && !pausadoPorAuth && !paradaPorEmpodera && !contratosAbort) {
    const lote = clients.slice(index, Math.min(index + cfg.concurrency, clients.length));

    const resultados = await Promise.all(lote.map(processarCliente));

    for (const resultado of resultados) {
      if (contratosAbort) break;

      const payload = {
        jobId,
        clientCode: resultado.code,
        records: resultado.ok ? resultado.rows : [],
        error: resultado.ok ? null : resultado.error,
      };

      const sent = await sendContratosResultsWithRetry(appUrl, token, payload);

      if (sent) {
        sendFailures = 0;
        if (resultado.ok) { successCount++; totalRecords += (resultado.rows || []).length; }
        else errorCount++;
      } else {
        sendFailures++;
        if (sendFailures >= MAX_CONSECUTIVE_SEND_FAILURES) {
          await sleep(30000);
          const retried = await sendContratosResultsWithRetry(appUrl, token, payload);
          if (!retried) {
            state.index = index;
            state.successCount = successCount;
            state.errorCount = errorCount;
            state.totalRecords = totalRecords;
            state.sendFailures = sendFailures;
            await saveJobState(state);
            contratosRunning = false;
            return { success: false, error: 'Servidor indisponível. Tentará retomar automaticamente.', jobId, successCount, errorCount, totalRecords, totalClients: clients.length, stoppedAt: index };
          } else {
            sendFailures = 0;
            if (resultado.ok) { successCount++; totalRecords += (resultado.rows || []).length; }
            else errorCount++;
          }
        }
      }

      if (resultado.stop) break;
    }

    if (resultados.some(r => r && r.stop)) break;

    index += lote.length;

    // Persist progress
    state.index = index;
    state.successCount = successCount;
    state.errorCount = errorCount;
    state.totalRecords = totalRecords;
    state.sendFailures = sendFailures;
    await saveJobState(state);

    await sleep(cfg.delay);
  }

  // Complete
  const aborted = contratosAbort;
  try {
    await fetch(`${appUrl}/api/contratos-extension/complete-job`, {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ jobId, aborted: (aborted || pausadoPorAuth || !!paradaPorEmpodera) || undefined })
    });
  } catch { /* ignore */ }

  await clearJobState();
  contratosRunning = false;

  return {
    success: !aborted && !pausadoPorAuth && !paradaPorEmpodera,
    aborted,
    authExpired: pausadoPorAuth,
    error: paradaPorEmpodera || (pausadoPorAuth ? 'A API de contratos do Empodera recusou a autenticação. Refaça o login no Empodera e reinicie a importação; registros já salvos foram preservados.' : undefined),
    jobId,
    successCount,
    errorCount,
    totalRecords,
    totalClients: clients.length
  };
}

// ========== Send results with retry ==========
async function sendResultsWithRetry(appUrl, token, payload, maxRetries = 5) {
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      const res = await fetch(`${appUrl}/api/totvs-extension/receive-results`, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      if (res.ok) return true;
      if (res.status === 401 || res.status === 403) return false;
    } catch (e) {
      console.warn(`[BA360 BG] receive-results error (attempt ${attempt}):`, e.message);
    }
    if (attempt < maxRetries) await sleep(Math.min(1000 * Math.pow(2, attempt), 16000));
  }
  return false;
}

async function sendContratosResultsWithRetry(appUrl, token, payload, maxRetries = 5) {
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      const res = await fetch(`${appUrl}/api/contratos-extension/receive-results`, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      if (res.ok) return true;
      if (res.status === 401 || res.status === 403) return false;
    } catch (e) {
      console.warn(`[BA360 BG] contratos receive-results error (attempt ${attempt}):`, e.message);
    }
    if (attempt < maxRetries) await sleep(Math.min(1000 * Math.pow(2, attempt), 16000));
  }
  return false;
}

async function sendClientesResultsWithRetry(appUrl, token, payload, maxRetries = 5) {
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      const res = await fetch(`${appUrl}/api/clientes-extension/receive-results`, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      if (res.ok) return true;
      if (res.status === 401 || res.status === 403) return false;
    } catch (e) {
      console.warn(`[BA360 BG] clientes receive-results error (attempt ${attempt}):`, e.message);
    }
    if (attempt < maxRetries) await sleep(Math.min(1000 * Math.pow(2, attempt), 16000));
  }
  return false;
}

// ========== CLIENTES JOB (Empodera) ==========
const CLIENTES_API_URL = 'https://empodera.totvs.com/api/area/vtex/customers-data/search/details';
const CLIENTES_PAGE_SIZE = 500;

function buildClientesUrl(page, pageSize) {
  const skip = (page - 1) * pageSize;
  const params = new URLSearchParams();
  params.set('typeMrr', 'TOTVS');
  params.set('sortAc', 'true');
  params.set('opportunity', 'all');
  params.set('take', String(pageSize));
  params.set('skip', String(skip));
  params.set('currentPage', String(page));
  params.set('perPage', String(pageSize));
  return `${CLIENTES_API_URL}?${params.toString()}`;
}

function getCustomerArray(data) {
  if (Array.isArray(data)) return data;
  if (data && Array.isArray(data.data)) return data.data;
  if (data && Array.isArray(data.items)) return data.items;
  if (data && Array.isArray(data.results)) return data.results;
  if (data && Array.isArray(data.customers)) return data.customers;
  return [];
}

function getMrrReal(c) {
  return c?.mrrReal
    ?? c?.financial?.financialRecurrentBRL?.revenueReal
    ?? c?.financial?.financialRecurrentBRL?.revenue
    ?? c?.mrrCloud?.totalRevenue
    ?? c?.mrr
    ?? '';
}

function clienteMinimo(c) {
  return {
    codT: normalizeClientCode(c?.codT) || normalizeClientCode(c?.code),
    code: normalizeClientCode(c?.code) || normalizeClientCode(c?.codT),
    name: c?.name || '',
    tradeName: c?.tradeName || c?.trade_name || '',
    cnpj: c?.cnpj || c?.cpf_cnpj || '',
    active: c?.active,
    mrrReal: getMrrReal(c)
  };
}

async function startClientesJob(appUrl, token) {
  const jobId = `clijob_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;

  // First, do a quick probe to estimate total pages
  let firstPageData;
  try {
    const url = buildClientesUrl(1, CLIENTES_PAGE_SIZE);
    const text = await empoderaFetch(url, { headers: { Accept: 'application/json, text/plain, */*' } });
    firstPageData = JSON.parse(text);
  } catch (e) {
    return { success: false, error: `Erro ao acessar API de clientes do Empodera: ${e.message}` };
  }

  const firstArr = getCustomerArray(firstPageData);
  // Estimate total pages: if first page is full, assume many pages
  const estimatedPages = firstArr.length < CLIENTES_PAGE_SIZE ? 1 : Math.ceil((firstPageData.total || firstPageData.count || 5000) / CLIENTES_PAGE_SIZE);

  // Create job on server
  try {
    const createRes = await fetch(`${appUrl}/api/clientes-extension/create-job`, {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ jobId, totalClients: estimatedPages, clientCodes: [] })
    });
    if (!createRes.ok) {
      const err = await createRes.json().catch(() => ({}));
      return { success: false, error: err.error || 'Erro ao criar job no servidor' };
    }
  } catch (e) {
    return { success: false, error: `Erro de conex\u00e3o com o servidor: ${e.message}` };
  }

  const state = {
    type: 'clientes',
    status: 'running',
    jobId,
    appUrl,
    token,
    currentPage: 1,
    estimatedPages,
    totalRecords: 0,
    successCount: 0,
    errorCount: 0,
    sendFailures: 0,
    startedAt: Date.now(),
    firstPageClients: firstArr.map(clienteMinimo),
  };
  await saveJobState(state);

  return runClientesLoop(state);
}

async function resumeClientesJob(state) {
  if (clientesRunning) return;
  if (!(await recoverEmpoderaAuth()).hasAuth) {
    console.warn('[BA360 BG] Cannot resume clientes: no empodera auth');
    return;
  }
  console.log(`[BA360 BG] Resuming clientes from page ${state.currentPage}`);
  runClientesLoop(state);
}

async function runClientesLoop(state) {
  if (clientesRunning) return { success: false, error: 'Already running' };
  clientesRunning = true;
  clientesAbort = false;

  const { jobId, appUrl, token } = state;
  let { currentPage, estimatedPages, totalRecords, successCount, errorCount, sendFailures, firstPageClients } = state;

  const delay = 800; // ms between pages
  let emptyStreak = 0;
  const MAX_EMPTY_STREAK = 3;
  const MAX_CONSECUTIVE_SEND_FAILURES = 5;

  // Process first page if we have it cached in state
  if (firstPageClients && firstPageClients.length > 0 && currentPage === 1) {
    const sent = await sendClientesResultsWithRetry(appUrl, token, {
      jobId,
      pageNumber: 1,
      clients: firstPageClients,
    });
    if (sent) {
      sendFailures = 0;
      successCount += firstPageClients.length;
      totalRecords += firstPageClients.length;
    } else {
      sendFailures++;
    }
    currentPage = 2;
    state.firstPageClients = null;
    state.currentPage = currentPage;
    await saveJobState(state);
    await sleep(delay);
  }

  while (!clientesAbort && emptyStreak < MAX_EMPTY_STREAK) {
    let pageClients;
    try {
      const url = buildClientesUrl(currentPage, CLIENTES_PAGE_SIZE);
      const text = await empoderaFetch(url, { headers: { Accept: 'application/json, text/plain, */*' } });
      const data = JSON.parse(text);
      pageClients = getCustomerArray(data).map(clienteMinimo);

      // Update estimated pages if we get total info
      if (data.total || data.count) {
        const newEstimate = Math.ceil((data.total || data.count) / CLIENTES_PAGE_SIZE);
        if (newEstimate !== estimatedPages) {
          estimatedPages = newEstimate;
          // Update server with correct total
          try {
            await fetch(`${appUrl}/api/clientes-extension/receive-results`, {
              method: 'POST',
              headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
              body: JSON.stringify({ jobId, pageNumber: 0, clients: [], updateTotal: estimatedPages })
            });
          } catch { /* ignore */ }
        }
      }
    } catch (err) {
      const msg = String(err && err.message ? err.message : err);
      console.warn(`[BA360 BG] Clientes page ${currentPage} error:`, msg);

      if (/HTTP 401|Unauthorized/i.test(msg)) {
        // Auth expired
        await sendClientesResultsWithRetry(appUrl, token, {
          jobId, pageNumber: currentPage, clients: [], error: `Auth expirada na p\u00e1gina ${currentPage}: ${msg.slice(0, 200)}`
        });
        errorCount++;
        break;
      }
      if (/HTTP 403|Forbidden/i.test(msg)) {
        // Rate limited - wait and retry once
        await sleep(15000);
        try {
          const url = buildClientesUrl(currentPage, CLIENTES_PAGE_SIZE);
          const text = await empoderaFetch(url, { headers: { Accept: 'application/json, text/plain, */*' } });
          const data = JSON.parse(text);
          pageClients = getCustomerArray(data).map(clienteMinimo);
        } catch (err2) {
          await sendClientesResultsWithRetry(appUrl, token, {
            jobId, pageNumber: currentPage, clients: [], error: `Erro p\u00e1gina ${currentPage} ap\u00f3s retry: ${String(err2.message || err2).slice(0, 200)}`
          });
          errorCount++;
          currentPage++;
          state.currentPage = currentPage;
          state.errorCount = errorCount;
          await saveJobState(state);
          await sleep(delay);
          continue;
        }
      } else {
        await sendClientesResultsWithRetry(appUrl, token, {
          jobId, pageNumber: currentPage, clients: [], error: `Erro p\u00e1gina ${currentPage}: ${msg.slice(0, 200)}`
        });
        errorCount++;
        currentPage++;
        state.currentPage = currentPage;
        state.errorCount = errorCount;
        await saveJobState(state);
        await sleep(delay);
        continue;
      }
    }

    if (!pageClients || pageClients.length === 0) {
      emptyStreak++;
      currentPage++;
      state.currentPage = currentPage;
      await saveJobState(state);
      await sleep(delay);
      continue;
    }

    emptyStreak = 0;

    // Send results to server
    const sent = await sendClientesResultsWithRetry(appUrl, token, {
      jobId,
      pageNumber: currentPage,
      clients: pageClients,
    });

    if (sent) {
      sendFailures = 0;
      successCount += pageClients.length;
      totalRecords += pageClients.length;
    } else {
      sendFailures++;
      if (sendFailures >= MAX_CONSECUTIVE_SEND_FAILURES) {
        await sleep(30000);
        const retried = await sendClientesResultsWithRetry(appUrl, token, {
          jobId, pageNumber: currentPage, clients: pageClients
        });
        if (!retried) {
          state.currentPage = currentPage;
          state.successCount = successCount;
          state.errorCount = errorCount;
          state.totalRecords = totalRecords;
          state.sendFailures = sendFailures;
          state.estimatedPages = estimatedPages;
          await saveJobState(state);
          clientesRunning = false;
          return { success: false, error: 'Servidor indispon\u00edvel. Tentar\u00e1 retomar automaticamente.', jobId, successCount, errorCount, totalRecords };
        } else {
          sendFailures = 0;
          successCount += pageClients.length;
          totalRecords += pageClients.length;
        }
      }
    }

    // If page was smaller than pageSize, we reached the end
    if (pageClients.length < CLIENTES_PAGE_SIZE) {
      break;
    }

    currentPage++;
    state.currentPage = currentPage;
    state.successCount = successCount;
    state.errorCount = errorCount;
    state.totalRecords = totalRecords;
    state.sendFailures = sendFailures;
    state.estimatedPages = estimatedPages;
    await saveJobState(state);

    await sleep(delay);
  }

  // Complete
  const aborted = clientesAbort;
  try {
    await fetch(`${appUrl}/api/clientes-extension/complete-job`, {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ jobId, aborted: aborted || undefined })
    });
  } catch { /* ignore */ }

  await clearJobState();
  clientesRunning = false;

  return {
    success: !aborted,
    aborted,
    jobId,
    successCount,
    errorCount,
    totalRecords,
    pagesProcessed: currentPage - 1
  };
}

// ========== CONTATOS JOB (Empodera) ==========
const CONTATOS_BATCH_SIZE = 5;

async function startContatosJob(appUrl, token) {
  const jobId = `contjob_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;

  // Get full list of customers (codT + _id)
  let allCustomerIds = [];
  let page = 1;
  const pageSize = 500;

  let firstPageData;
  try {
    const url = buildClientesUrl(1, pageSize);
    const text = await empoderaFetch(url, { headers: { Accept: 'application/json, text/plain, */*' } });
    firstPageData = JSON.parse(text);
  } catch (e) {
    return { success: false, error: `Erro ao acessar API de clientes do Empodera: ${e.message}` };
  }

  const firstArr = getCustomerArray(firstPageData);
  const totalEstimate = firstPageData.total || firstPageData.count || firstArr.length;

  for (const c of firstArr) {
    const codT = String(c?.codT || c?.code || '').toUpperCase();
    const customerId = c?._id || c?.id || '';
    if (codT) allCustomerIds.push({ codT, customerId });
  }

  if (firstArr.length >= pageSize) {
    // Paginar até receber página vazia (não depender de totalEstimate que pode ser 0)
    const maxPages = 50; // safety limit
    for (let p = 2; p <= maxPages && !contatosAbort; p++) {
      try {
        const url = buildClientesUrl(p, pageSize);
        const text = await empoderaFetch(url, { headers: { Accept: 'application/json, text/plain, */*' } });
        const data = JSON.parse(text);
        const arr = getCustomerArray(data);
        if (arr.length === 0) break;
        for (const c of arr) {
          const codT = String(c?.codT || c?.code || '').toUpperCase();
          const customerId = c?._id || c?.id || '';
          if (codT) allCustomerIds.push({ codT, customerId });
        }
        console.log(`[BA360 BG] Contatos: page ${p} loaded, ${arr.length} clients (total so far: ${allCustomerIds.length})`);
        if (arr.length < pageSize) break;
        await sleep(600);
      } catch (e) {
        console.warn(`[BA360 BG] Contatos: error fetching client list page ${p}:`, e.message);
        break;
      }
    }
  }

  if (allCustomerIds.length === 0) {
    return { success: false, error: 'Nenhum cliente encontrado na lista do Empodera.' };
  }

  console.log(`[BA360 BG] Contatos job: ${allCustomerIds.length} clients to process`);

  // Create job on server
  try {
    const createRes = await fetch(`${appUrl}/api/contatos-extension/create-job`, {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ jobId, totalClients: allCustomerIds.length })
    });
    if (!createRes.ok) {
      const err = await createRes.json().catch(() => ({}));
      return { success: false, error: err.error || 'Erro ao criar job no servidor' };
    }
  } catch (e) {
    return { success: false, error: `Erro de conex\u00e3o com o servidor: ${e.message}` };
  }

  const state = {
    type: 'contatos',
    status: 'running',
    jobId,
    appUrl,
    token,
    allCustomerIds,
    index: 0,
    successCount: 0,
    errorCount: 0,
    totalRecords: 0,
    sendFailures: 0,
    startedAt: Date.now(),
  };
  await saveJobState(state);

  return runContatosLoop(state);
}

async function resumeContatosJob(state) {
  if (contatosRunning) return;
  if (!(await recoverEmpoderaAuth()).hasAuth) {
    console.warn('[BA360 BG] Cannot resume contatos: no empodera auth');
    return;
  }
  console.log(`[BA360 BG] Resuming contatos from index ${state.index}/${state.allCustomerIds.length}`);
  runContatosLoop(state);
}

async function runContatosLoop(state) {
  if (contatosRunning) return { success: false, error: 'Already running' };
  contatosRunning = true;
  contatosAbort = false;

  const { jobId, appUrl, token, allCustomerIds } = state;
  let { index, successCount, errorCount, totalRecords, sendFailures } = state;

  const delay = 1500; // ms between customers
  const MAX_CONSECUTIVE_SEND_FAILURES = 5;
  let batch = [];

  async function sendContatosBatch(batchData) {
    const maxRetries = 5;
    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      try {
        const res = await fetch(`${appUrl}/api/contatos-extension/receive-batch`, {
          method: 'POST',
          headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ jobId, customers: batchData })
        });
        if (res.ok) return true;
        if (res.status === 401 || res.status === 403) return false;
      } catch (e) {
        console.warn(`[BA360 BG] contatos receive-batch error (attempt ${attempt}):`, e.message);
      }
      if (attempt < maxRetries) await sleep(Math.min(1000 * Math.pow(2, attempt), 16000));
    }
    return false;
  }

  while (index < allCustomerIds.length && !contatosAbort) {
    const { codT, customerId } = allCustomerIds[index];

    let customerData = null;
    try {
      customerData = await fetchCustomerContatosData(codT, customerId);
    } catch (err) {
      const msg = String(err?.message || err);
      console.warn(`[BA360 BG] Contatos: error for ${codT}:`, msg);

      if (/HTTP 401|Unauthorized/i.test(msg)) {
        // Send remaining batch before stopping
        if (batch.length > 0) {
          await sendContatosBatch(batch);
          batch = [];
        }
        state.index = index;
        state.successCount = successCount;
        state.errorCount = errorCount;
        state.totalRecords = totalRecords;
        state.sendFailures = sendFailures;
        await saveJobState(state);
        contatosRunning = false;
        return { success: false, error: 'Auth expirada. Navegue no Empodera novamente.', jobId, successCount, errorCount, totalRecords };
      }

      errorCount++;
      // Report error to server so processed_clients is incremented
      try {
        await fetch(`${appUrl}/api/contatos-extension/report-error`, {
          method: 'POST',
          headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ jobId, clientCode: codT, error: msg })
        });
      } catch { /* ignore */ }
      index++;
      state.index = index;
      state.errorCount = errorCount;
      await saveJobState(state);
      await sleep(delay);
      continue;
    }

    if (customerData) {
      batch.push(customerData);
      totalRecords++;
    }

    if (batch.length >= CONTATOS_BATCH_SIZE) {
      const sent = await sendContatosBatch(batch);
      if (sent) {
        sendFailures = 0;
        successCount += batch.length;
      } else {
        sendFailures++;
        if (sendFailures >= MAX_CONSECUTIVE_SEND_FAILURES) {
          state.index = index + 1;
          state.successCount = successCount;
          state.errorCount = errorCount;
          state.totalRecords = totalRecords;
          state.sendFailures = sendFailures;
          await saveJobState(state);
          contatosRunning = false;
          return { success: false, error: 'Servidor indispon\u00edvel. Tentar\u00e1 retomar automaticamente.', jobId, successCount, errorCount, totalRecords };
        }
        errorCount += batch.length;
      }
      batch = [];
    }

    index++;
    state.index = index;
    state.successCount = successCount;
    state.errorCount = errorCount;
    state.totalRecords = totalRecords;
    state.sendFailures = sendFailures;
    await saveJobState(state);

    await sleep(delay);
  }

  // Send remaining batch
  if (batch.length > 0) {
    const sent = await sendContatosBatch(batch);
    if (sent) successCount += batch.length;
    else errorCount += batch.length;
  }

  // Complete job
  const aborted = contatosAbort;
  try {
    await fetch(`${appUrl}/api/contatos-extension/complete-job`, {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ jobId, aborted: aborted || undefined })
    });
  } catch { /* ignore */ }

  await clearJobState();
  contatosRunning = false;

  return {
    success: !aborted,
    aborted,
    jobId,
    successCount,
    errorCount,
    totalRecords,
    totalClients: allCustomerIds.length
  };
}

async function fetchCustomerContatosData(codT, customerId) {
  let saleUnit = null;
  let executives = [];
  let dsn = [];
  let gsn = [];
  let gesn = [];
  let desn = [];

  // 1. Fetch customer info for saleUnit + hierarchy
  try {
    // Try by customerId first (more reliable), fallback to codT
    let infoUrl = customerId
      ? `https://empodera.totvs.com/api/area/vtex/customers/${customerId}`
      : `https://empodera.totvs.com/api/area/vtex/customer/${codT}`;
    let infoText = await empoderaFetch(infoUrl, { headers: { Accept: 'application/json, text/plain, */*' } });
    let info = JSON.parse(infoText);

    // If the response has error/not found and we used customerId, try codT endpoint
    if (info?.error && customerId) {
      const fallbackUrl = `https://empodera.totvs.com/api/area/vtex/customer/${codT}`;
      try {
        infoText = await empoderaFetch(fallbackUrl, { headers: { Accept: 'application/json, text/plain, */*' } });
        info = JSON.parse(infoText);
      } catch (e2) { /* ignore fallback errors */ }
    }

    // Extract saleUnit - the endpoint returns sales_unit_name (not saleUnit object)
    if (info?.sales_unit_name) {
      // Use sales_unit_name as both code and name (no separate code field in this API)
      const unitName = info.sales_unit_name;
      saleUnit = { code: unitName, name: unitName };
    } else if (info?.contract?.saleUnit) {
      saleUnit = info.contract.saleUnit;
    } else if (info?.saleUnit) {
      saleUnit = info.saleUnit;
    } else if (info?.unit) {
      saleUnit = { code: info.unit.code, name: info.unit.description || info.unit.name || '' };
    }

    // Extract hierarchy names (this endpoint returns *_name strings, not arrays)
    const mapPerson = (e) => ({ name: e?.name || '', email: e?.email || '', phone: e?.phone || e?.cellPhone || '' });
    // Handle both array format and name-only format
    if (Array.isArray(info?.executives)) {
      executives = info.executives.map(mapPerson);
    } else if (info?.esn_name) {
      executives = [{ name: info.esn_name, email: '', phone: '' }];
    }
    if (Array.isArray(info?.dsn)) {
      dsn = info.dsn.map(mapPerson);
    } else if (info?.dsn_name) {
      dsn = [{ name: info.dsn_name, email: '', phone: '' }];
    }
    if (Array.isArray(info?.gsn)) {
      gsn = info.gsn.map(mapPerson);
    } else if (info?.gsn_name) {
      gsn = [{ name: info.gsn_name, email: '', phone: '' }];
    }
    if (Array.isArray(info?.gesn)) {
      gesn = info.gesn.map(mapPerson);
    } else if (info?.gesn_name) {
      gesn = [{ name: info.gesn_name, email: '', phone: '' }];
    }
    if (Array.isArray(info?.desn)) desn = info.desn.map(mapPerson);
  } catch (e) {
    console.warn(`[BA360 BG] Contatos: failed to get customer info for ${codT}:`, e.message);
    // If customer info fails with 401, propagate
    if (/HTTP 401|Unauthorized/i.test(String(e?.message || ''))) throw e;
  }

  // 2. Fetch contacts via unified endpoint
  let contacts = [];
  // If customerId is empty, try to get it via verify endpoint
  let resolvedCustomerId = customerId;
  if (!resolvedCustomerId) {
    try {
      const verifyUrl = `https://empodera.totvs.com/api/area/vtex/customers/verify/${codT}`;
      const verifyText = await empoderaFetch(verifyUrl, { headers: { Accept: 'application/json, text/plain, */*' } });
      const verifyData = JSON.parse(verifyText);
      resolvedCustomerId = verifyData?._id || verifyData?.id || verifyData?.customerId || '';
      console.log(`[BA360 BG] Contatos: resolved customerId for ${codT} via verify: ${resolvedCustomerId}`);
    } catch (e) {
      console.warn(`[BA360 BG] Contatos: failed to verify customerId for ${codT}:`, e.message);
      if (/HTTP 401|Unauthorized/i.test(String(e?.message || ''))) throw e;
    }
  }
  if (resolvedCustomerId) {
    try {
      let page = 1;
      const perPage = 100;
      let hasMore = true;

      while (hasMore) {
        const contactsUrl = `https://empodera.totvs.com/api/area-shared/vtex/contact/${codT}/unified?urlCodT=${codT}&customerId=${resolvedCustomerId}&area=vtex&page=${page}&perPage=${perPage}`;
        const contactsText = await empoderaFetch(contactsUrl, { headers: { Accept: 'application/json, text/plain, */*' } });
        const contactsData = JSON.parse(contactsText);

        const dataArr = contactsData?.data || [];
        if (Array.isArray(dataArr) && dataArr.length > 0) {
          for (const c of dataArr) {
            if (c.deleted) continue;
            contacts.push({
              name: c?.name || '',
              email: c?.email || '',
              cellPhone: c?.cellPhone || '',
              phones: c?.phones || [],
              category: c?.category || '',
              label: c?.label || null,
              department: c?.department || '',
            });
          }
          if (dataArr.length < perPage) hasMore = false;
          else { page++; await sleep(400); }
        } else {
          hasMore = false;
        }
      }
    } catch (e) {
      console.warn(`[BA360 BG] Contatos: failed to get contacts for ${codT}:`, e.message);
      if (/HTTP 401|Unauthorized/i.test(String(e?.message || ''))) throw e;
    }
  }

  if (!saleUnit && contacts.length === 0 && executives.length === 0) {
    return null;
  }

  return { codT, saleUnit, contacts, executives, dsn, gsn, gesn, desn };
}

// ========== TOTVS Session Check ==========
async function checkTotvsSession() {
  try {
    const cookies = await chrome.cookies.getAll({ url: API_BASE });
    const hasSession = cookies.some(c => c.name.startsWith('_hjSession') || c.name === 'JSESSIONID');
    if (!hasSession) return { loggedIn: false };
    const res = await fetch(`${API_BASE}/portal/p/10098/autoatendimento-interno`, {
      credentials: 'include',
      redirect: 'follow'
    });
    return { loggedIn: res.ok || res.status < 400 };
  } catch {
    return { loggedIn: false };
  }
}

// ========== Download for a single client (with retry for 5xx errors) ==========
// v5.3.0: Increased timeout (60s), more retries (5), aggressive backoff (5s/15s/30s/45s)
function getBackoffMs(attempt) {
  // Exponential backoff: 5s, 15s, 30s, 45s, 60s
  const delays = [5000, 15000, 30000, 45000, 60000];
  return delays[Math.min(attempt - 1, delays.length - 1)];
}

function fetchWithTimeout(url, options = {}, timeoutMs = 60000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  return fetch(url, { ...options, signal: controller.signal })
    .finally(() => clearTimeout(timer));
}

async function downloadForClient(clientCode, dateFrom, dateTo, maxRetries = 2) {
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      if (attempt > 1) {
        console.log(`[BA360 BG] ${clientCode} tentativa ${attempt}/${maxRetries} (backoff ${getBackoffMs(attempt - 1)}ms)`);
      }

      const sessionRes = await fetchWithTimeout(`${API_BASE}${SESSION_PATH}`, {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'X-Requested-With': 'XMLHttpRequest',
          'Referer': `${API_BASE}/portal/p/10098/autoatendimento-interno`
        },
        body: `customerCode=${encodeURIComponent(clientCode)}`
      }, 60000);

      if (!sessionRes.ok) {
        if (sessionRes.status === 401 || sessionRes.status === 403) {
          return { success: false, error: 'Sessão expirada. Faça login no portal TOTVS.', expired: true };
        }
        // Retry on 5xx
        if (sessionRes.status >= 500 && attempt < maxRetries) {
          console.log(`[BA360 BG] ${clientCode} sessão HTTP ${sessionRes.status}, aguardando ${getBackoffMs(attempt)}ms...`);
          await sleep(getBackoffMs(attempt));
          continue;
        }
        return { success: false, error: `Erro sessão: HTTP ${sessionRes.status}`, retryable: sessionRes.status >= 500, sessionFailed: true, httpStatus: sessionRes.status };
      }

      const sessionText = await sessionRes.text();
      try {
        const sessionJson = JSON.parse(sessionText);
        if (sessionJson.content === 'ERROR') {
          const errMsg = sessionJson.message?.message || sessionJson.message || 'Erro desconhecido';
          return { success: false, error: errMsg };
        }
      } catch {
        if (sessionText.includes('<html') || sessionText.includes('<!DOCTYPE')) {
          return { success: false, error: 'Sessão expirada (redirecionado para login).', expired: true };
        }
      }

      // Small pause between session creation and download to avoid overwhelming TOTVS
      await sleep(500);

      const url = `${API_BASE}${DOWNLOAD_PATH}?ini=${dateFrom}&end=${dateTo}`;
      const dlRes = await fetchWithTimeout(url, {
        method: 'GET',
        credentials: 'include',
        headers: {
          'Accept': '*/*',
          'X-Requested-With': 'XMLHttpRequest',
          'Referer': `${API_BASE}/portal/p/10098/autoatendimento_nf_ficha-fat`
        }
      }, 60000);

      if (!dlRes.ok) {
        if (dlRes.status === 401 || dlRes.status === 403) {
          return { success: false, error: 'Sessão expirada.', expired: true };
        }
        // TOTVS sometimes returns HTTP 500 but with valid XLS body (Content-Length mismatch)
        // Check if body has substantial content before treating as error
        const dlContentType = dlRes.headers.get('content-type') || '';
        if (dlRes.status >= 500) {
          let bodyText = '';
          try { bodyText = await dlRes.text(); } catch(e) { /* ignore */ }
          if (bodyText && bodyText.length > 1000 && (bodyText.includes('<?xml') || bodyText.includes('<Workbook') || dlContentType.includes('octet-stream'))) {
            console.log(`[BA360 BG] ${clientCode} HTTP ${dlRes.status} mas body tem ${bodyText.length} chars de XLS válido — tratando como sucesso`);
            // Process as valid XLS despite HTTP 500
            const rows = parseSpreadsheetML(bodyText);
            return { success: true, rows, rowCount: rows.length };
          }
          // Body is small/empty or not XLS — real error, retry
          if (attempt < maxRetries) {
            console.log(`[BA360 BG] ${clientCode} download HTTP ${dlRes.status} (body ${bodyText.length} chars), aguardando ${getBackoffMs(attempt)}ms...`);
            await sleep(getBackoffMs(attempt));
            continue;
          }
          return { success: false, error: `Erro download: HTTP ${dlRes.status}`, retryable: true };
        }
        return { success: false, error: `Erro download: HTTP ${dlRes.status}`, retryable: dlRes.status >= 500 };
      }

      const contentType = dlRes.headers.get('content-type') || '';
      if (contentType.includes('text/html')) {
        return { success: false, error: 'Sessão expirada ou cliente inválido.' };
      }

      const xlsText = await dlRes.text();
      if (!xlsText || xlsText.length < 100) {
        return { success: false, error: 'Arquivo vazio.' };
      }
      if (!xlsText.includes('<?xml') && xlsText.includes('<html')) {
        return { success: false, error: 'Redirecionado para login.', expired: true };
      }

      const rows = parseSpreadsheetML(xlsText);
      return { success: true, rows, rowCount: rows.length };

    } catch (e) {
      const isTimeout = e.name === 'AbortError';
      const errorMsg = isTimeout ? 'Timeout (60s)' : (e.message || 'Erro desconhecido');
      // Retry on network errors and timeouts
      if (attempt < maxRetries) {
        console.log(`[BA360 BG] ${clientCode} ${isTimeout ? 'timeout' : 'erro rede'}, tentativa ${attempt}/${maxRetries}: ${errorMsg}, aguardando ${getBackoffMs(attempt)}ms...`);
        await sleep(getBackoffMs(attempt));
        continue;
      }
      return { success: false, error: errorMsg, retryable: true };
    }
  }
  return { success: false, error: 'Máximo de tentativas excedido (5x)', retryable: true };
}

// ========== Guia de Atendimento - Fetch & Parse ==========
// Fetches the "Guia de Atendimento e Relacionamento" HTML page for a given RPS
// and extracts the item breakdown (description, qty, unit price, total)

async function fetchGuiaItems(clientCode, rpsNumero, empresa, filial, store) {
  try {
    // Build URL: /portal/p/10098/autoatendimento_document_visualizer?a=2&b={client}&c={rps}&d={empresa+filial}&e={store}
    const paramD = (empresa || '00') + (filial || '');
    const paramE = store || '00';
    const url = `${API_BASE}/portal/p/10098/autoatendimento_document_visualizer?a=2&b=${clientCode}&c=${rpsNumero}&d=${paramD}&e=${paramE}`;
    
    console.log(`[BA360 BG] ${clientCode} Guia: fetching ${url}`);
    
    const res = await fetchWithTimeout(url, {
      method: 'GET',
      credentials: 'include',
      headers: {
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Referer': `${API_BASE}/portal/p/10098/autoatendimento_nf_consulta_reimpressao`
      }
    }, 30000);
    
    if (!res.ok) {
      console.warn(`[BA360 BG] ${clientCode} Guia: HTTP ${res.status}`);
      return null;
    }
    
    const html = await res.text();
    return parseGuiaHTML(html);
  } catch (e) {
    console.warn(`[BA360 BG] ${clientCode} Guia: erro fetch:`, e.message);
    return null;
  }
}

// Parse the Guia HTML to extract item rows from the "Faturamento do RPS" table
function parseGuiaHTML(html) {
  // The table has headers: Descrição | Qtde. | Preço Unitário | Valor Total
  // Look for the table after "Faturamento do RPS"
  const items = [];
  
  // Find the faturamento section
  const faturamentoIdx = html.indexOf('Faturamento do RPS');
  if (faturamentoIdx === -1) {
    console.warn('[BA360 BG] Guia: "Faturamento do RPS" section not found');
    return null;
  }
  
  const section = html.substring(faturamentoIdx);
  
  // Extract table rows - look for <tr> tags after the header row
  // Header row contains: Descrição, Qtde., Preço Unitário, Valor Total
  const rowRegex = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
  let match;
  let headerFound = false;
  
  while ((match = rowRegex.exec(section)) !== null) {
    const rowHtml = match[1];
    
    // Check if this is the header row
    if (!headerFound) {
      if (rowHtml.includes('Descri') && rowHtml.includes('Qtde')) {
        headerFound = true;
      }
      continue;
    }
    
    // Extract cells from data rows
    const cellRegex = /<td[^>]*>([\s\S]*?)<\/td>/gi;
    const cells = [];
    let cellMatch;
    while ((cellMatch = cellRegex.exec(rowHtml)) !== null) {
      // Strip HTML tags and trim
      const text = cellMatch[1].replace(/<[^>]*>/g, '').trim();
      cells.push(text);
    }
    
    if (cells.length >= 4) {
      items.push({
        descricao: cells[0],
        qtde: cells[1],
        precoUnitario: cells[2],
        valorTotal: cells[3]
      });
    }
  }
  
  if (items.length === 0) {
    console.warn('[BA360 BG] Guia: no items found in table');
    return null;
  }
  
  console.log(`[BA360 BG] Guia: ${items.length} items parsed`);
  return items;
}

// Match Guia item descriptions against planos table via server endpoint
async function matchDescriptionsToPlanos(descriptions, appUrl, token) {
  try {
    const res = await fetch(`${appUrl}/api/totvs-extension/match-planos`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`
      },
      body: JSON.stringify({ descriptions })
    });
    if (!res.ok) return {};
    const data = await res.json();
    return data.matches || {};
  } catch (e) {
    console.warn('[BA360 BG] matchDescriptionsToPlanos erro:', e.message);
    return {};
  }
}

// ========== NF Consulta Fallback ==========
// When generateBillingReportPlatDig fails, try extracting data via NF Consulta endpoints

async function fallbackNFConsulta(clientCode, dateFrom, dateTo) {
  console.log(`[BA360 BG] ${clientCode} fallback: tentando NF Consulta...`);
  try {
    // Session already created by downloadForClient, go directly to NF endpoints
    // Small pause to let TOTVS stabilize after the failed download attempt
    await sleep(300);

    // Step 2: Get NF list via header endpoint (search by WIDE emissão range)
    // The /header endpoint filters by EMISSÃO date, not VENCIMENTO date.
    // A NF issued in 2025 can have parcelas with vencimento in 2026.
    // So we search emissão from 2 years before dateFrom to capture all relevant NFs,
    // then filterParcelasByPeriod will correctly filter by vencimento.
    const wideEmissaoDe = computeWideEmissaoDe(dateFrom);
    console.log(`[BA360 BG] ${clientCode} fallback: header com emissaoDe ampliado: ${wideEmissaoDe} (original: ${dateFrom}), emissaoAte: ${dateTo}`);
    // jQuery $.ajax sends data as form-urlencoded by default (no contentType specified in source)
    const headerParams = new URLSearchParams({
      emissaoDe: wideEmissaoDe,
      emissaoAte: dateTo,
      nfiscalDe: '',
      nfiscalAte: 'ZZZZZZZZZ',
      nfeletrDe: '',
      nfeletrAte: 'ZZZZZZZZ'
    });

    const headerRes = await fetchWithTimeout(`${API_BASE}${NF_HEADER_PATH}`, {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        'X-Requested-With': 'XMLHttpRequest',
        'Referer': `${API_BASE}/portal/p/10098/autoatendimento_nf_consulta_reimpressao`
      },
      body: headerParams.toString()
    }, 60000);

    let cabecalho = [];
    if (headerRes.ok) {
      const headerData = await headerRes.json();
      cabecalho = (headerData.content && headerData.content.cabecalho) || [];
      if (cabecalho.length > 0) {
        console.log(`[BA360 BG] ${clientCode} fallback: header OK, primeiro cabecalho:`, JSON.stringify(cabecalho[0]));
      }
    } else {
      // Try nextPayment as alternative (no period filter but gets recent NFs)
      console.log(`[BA360 BG] ${clientCode} fallback: header falhou (${headerRes.status}), tentando nextPayment...`);
      const npRes = await fetchWithTimeout(`${API_BASE}${NF_NEXT_PAYMENT_PATH}`, {
        method: 'GET',
        credentials: 'include',
        headers: {
          'X-Requested-With': 'XMLHttpRequest',
          'Referer': `${API_BASE}/portal/p/10098/autoatendimento_nf_consulta_reimpressao`
        }
      }, 60000);
      if (!npRes.ok) {
        return { success: false, error: `Fallback: nextPayment HTTP ${npRes.status}` };
      }
      const npData = await npRes.json();
      cabecalho = (npData.content && npData.content.cabecalho) || [];
      if (cabecalho.length > 0) {
        console.log(`[BA360 BG] ${clientCode} fallback: nextPayment OK, primeiro cabecalho:`, JSON.stringify(cabecalho[0]));
      }
    }

    if (!cabecalho || cabecalho.length === 0) {
      return { success: false, error: 'Fallback: nenhuma NF encontrada no período' };
    }

    console.log(`[BA360 BG] ${clientCode} fallback: ${cabecalho.length} NFs encontradas, buscando detalhes...`);

    // Get appUrl and token from storage for match-planos endpoint
    const storedState = await chrome.storage.local.get('faturamentoState');
    const appUrl = storedState.faturamentoState?.appUrl || '';
    const token = storedState.faturamentoState?.token || '';

    // Step 3: For each NF, get pendingInvoiceDetail to extract values
    const allRows = [];
    const guiaCache = {}; // Cache Guia results by RPS number to avoid duplicate fetches
    
    for (let i = 0; i < cabecalho.length; i++) {
      const cab = cabecalho[i];
      await sleep(300); // Small delay between detail requests

      const detailPayload = {
        cbempresa: cab.coempresa || '',
        cbfilial: cab.cofilial || '',
        cbnumero: cab.codocumento || '',
        cbnfe: cab.confeletronica || '',
        cbunidade: cab.counidade || '',
        cbprorrogacao: cab.covencimento || '',
        cbemissao: cab.coemissao || '',
        cbprefixo: cab.coserie || '',
        cbsupplier: cab.cosupplier || ''
      };
      console.log(`[BA360 BG] ${clientCode} fallback: detail payload:`, JSON.stringify(detailPayload));

      try {
        const detailRes = await fetchWithTimeout(`${API_BASE}${NF_DETAIL_PATH}`, {
          method: 'POST',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'Accept': 'application/json, text/javascript, */*; q=0.01',
            'X-Requested-With': 'XMLHttpRequest',
            'Referer': `${API_BASE}/portal/p/10098/autoatendimento_nf_consulta_reimpressao`
          },
          body: JSON.stringify(detailPayload)
        }, 60000);

        if (!detailRes.ok) {
          const errBody = await detailRes.text().catch(() => '');
          console.warn(`[BA360 BG] ${clientCode} fallback: detalhe NF ${cab.codocumento} falhou HTTP ${detailRes.status}`, errBody.substring(0, 200));
          continue;
        }

        const detailData = await detailRes.json();
        const content = detailData.content || {};
        const parcelas = content.pendingInvoiceDetail || [];
        const pendingInvoice = content.pendingInvoice || {};
        const customer = content.customer || {};
        const store = content.store || '00';

        // Filter parcelas by vencimento within the requested period
        const filteredParcelas = filterParcelasByPeriod(parcelas, dateFrom, dateTo);
        
        if (filteredParcelas.length === 0) continue;

        // Step 3b: Fetch Guia de Atendimento to get item breakdown
        // Use RPS number from pendingInvoice (cbnumero) or cabecalho (codocumento)
        const rpsNumero = pendingInvoice.cbnumero || cab.codocumento || '';
        const empresa = pendingInvoice.cbempresa || cab.coempresa || '00';
        const filial = pendingInvoice.cbfilial || cab.cofilial || '';
        
        let guiaItems = null;
        if (rpsNumero && !guiaCache[rpsNumero]) {
          await sleep(500); // Delay before Guia request
          guiaItems = await fetchGuiaItems(clientCode, rpsNumero, empresa, filial, store);
          guiaCache[rpsNumero] = guiaItems; // Cache (even null to avoid re-fetching)
        } else {
          guiaItems = guiaCache[rpsNumero] || null;
        }

        // Step 3c: If Guia items found, match descriptions to planos
        let descToProductCode = {};
        if (guiaItems && guiaItems.length > 0 && appUrl && token) {
          const descriptions = guiaItems.map(item => item.descricao);
          descToProductCode = await matchDescriptionsToPlanos(descriptions, appUrl, token);
          console.log(`[BA360 BG] ${clientCode} fallback: matched ${Object.keys(descToProductCode).length}/${descriptions.length} descriptions to planos`);
        }

        // Step 3d: Generate records - if Guia items available, create one record per item per parcela
        if (guiaItems && guiaItems.length > 0) {
          for (const p of filteredParcelas) {
            for (const item of guiaItems) {
              const productCode = descToProductCode[item.descricao] || '';
              const row = mapGuiaItemToRecord(p, item, productCode, cab, customer, clientCode);
              if (row) allRows.push(row);
            }
          }
        } else {
          // Fallback: no Guia available, use generic parcela mapping (as before)
          for (const p of filteredParcelas) {
            const row = mapParcelaToRecord(p, cab, customer, clientCode);
            if (row) allRows.push(row);
          }
        }
      } catch (e) {
        console.warn(`[BA360 BG] ${clientCode} fallback: erro detalhe NF ${cab.codocumento}:`, e.message);
      }
    }

    if (allRows.length === 0) {
      return { success: false, error: 'Fallback: NFs encontradas mas sem parcelas no período' };
    }

    console.log(`[BA360 BG] ${clientCode} fallback: ${allRows.length} registros extraídos via NF Consulta`);
    return { success: true, rows: allRows, rowCount: allRows.length, fallback: true };

  } catch (e) {
    console.error(`[BA360 BG] ${clientCode} fallback erro:`, e);
    return { success: false, error: `Fallback erro: ${e.message}` };
  }
}

// Compute a wide emissão start date: 2 years before dateFrom
// This ensures we capture NFs issued before the requested period
// but with parcelas (vencimento) within the period.
function computeWideEmissaoDe(dateFrom) {
  // dateFrom is in YYYYMMDD format (e.g., "20260101")
  const year = parseInt(dateFrom.substring(0, 4));
  const wideYear = year - 2;
  // Always start from Jan 1st of the wide year
  return `${wideYear}0101`;
}

// Filter parcelas whose vencimento falls within dateFrom-dateTo range
function filterParcelasByPeriod(parcelas, dateFrom, dateTo) {
  // dateFrom/dateTo are in YYYYMMDD format
  const from = parseInt(dateFrom);
  const to = parseInt(dateTo);

  return parcelas.filter(p => {
    const venc = p.cpvencimento || '';
    // cpvencimento is in dd/mm/yyyy format
    if (!venc || venc.length < 10) return false;
    const parts = venc.split('/');
    if (parts.length !== 3) return false;
    const vencNum = parseInt(parts[2] + parts[1] + parts[0]); // YYYYMMDD
    return vencNum >= from && vencNum <= to;
  });
}

// Map a pendingInvoiceDetail parcela to the same record format as parseSpreadsheetML
function mapParcelaToRecord(parcela, cabecalho, customer, clientCode) {
  // Clean values: remove quotes, trim whitespace, normalize decimals
  const clean = (val) => (val || '').replace(/^'+|'+$/g, '').trim();
  const cleanDecimal = (val) => {
    // Input: "      1.050,00" → Output: "1050.00"
    const s = (val || '').trim();
    if (!s) return '';
    // Remove thousands separator (.) and replace decimal comma with dot
    return s.replace(/\./g, '').replace(',', '.');
  };

  const vencimento = parcela.cpvencimento || '';
  const emissao = parcela.cpemissao || cabecalho.coemissao || '';

  // Derive competência from vencimento (MM/YYYY)
  let compet = '';
  if (vencimento && vencimento.length >= 10) {
    const parts = vencimento.split('/');
    if (parts.length === 3) {
      compet = parts[1] + '/' + parts[2]; // MM/YYYY
    }
  }

  return {
    cliente_fatu: clientCode,
    nome_clien: (customer.name || '').trim(),
    contrato: clean(cabecalho.codocumento || ''),
    proposta: '',
    cond_pagto: '',
    produto: clean(cabecalho.coserie || ''),
    descpro: (parcela.cpdescserv || cabecalho.counidade || '').trim(),
    quant: '1',
    un: 'UN',
    val_unit: cleanDecimal(parcela.cporiginalvalor),
    val_total: cleanDecimal(parcela.cporiginalvalor),
    per_rateio: '',
    qtd_rateio: '',
    compet: compet,
    rps: '',
    nf_eletr: clean(cabecalho.confeletronica || ''),
    emissao: emissao,
    vencto: vencimento,
    parcela: clean(parcela.cpparcela || ''),
    val_liqd: cleanDecimal(parcela.cpboletovalor || parcela.cporiginalvalor),
    mennota: '',
    source: 'rps',
  };
}

// Map a Guia item + parcela to faturamento record format (enriched with product code)
function mapGuiaItemToRecord(parcela, guiaItem, productCode, cabecalho, customer, clientCode) {
  const clean = (val) => (val || '').replace(/^'+|'+$/g, '').trim();
  const cleanDecimal = (val) => {
    const s = (val || '').trim();
    if (!s) return '';
    return s.replace(/\./g, '').replace(',', '.');
  };
  // Parse Guia decimal format: "1.854,24" or "83,65"
  const parseGuiaDecimal = (val) => {
    const s = (val || '').trim();
    if (!s) return '';
    return s.replace(/\./g, '').replace(',', '.');
  };

  const vencimento = parcela.cpvencimento || '';
  const emissao = parcela.cpemissao || cabecalho.coemissao || '';

  // Derive competência from vencimento (MM/YYYY)
  let compet = '';
  if (vencimento && vencimento.length >= 10) {
    const parts = vencimento.split('/');
    if (parts.length === 3) {
      compet = parts[1] + '/' + parts[2]; // MM/YYYY
    }
  }

  return {
    cliente_fatu: clientCode,
    nome_clien: (customer.name || '').trim(),
    contrato: clean(cabecalho.codocumento || ''),
    proposta: '',
    cond_pagto: '',
    produto: productCode || clean(cabecalho.coserie || ''),
    descpro: guiaItem.descricao || '',
    quant: guiaItem.qtde || '1',
    un: 'UN',
    val_unit: parseGuiaDecimal(guiaItem.precoUnitario),
    val_total: parseGuiaDecimal(guiaItem.valorTotal),
    per_rateio: '',
    qtd_rateio: '',
    compet: compet,
    rps: clean(cabecalho.codocumento || ''),
    nf_eletr: clean(cabecalho.confeletronica || ''),
    emissao: emissao,
    vencto: vencimento,
    parcela: clean(parcela.cpparcela || ''),
    val_liqd: '', // Will be calculated server-side or left empty (individual item doesn't have boleto value)
    mennota: '',
    source: 'rps',
  };
}

// ========== Token Validation ==========
async function validateToken(token, appUrl) {
  try {
    const res = await fetch(`${appUrl}/api/totvs-extension/session-status`, {
      headers: { 'Authorization': `Bearer ${token}` }
    });
    if (res.ok) {
      const data = await res.json();
      return { valid: true, email: data.email };
    }
    return { valid: false, error: `HTTP ${res.status}` };
  } catch (e) {
    return { valid: false, error: e.message };
  }
}

// ========== SpreadsheetML Parser ==========
function parseCells(rowContent) {
  const cells = [];
  const cellRegex = /<Cell(?:\s+ss:Index="(\d+)")?[^>]*>(?:<Data[^>]*>([\s\S]*?)<\/Data>)?<\/Cell>/g;
  let cellMatch;
  let currentIndex = 0;

  while ((cellMatch = cellRegex.exec(rowContent)) !== null) {
    const explicitIndex = cellMatch[1] ? parseInt(cellMatch[1]) - 1 : currentIndex;
    while (cells.length < explicitIndex) cells.push('');
    cells.push((cellMatch[2] || '').trim());
    currentIndex = cells.length;
  }

  return cells;
}

function parseSpreadsheetML(xmlText) {
  const records = [];
  const rowRegex = /<Row[^>]*>([\s\S]*?)<\/Row>/g;
  const rawRows = [];
  let match;

  while ((match = rowRegex.exec(xmlText)) !== null) rawRows.push(match[1]);

  if (rawRows.length < 3) return records;

  const headerCells = parseCells(rawRows[1]);
  const headers = headerCells.map(h => h.toUpperCase().trim());

  const colMap = {};
  headers.forEach((h, i) => { colMap[h] = i; });

  for (let r = 2; r < rawRows.length; r++) {
    const cells = parseCells(rawRows[r]);
    if (cells.length === 0) continue;

    const get = (name) => {
      const idx = colMap[name];
      return idx !== undefined ? (cells[idx] || '') : '';
    };

    const clienteFatu = get('CLIEN_FATU') || get('CLIENTE');
    if (!clienteFatu) continue;

    records.push({
      cliente_fatu: clienteFatu,
      nome_clien: get('NOME_CLIEN') || get('NOME'),
      contrato: get('CONTRATO') || get('NUM_CONTRATO'),
      proposta: get('PROPOSTA'),
      cond_pagto: get('COND_PAGTO'),
      produto: get('PRODUTO') || get('COD_PRODUTO'),
      descpro: get('DESCPRO') || get('DESC_PRODUTO'),
      quant: get('QUANT') || get('QUANTIDADE'),
      un: get('UN') || get('UNIDADE'),
      val_unit: get('VAL_UNIT') || get('VALOR_UNITARIO'),
      val_total: get('VAL_TOTAL') || get('VALOR_TOTAL') || get('TOTAL'),
      per_rateio: get('PER_RATEIO'),
      qtd_rateio: get('QTD_RATEIO'),
      compet: get('COMPET') || get('COMPETENCIA') || get('MES_REF'),
      rps: get('RPS'),
      nf_eletr: get('NF_ELETR') || get('NUM_NF') || get('NF'),
      emissao: get('EMISSAO') || get('DT_EMISSAO'),
      vencto: get('VENCTO') || get('DT_VENCTO') || get('VENCIMENTO'),
      parcela: get('PARCELA'),
      val_liqd: get('VAL_LIQD') || get('VALOR_LIQUIDO') || get('LIQUIDO'),
      mennota: get('MENNOTA'),
    });
  }

  return records;
}
