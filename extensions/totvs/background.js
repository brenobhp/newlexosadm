/**
 * ADM Lexos — TOTVS Extension Background (v5.9.14)
 *
 * v5.9.14 CHANGES:
 * - "Falha de rede no download TOTVS." em rajadas: o Chrome limita pedidos de extensões a um endereço
 *   que devolve HTTP 5xx repetidamente (net::ERR_TEMPORARILY_THROTTLED, backoff de até 15 min, chave =
 *   URL sem a query). O portal responde HTTP 500 para todo cliente sem ficha no período, então poucas
 *   dezenas desses clientes bastavam para o Chrome rejeitar na hora o download de todos os seguintes.
 *   O download agora usa um parâmetro de matriz único por pedido no caminho (";r=..."), ignorado pelo
 *   portal, de modo que a resposta de um cliente não bloqueia o download dos demais.
 * - Período sem ficha (HTTP 500 "(400)"): resposta normal e definitiva; não há mais nova tentativa.
 *   Não conta como falha de rede e nunca pausa a importação.
 *
 * v5.9.13 CHANGES:
 * - Retomada prioriza pendentes; rede/timeout voltam ao fim da fila com orçamento durável.
 * - Diagnóstico de transporte preserva name/message/etapa/tentativa/ms, sem credenciais.
 * - Atividade real, ACK autoritativo, cooldown de rede e IDs estáveis de pausa.
 *
 * v5.9.12 CHANGES:
 * - Ficha de faturamento em XLSX: o portal TOTVS passou a devolver generateBillingReportPlatDig
 *   como XLSX real (ZIP/OOXML, "PK") com cabeçalhos em português ("Cliente faturado",
 *   "Cod. produto", "Valor total"...), no lugar do SpreadsheetML 2003 (<Workbook>). O download
 *   agora é lido em bytes e os dois formatos são aceitos, gerando o mesmo formato de registros.
 * - "Cliente não localizado": createCustomerSession responde HTTP 500 com JSON de erro de negócio.
 *   Volta a ser falha apenas daquele cliente (como na v5.6.1), sem pausar a importação inteira.
 * - Valor líquido: a ficha XLSX não traz mais a coluna. Quando ausente, val_liqd = val_total × 0,9165
 *   (PIS 0,65% + COFINS 3% + INSS 2,70% + ISS 2%), a mesma regra usada em outros pontos do ADM.
 * - Período sem ficha: o portal responde HTTP 500 "Erro ao processar o download: HTTP Status Code (400)".
 *   É determinístico: uma única nova tentativa curta, sem os 20s de backoff por cliente.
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

// Billing runner is deliberately isolated: only faturamento uses the durable ledger protocol.
if (typeof importScripts === 'function') importScripts('billing-runner.js');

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
let faturamentoPreparing = false;
let faturamentoRunner = null;
let billingAttempt = null;
let billingStorageQueue = Promise.resolve();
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
    const canAutoResumeBilling = state?.type === 'faturamento' && state.status === 'paused'
      && ['network', 'totvs_download_network'].includes(state.pause?.source) && state.pause?.autoResume === true
      && Number(state.pause?.nextRetryAt || 0) <= Date.now();
    if (state && (state.status === 'running' || (state.type === 'faturamento' && state.status === 'preparing') || canAutoResumeBilling)) {
      if (state.type === 'faturamento' && !faturamentoRunning) {
        console.log('[BA360 BG] Resuming faturamento job from alarm');
        resumeFaturamentoJob(state, { automatic: true }).catch(() => console.error('[BA360 BG] Alarm faturamento falhou'));
      } else if (state.type === 'contratos' && !contratosRunning) {
        console.log('[BA360 BG] Resuming contratos job from alarm');
        resumeContratosJob(state).catch(error => console.error('[BA360 BG] Alarm contratos:', error));
      } else if (state.type === 'clientes' && !clientesRunning) {
        console.log('[BA360 BG] Resuming clientes job from alarm');
        resumeClientesJob(state).catch(error => console.error('[BA360 BG] Alarm clientes:', error));
      } else if (state.type === 'contatos' && !contatosRunning) {
        console.log('[BA360 BG] Resuming contatos job from alarm');
        resumeContatosJob(state).catch(error => console.error('[BA360 BG] Alarm contatos:', error));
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

function billingStorageWrite(operation) {
  const next = billingStorageQueue.then(operation, operation);
  billingStorageQueue = next.catch(() => {});
  return next;
}

function manualBillingPause(state) {
  const previous = state.pause?.source === 'manual' ? state.pause : null;
  const pauseId = previous?.pauseId || previous?.id || makeRunId();
  state.status = 'paused';
  state.pause = { id: pauseId, pauseId, source: 'manual', reason: 'Importação interrompida pelo usuário.',
    autoResume: false, nextRetryAt: null, at: previous?.at || Date.now() };
  if (state.activity) state.activity = { ...state.activity, phase: 'paused', updatedAt: Date.now() };
  return state;
}

function billingPublicActivity(state) {
  const activity = state?.type === 'faturamento' ? state.activity : null;
  if (!activity || !['pending', 'retry_errors', 'retry_network', 'confirming', 'paused', 'completed'].includes(activity.phase)) return null;
  const safeNumber = value => Number.isFinite(Number(value)) ? Math.max(0, Math.min(Number.MAX_SAFE_INTEGER, Math.floor(Number(value)))) : 0;
  const code = normalizeClientCode(activity.currentClient);
  return { currentClient: /^[A-Z0-9._-]{1,60}$/.test(code) ? code : null, phase: activity.phase,
    queueIndex: safeNumber(activity.queueIndex), queueTotal: safeNumber(activity.queueTotal),
    reprocessedFailures: safeNumber(activity.reprocessedFailures), totalFailures: safeNumber(activity.totalFailures),
    cycle: safeNumber(activity.cycle), updatedAt: safeNumber(activity.updatedAt) };
}

function billingPauseMetadata(state) {
  const pause = state.pause || {};
  return { pauseId: pause.pauseId || pause.id || (pause.pauseId = pause.id = makeRunId()), message: billingDiagnosticText(pause.reason || pause.message),
    autoResume: pause.autoResume === true, nextRetryAt: pause.nextRetryAt || null,
    clientCode: billingPublicActivity(state)?.currentClient || null, activity: billingPublicActivity(state) || undefined };
}

async function saveJobState(state) {
  if (state?.type === 'faturamento') {
    return billingStorageWrite(async () => {
      const stopped = await getBillingStop();
      if (billingStopMatches(stopped, state) || (billingAttempt?.cancelled && billingAttempt.state === state)) {
        manualBillingPause(state);
      }
      if (state.pause?.source === 'network' && Number(state.networkResumeAttempts || 0) >= 3) {
        state.pause.autoResume = false;
        state.pause.nextRetryAt = null;
        state.pause.reason = 'Tentativas automáticas esgotadas. Verifique a conexão e retome pelo ADM.';
      }
      if (state.pause?.source === 'totvs_download_network' && Number(state.downloadNetworkResumeAttempts || 0) >= 3) {
        state.pause.autoResume = false;
        state.pause.nextRetryAt = null;
        state.pause.reason = 'Três ciclos automáticos de rede TOTVS esgotados. Verifique o portal e retome pelo ADM.';
      }
      if (state.pause) {
        state.pause.pauseId = state.pause.pauseId || state.pause.id || makeRunId();
        state.pause.id = state.pause.pauseId;
      }
      return writeJobState(state);
    });
  }
  return writeJobState(state);
}

async function writeJobState(state) {
  return new Promise((resolve, reject) => {
    chrome.storage.local.set({ ba360_job_state: state }, () => {
      if (chrome.runtime.lastError) reject(new Error(chrome.runtime.lastError.message || 'Falha ao salvar progresso local.'));
      else resolve();
    });
  });
}

async function clearJobState() {
  return billingStorageWrite(async () => {
    const state = await getJobState();
    if (state?.type === 'faturamento' && billingStopMatches(await getBillingStop(), state)) return;
    return new Promise(resolve => chrome.storage.local.remove(['ba360_job_state'], resolve));
  });
}

function getBillingStop() {
  return new Promise(resolve => chrome.storage.local.get(['ba360_billing_stop'], r => resolve(r.ba360_billing_stop || null)));
}

function billingStopMatches(stop, state) {
  if (!stop || !state || state.type !== 'faturamento') return false;
  if (stop.runId) return stop.runId === state.runId;
  if (stop.requestId) return stop.requestId === state.requestId;
  if (stop.attemptId) return stop.attemptId === state.localAttemptId;
  return !stop.jobId || stop.jobId === state.jobId;
}

function getStoredConfig() {
  return new Promise((resolve) => {
    chrome.storage.local.get(['ba360cfg', 'ba360_token', 'ba360_app_url'], (result) => {
      let cfg = result.ba360cfg;
      if (typeof cfg === 'string') {
        try { cfg = JSON.parse(cfg); } catch (_) { cfg = null; }
      }
      cfg = cfg && typeof cfg === 'object' ? cfg : {};
      // ba360cfg is current source. Legacy keys remain only for existing non-billing flows.
      resolve({
        token: cfg.token || cfg.admToken || cfg.ba360_token || result.ba360_token || null,
        appUrl: cfg.appUrl || cfg.app_url || cfg.baseUrl || result.ba360_app_url || null
      });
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
      startFaturamentoJob(msg.clients, msg.dateFrom, msg.dateTo, null, null, msg.useFallback !== false, msg.requestId)
        .then(result => sendResponse({ ...result, requestId: msg.requestId }))
        .catch(err => sendResponse({ success: false, error: err.message, requestId: msg.requestId }));
      return true;

    case 'GENERATE_BATCH':
      console.log('[BA360 BG] GENERATE_BATCH (legacy):', { clients: msg.clients?.length });
      startFaturamentoJob(msg.clients, msg.dateFrom, msg.dateTo, msg.appUrl, msg.token, msg.useFallback !== false, msg.requestId)
        .then(result => sendResponse({ ...result, requestId: msg.requestId }))
        .catch(err => sendResponse({ success: false, error: err.message, requestId: msg.requestId }));
      return true;

    case 'ABORT_GENERATION':
      console.log('[BA360 BG] ABORT faturamento requested');
      abortFaturamento(msg).then(sendResponse).catch(() => sendResponse({ success: false, requestId: msg.requestId,
        jobId: msg.jobId || null, error: 'Não foi possível persistir a parada local.' }));
      return true;

    case 'RESUME_FATURAMENTO_WITH_CONFIG':
      resumeFaturamentoWithPlan(msg.plan, msg.appUrl, msg.requestId)
        .then(result => sendResponse({ ...result, requestId: msg.requestId }))
        .catch(error => sendResponse({ success: false, requestId: msg.requestId, error: error.message || 'Falha ao retomar faturamento.' }));
      return true;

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
      getStoredConfig().then(sendResponse);
      return true;

    case 'SAVE_CONFIG':
      chrome.storage.local.set({
        ba360cfg: { token: msg.token, appUrl: msg.appUrl, updatedAt: Date.now() },
        // Compatibility for non-billing extension paths until those receive their own migration.
        ba360_token: msg.token,
        ba360_app_url: msg.appUrl
      }, () => {
        console.log('[BA360 BG] Config saved, appUrl:', msg.appUrl);
        sendResponse({ success: true });
      });
      return true;

    case 'VALIDATE_TOKEN':
      validateToken(msg.token, msg.appUrl).then(sendResponse);
      return true;

    case 'GET_CURRENT_JOB_ID':
      getJobState().then(state => {
        const billing = !msg.jobType || msg.jobType === 'faturamento' || msg.requestId !== undefined;
        const active = state && ['running', 'preparing'].includes(state.status);
        const matches = !billing || (state?.type === 'faturamento' && billingAttempt && !billingAttempt.cancelled
          && billingAttempt.state?.jobId === state.jobId && (!msg.requestId || state.requestId === msg.requestId));
        sendResponse({ jobId: active && matches ? state.jobId : null,
          requestId: msg.requestId, jobType: state?.type || null, status: state?.status || null });
      });
      return true;

    case 'GET_STATUS':
      getJobState().then(state => {
        sendResponse({
          jobId: state?.jobId || null,
          isRunning: faturamentoRunning || contratosRunning || clientesRunning || contatosRunning,
          abortRequested: faturamentoAbort || contratosAbort || clientesAbort || contatosAbort,
          empoderaAuth: !!(empoderaAuthState.hasAuthorization || empoderaAuthState.hasToken),
          activity: billingPublicActivity(state),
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
      resumeFaturamentoJob(state, { automatic: true }).catch(() => {});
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
      error: hasAuth ? null : 'Sessão Empodera não detectada. Atualize a extensão para v5.9.14, recarregue o Empodera e verifique a conexão.' };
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

// ========== FATURAMENTO JOB (ledger v5.9.14) ==========
function getFaturamentoRunner() {
  if (faturamentoRunner) return faturamentoRunner;
  if (!self.BA360BillingRunner || typeof self.BA360BillingRunner.create !== 'function') {
    throw new Error('Executor de faturamento não carregado. Recarregue a extensão.');
  }
  const attempt = billingAttempt;
  faturamentoRunner = self.BA360BillingRunner.create({
    fetch: (...args) => fetch(...args),
    getConfig: getStoredConfig, // Every ADM request reads current chrome.storage config.
    saveState: saveJobState,
    clearState: clearJobState,
    download: (clientCode, dateFrom, dateTo, retries) => downloadForClient(clientCode, dateFrom, dateTo, retries, attempt?.controller.signal),
    fallback: (clientCode, dateFrom, dateTo, appUrl) => fallbackNFConsulta(clientCode, dateFrom, dateTo, appUrl, attempt?.controller.signal),
    cancelDownload: () => attempt?.controller.abort(),
    isAbortRequested: () => attempt ? attempt.cancelled : faturamentoAbort,
    onActivity: active => { faturamentoRunning = active; },
    log: console,
  });
  return faturamentoRunner;
}

function makeRunId() {
  const bytes = new Uint32Array(2);
  if (self.crypto && typeof self.crypto.getRandomValues === 'function') self.crypto.getRandomValues(bytes);
  else { bytes[0] = Math.floor(Math.random() * 0xffffffff); bytes[1] = Date.now() >>> 0; }
  return `run_${Date.now()}_${bytes[0].toString(36)}${bytes[1].toString(36)}`;
}

async function pauseLegacyFaturamentoState(state) {
  state.status = 'paused';
  state.pause = {
    source: 'legacy_upgrade',
    reason: 'Importação legada sem runId. Reinicie pelo ADM para criar ledger seguro.',
    autoResume: false,
    at: Date.now()
  };
  await saveJobState(state);
  return { success: false, paused: true, jobId: state.jobId || null, error: state.pause.reason };
}

function beginBillingAttempt(requestId, jobId) {
  if (billingAttempt || faturamentoPreparing || faturamentoRunning) return null;
  faturamentoPreparing = true; // Acquired before config/storage/probe awaits, including resume.
  faturamentoAbort = false;
  const attempt = { requestId, jobId, id: makeRunId(), state: null, cancelled: false, controller: new AbortController() };
  attempt.finished = new Promise(resolve => { attempt.resolveFinished = resolve; });
  billingAttempt = attempt;
  faturamentoRunner = null; // No active old attempt can be reset by a duplicate START.
  getFaturamentoRunner().resetCancellation();
  return attempt;
}

function endBillingAttempt(attempt) {
  attempt.resolveFinished?.();
  if (billingAttempt !== attempt) return;
  billingAttempt = null;
  faturamentoPreparing = false;
}

function billingStoppedResult(attempt) {
  return { success: false, paused: true, aborted: true, status: 'paused',
    requestId: attempt.requestId, jobId: attempt.state?.jobId || attempt.jobId || null,
    runId: attempt.state?.runId, error: 'Importação interrompida pelo usuário.' };
}

async function authorizeBillingAttempt(attempt, state, explicitResume = false) {
  const stop = await getBillingStop();
  if (attempt.cancelled) return false;
  const identity = state || { type: 'faturamento', requestId: attempt.requestId, jobId: attempt.jobId, localAttemptId: attempt.id };
  if (billingStopMatches(stop, identity)) {
    if (!explicitResume || (attempt.requestId && stop?.requestId === attempt.requestId)) {
      attempt.cancelled = true;
      attempt.controller.abort();
      return false;
    }
  }
  // Only a new user attempt/plan clears a previous stop; never an old continuation.
  await billingStorageWrite(() => {
    if (attempt.cancelled) return;
    return new Promise(resolve => chrome.storage.local.remove(['ba360_billing_stop'], resolve));
  });
  return !attempt.cancelled;
}

async function abortFaturamento(msg) {
  const attempt = billingAttempt;
  const identityMatches = attempt && (!msg.requestId || msg.requestId === attempt.requestId)
    && (!msg.jobId || !attempt.state?.jobId && !attempt.jobId || msg.jobId === (attempt.state?.jobId || attempt.jobId));
  if (attempt && !identityMatches) return { success: false, ignored: true, requestId: msg.requestId, jobId: msg.jobId || null };
  if (identityMatches) {
    attempt.cancelled = true;
    faturamentoAbort = true;
    attempt.controller.abort();
    getFaturamentoRunner().cancel();
    // Nothing has been dispatched to the ADM yet; late config/probe continuations are fenced.
    if (!attempt.state) endBillingAttempt(attempt);
  }
  const persisted = await billingStorageWrite(async () => {
    const state = attempt?.state || await getJobState();
    const target = state?.type === 'faturamento' && (!msg.jobId || state.jobId === msg.jobId)
      && (!msg.requestId || state.requestId === msg.requestId);
    const stop = { source: 'manual', autoResume: false, at: Date.now(),
      requestId: msg.requestId || attempt?.requestId || (target ? state.requestId : undefined),
      jobId: msg.jobId || (target ? state.jobId : null), runId: target ? state.runId : undefined, attemptId: attempt?.id };
    await new Promise((resolve, reject) => chrome.storage.local.set({ ba360_billing_stop: stop }, () => {
      if (chrome.runtime.lastError) reject(new Error('Falha ao persistir parada.')); else resolve();
    }));
    if (target) await writeJobState(manualBillingPause(state));
    return { success: true, requestId: msg.requestId, jobId: stop.jobId };
  });
  // Do not tell the ADM it can restart while the canceled create is still settling its ACK.
  // Waiting here is outside the storage queue: runner cleanup can persist and finish normally.
  if (identityMatches) await attempt.finished;
  const state = attempt?.state || await getJobState();
  const target = state?.type === 'faturamento' && (!msg.jobId || state.jobId === msg.jobId)
    && (!msg.requestId || state.requestId === msg.requestId);
  let serverPaused = !target || !state.jobId;
  if (target && state.jobId && state.runId) {
    const result = await getFaturamentoRunner().request(state, '/api/totvs-extension/complete-job', {
      method: 'POST', allowOnAbort: true, maxAttempts: 1, timeoutMs: 5000,
      body: { jobId: state.jobId, runId: state.runId, paused: true, aborted: true, reason: 'manual', ...billingPauseMetadata(state) }
    });
    serverPaused = result.kind === 'ok' && result.data?.success === true && result.data?.status === 'paused';
  }
  return { ...persisted, status: 'paused', serverPaused, jobId: target ? state.jobId : persisted.jobId };
}

async function pauseBillingPreparation(attempt, source, reason) {
  const state = attempt.state;
  if (!state) return source === 'manual' ? billingStoppedResult(attempt)
    : { success: false, paused: true, authSource: source, error: reason, requestId: attempt.requestId };
  state.status = 'paused';
  const previous = state.pause?.source === source ? state.pause : null;
  const pauseId = previous?.pauseId || previous?.id || makeRunId();
  state.pause = { id: pauseId, pauseId, source, reason, autoResume: false, nextRetryAt: null, at: previous?.at || Date.now() };
  if (state.activity) state.activity = { ...state.activity, phase: 'paused', updatedAt: Date.now() };
  await saveJobState(state);
  if (!state.creationPending) {
    await getFaturamentoRunner().request(state, '/api/totvs-extension/complete-job', {
      method: 'POST', allowOnAbort: true, maxAttempts: 1, timeoutMs: 5000,
      body: { jobId: state.jobId, runId: state.runId, paused: true, reason: source,
        ...billingPauseMetadata(state), ...(source === 'manual' ? { aborted: true } : {}) }
    });
  }
  return attempt.cancelled ? billingStoppedResult(attempt) : { success: false, paused: true, status: 'paused',
    jobId: state.jobId, runId: state.runId, error: reason, authSource: source };
}

async function validateBillingAttempt(attempt) {
  const result = await checkTotvsSession(attempt.controller.signal);
  if (attempt.cancelled) return pauseBillingPreparation(attempt, 'manual', 'Importação interrompida pelo usuário.');
  if (!result.loggedIn) return pauseBillingPreparation(attempt, 'totvs_session', 'Sessão TOTVS não validada. Faça login no suporte TOTVS e retome a importação.');
  return null;
}

async function createBillingJob(attempt) {
  const state = attempt.state;
  if (attempt.cancelled) return pauseBillingPreparation(attempt, 'manual', 'Importação interrompida pelo usuário.');
  const created = await getFaturamentoRunner().request(state, '/api/totvs-extension/create-job', {
    method: 'POST', allowOnAbort: true, maxAttempts: 1, timeoutMs: 25000,
    body: { jobId: state.jobId, runId: state.runId, clientCodes: state.originalClients || state.clients,
      totalClients: state.totalClients, dateFrom: state.dateFrom, dateTo: state.dateTo, useFallback: state.useFallback }
  });
  const confirmed = created.kind === 'ok' && created.data?.success === true
    && created.data?.jobId === state.jobId && created.data?.runId === state.runId;
  if (confirmed) state.creationPending = false; // Keep ACK even when the user stopped during create.
  if (attempt.cancelled) return pauseBillingPreparation(attempt, 'manual', 'Importação interrompida pelo usuário.');
  if (!confirmed) {
    const source = created.kind === 'auth' ? 'adm_token' : created.kind === 'network' ? 'network' : 'server';
    state.status = 'paused';
    state.pause = { source, reason: created.error || 'ADM não confirmou criação com jobId/runId esperado.',
      autoResume: source === 'network', nextRetryAt: source === 'network' ? Date.now() + 30000 : null, at: Date.now() };
    await saveJobState(state);
    return { success: false, paused: true, jobId: state.jobId, runId: state.runId, error: state.pause.reason };
  }
  state.status = 'running';
  state.pause = null;
  await saveJobState(state);
  if (attempt.cancelled) return pauseBillingPreparation(attempt, 'manual', 'Importação interrompida pelo usuário.');
  return null;
}

async function startFaturamentoJob(clients, dateFrom, dateTo, appUrl, _ignoredToken, useFallback = true, requestId) {
  const attempt = beginBillingAttempt(requestId);
  if (!attempt) return { success: false, error: 'Já existe importação de faturamento em preparação ou execução.' };
  try {
    if (!await authorizeBillingAttempt(attempt)) return billingStoppedResult(attempt);
    const current = await getJobState();
    if (attempt.cancelled) return billingStoppedResult(attempt);
    if (current && ['running', 'preparing'].includes(current.status)) {
      return { success: false, error: `Há importação ${current.type || 'ativa'} pendente. Retome, conclua ou cancele antes de iniciar outra.` };
    }
    const safeClients = [...new Set(sanitizeClientCodes(clients).map(code => code.replace(/\.0+$/, '')))];
    if (!safeClients.length) return { success: false, error: 'Nenhum código de cliente válido para faturamento.' };
    const config = await getStoredConfig();
    if (attempt.cancelled) return billingStoppedResult(attempt);
    if (!config.token || !(config.appUrl || appUrl)) return { success: false, error: 'Token ADM não configurado na extensão. Configure primeiro.' };
    const invalidSession = await validateBillingAttempt(attempt);
    if (invalidSession) return invalidSession;
    attempt.state = { schemaVersion: 2, type: 'faturamento', status: 'preparing', creationPending: true,
      requestId, localAttemptId: attempt.id, jobId: `job_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`, runId: makeRunId(),
      clients: safeClients, originalClients: safeClients, totalClients: safeClients.length,
      dateFrom, dateTo, useFallback: useFallback !== false, appUrl: config.appUrl || appUrl,
      index: 0, successCount: 0, errorCount: 0, totalRecords: 0, inFlight: null, pause: null, startedAt: Date.now() };
    await saveJobState(attempt.state); // Persist selection/runId before create; never recreate after a lost ACK.
    const failure = await createBillingJob(attempt);
    if (failure) return failure;
    return await getFaturamentoRunner().run(attempt.state, { reconcile: false });
  } finally { endBillingAttempt(attempt); }
}

async function resumeFaturamentoJob(state, options = {}) {
  const attempt = beginBillingAttempt(state?.requestId, state?.jobId);
  if (!attempt) return { success: false, error: 'Faturamento já está em execução.' };
  attempt.state = state;
  try {
    if (!await authorizeBillingAttempt(attempt, state)) return pauseBillingPreparation(attempt, 'manual', 'Importação interrompida pelo usuário.');
    if (options.automatic && state?.status === 'paused' && (!['network', 'totvs_download_network'].includes(state.pause?.source)
      || state.pause?.autoResume !== true || Number(state.pause?.nextRetryAt || 0) > Date.now())) {
      return { success: false, paused: true, jobId: state.jobId, error: state.pause?.reason };
    }
    if (!state?.runId) return await pauseLegacyFaturamentoState(state || { type: 'faturamento' });
    const downloadCooldown = state.status === 'paused' && state.pause?.source === 'totvs_download_network';
    if (downloadCooldown) {
      state.downloadNetworkResumeAttempts = Number(state.downloadNetworkResumeAttempts || 0) + (options.automatic ? 1 : 0);
      state.consecutiveNetworkFailures = 0;
    } else state.networkResumeAttempts = Number(state.networkResumeAttempts || 0) + (options.automatic ? 1 : 0);
    const invalidSession = await validateBillingAttempt(attempt);
    if (invalidSession) return invalidSession;
    if (state.creationPending) {
      const failure = await createBillingJob(attempt);
      if (failure) return failure;
    }
    if (attempt.cancelled) return await pauseBillingPreparation(attempt, 'manual', 'Importação interrompida pelo usuário.');
    return await getFaturamentoRunner().run(state, { reconcile: true });
  } finally { endBillingAttempt(attempt); }
}

async function resumeFaturamentoWithPlan(plan, requestedAppUrl, requestId) {
  if (!plan?.jobId || !plan.runId || !Array.isArray(plan.clients)) return { success: false, error: 'Plano de retomada de faturamento inválido.' };
  const attempt = beginBillingAttempt(requestId, plan.jobId);
  if (!attempt) return { success: false, error: 'Faturamento já está em execução.' };
  try {
    const existing = await getJobState();
    if (attempt.cancelled) return billingStoppedResult(attempt);
    if (existing && ['running', 'preparing'].includes(existing.status) && existing.jobId !== plan.jobId) {
      return { success: false, error: `Há importação ${existing.type || 'ativa'} pendente. Retome, conclua ou cancele antes de iniciar outra.` };
    }
    const config = await getStoredConfig();
    if (attempt.cancelled) return billingStoppedResult(attempt);
    if (!config.token || !(config.appUrl || requestedAppUrl)) return { success: false, error: 'Token ADM não configurado na extensão. Configure primeiro.' };
    const clients = sanitizeClientCodes(plan.clients);
    attempt.state = { schemaVersion: 2, type: 'faturamento', status: 'running', requestId,
      localAttemptId: attempt.id, jobId: plan.jobId, runId: plan.runId, clients, originalClients: clients, restrictSelection: true,
      totalClients: Number(plan.totalClients || clients.length), dateFrom: plan.dateFrom, dateTo: plan.dateTo,
      useFallback: plan.useFallback !== false, appUrl: config.appUrl || requestedAppUrl,
      index: 0, successCount: Number(plan.successCount || 0), errorCount: Number(plan.errorCount || 0), totalRecords: Number(plan.totalRecords || 0),
      clientStates: Array.isArray(plan.clientStates) ? plan.clientStates : [],
      inFlight: existing?.jobId === plan.jobId && clients.includes(existing.inFlight?.clientCode) ? existing.inFlight : null,
      pendingPauseHistory: existing?.jobId === plan.jobId ? existing.pendingPauseHistory || [] : [],
      pauseHistory: existing?.jobId === plan.jobId ? existing.pauseHistory || [] : [],
      pendingDiagnostics: existing?.jobId === plan.jobId ? existing.pendingDiagnostics || [] : [],
      pause: null, networkResumeAttempts: 0, downloadNetworkResumeAttempts: 0, resumedAt: Date.now() };
    if (!await authorizeBillingAttempt(attempt, attempt.state, true)) return await pauseBillingPreparation(attempt, 'manual', 'Importação interrompida pelo usuário.');
    await saveJobState(attempt.state);
    const invalidSession = await validateBillingAttempt(attempt);
    if (invalidSession) return invalidSession;
    return await getFaturamentoRunner().run(attempt.state, { reconcile: true });
  } finally { endBillingAttempt(attempt); }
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
const TOTVS_PROBE_PATH = '/api/public/2.0/users/getCurrent';
const TOTVS_VALIDATION_TIMEOUT_MS = 8000;

function isLoginHtml(text) {
  return /<!doctype\s+html|<html\b|<form\b[^>]*(?:login|signin)|type\s*=\s*["']password["']|SAMLRequest|SAMLResponse|window\.location[^;]*(?:login|sso)/i.test(String(text || ''));
}

function isTotvsAuthResponse(response) {
  if (!response || [0, 301, 302, 303, 307, 308, 401, 403].includes(response.status)
    || ['opaqueredirect', 'opaque'].includes(response.type)) return true;
  if (!response.url) return false;
  try {
    const url = new URL(response.url);
    return url.origin !== API_BASE || /(?:^|\/)(?:login|signin|sign-in|sso|saml|oauth|authorize|auth|idp)(?:\/|\.|$)/i.test(url.pathname);
  } catch (_) { return true; }
}

async function checkTotvsSession(signal) {
  const status = (loggedIn, reason) => ({ loggedIn, validated: loggedIn, checkedAt: Date.now(), reason });
  try {
    // Fluig documented current-user endpoint. Public portal pages/cookies are not authentication evidence.
    // https://api.fluig.com/old/resource_UserRest.html — GET /2.0/users/getCurrent
    const res = await fetchWithTimeout(`${API_BASE}${TOTVS_PROBE_PATH}`, {
      credentials: 'include', redirect: 'manual', cache: 'no-store', signal,
      headers: { Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest' }
    }, TOTVS_VALIDATION_TIMEOUT_MS);
    if (isTotvsAuthResponse(res)) return status(false, 'login_required');
    if (!res.ok) return status(false, 'validation_failed');
    const text = await res.text();
    if (isLoginHtml(text) || !/application\/(?:[\w.-]+\+)?json/i.test(res.headers.get('content-type') || '')) {
      return status(false, 'public_or_login_response');
    }
    const data = JSON.parse(text);
    const user = data && data.content;
    const login = typeof user?.login === 'string' ? user.login.trim() : '';
    const id = Number(user?.id);
    const guest = /^(?:guest|anonymous|anonimo|anônimo|public|publico|público|unauthenticated)(?:$|[.@_-])/i.test(login);
    const authenticated = user && !Array.isArray(user) && Number.isSafeInteger(id) && id > 0
      && !!login && !guest && user.isActive !== false && user.authenticated !== false
      && !['ERROR', 'WARN'].includes(String(data.message?.type || '').toUpperCase());
    return status(!!authenticated, authenticated ? 'authenticated_user' : 'no_authenticated_identity');
  } catch (error) {
    return status(false, signal?.aborted ? 'cancelled' : error?.name === 'TimeoutError' ? 'validation_timeout' : 'validation_failed');
  }
}

function throwIfBillingCancelled(signal) {
  if (signal?.aborted) {
    const error = new Error('Importação interrompida.');
    error.name = 'AbortError';
    throw error;
  }
}

function billingSleep(ms, signal) {
  throwIfBillingCancelled(signal);
  return new Promise((resolve, reject) => {
    const finish = () => { signal?.removeEventListener('abort', abort); resolve(); };
    const timer = setTimeout(finish, ms);
    const abort = () => { clearTimeout(timer); signal?.removeEventListener('abort', abort);
      const error = new Error('Importação interrompida.'); error.name = 'AbortError'; reject(error); };
    signal?.addEventListener('abort', abort, { once: true });
  });
}

// ========== Download for a single client (with retry for 5xx errors) ==========
// v5.3.0: Increased timeout (60s), more retries (5), aggressive backoff (5s/15s/30s/45s)
function getBackoffMs(attempt) {
  // Exponential backoff: 5s, 15s, 30s, 45s, 60s
  const delays = [5000, 15000, 30000, 45000, 60000];
  return delays[Math.min(attempt - 1, delays.length - 1)];
}

async function fetchWithTimeout(url, options = {}, timeoutMs = 60000) {
  const signal = options.signal;
  throwIfBillingCancelled(signal);
  const controller = new AbortController();
  const startedAt = Date.now();
  let transportStage = 'headers';
  let httpStatus;
  let timer, cancel;
  const stopped = new Promise((_, reject) => {
    const fail = name => { controller.abort(); const error = new Error(name === 'TimeoutError' ? 'Timeout TOTVS.' : 'Importação interrompida.');
      error.name = name; reject(error); };
    cancel = () => fail('AbortError');
    signal?.addEventListener('abort', cancel, { once: true });
    timer = setTimeout(() => fail('TimeoutError'), timeoutMs);
  });
  try {
    // Bound headers AND body; Promise.race also rejects a transport ignoring AbortSignal.
    return await Promise.race([stopped, (async () => {
      const response = await fetch(url, { ...options, signal: controller.signal });
      throwIfBillingCancelled(signal);
      httpStatus = response.status;
      transportStage = 'body';
      // v5.9.12: read bytes, not text — the billing report is now a binary XLSX and text() corrupts it.
      const bytes = new Uint8Array(await response.arrayBuffer());
      throwIfBillingCancelled(signal);
      let decoded = null;
      const text = async () => { if (decoded === null) decoded = new TextDecoder('utf-8').decode(bytes); return decoded; };
      return { ok: response.ok, status: response.status, headers: response.headers, url: response.url, type: response.type,
        bytes, text, json: async () => JSON.parse(await text()) };
    })()]);
  } catch (error) {
    if (error && typeof error === 'object') {
      try {
        error.totvsTransportStage = transportStage;
        error.totvsElapsedMs = Math.max(0, Date.now() - startedAt);
        if (Number.isFinite(httpStatus)) error.totvsHttpStatus = httpStatus;
      } catch (_) { /* Preserve the original exception even if it is immutable. */ }
    }
    throw error;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', cancel);
  }
}

function totvsSessionFailure(expired = true, error = 'Sessão TOTVS não validada. Faça login e retome.') {
  return { success: false, expired, sessionFailed: true, error };
}

async function readTotvsJson(response, signal) {
  throwIfBillingCancelled(signal);
  const text = await response.text();
  throwIfBillingCancelled(signal);
  if (isTotvsAuthResponse(response) || isLoginHtml(text)) {
    const error = new Error('Sessão TOTVS expirada.'); error.totvsSession = true; throw error;
  }
  const data = JSON.parse(text);
  if (!data?.content || typeof data.content !== 'object' || Array.isArray(data.content)
    || String(data.message?.type || '').toUpperCase() === 'ERROR') {
    throw new Error('Resposta TOTVS não confirmou conteúdo autenticado.');
  }
  return data;
}

function billingDiagnosticText(value, maxLength = 400) {
  return String(value || '').replace(/https?:\/\/\S+/gi, '[URL omitida]')
    .replace(/Bearer\s+[^\s,;]+/gi, 'Bearer [omitido]')
    .replace(/(?:authorization|cookie)\s*["']?\s*[:=]\s*[^\r\n]*/gi, '[credencial omitida]')
    .replace(/(?:token|password|senha|secret|api[_-]?key)\s*["']?\s*[:=]\s*(?:"[^"]*"|'[^']*'|[^\s,;]+)/gi, '[credencial omitida]')
    .replace(/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g, '[JWT omitido]')
    .replace(/[\t\r\n]+/g, ' ').slice(0, maxLength);
}

function billingTransportDiagnostic(error, stage, attempt, startedAt) {
  return {
    name: billingDiagnosticText(error?.name || 'Error', 80),
    message: billingDiagnosticText(error?.message || error || 'Falha de transporte'),
    stage, attempt, elapsedMs: Number.isFinite(error?.totvsElapsedMs) ? error.totvsElapsedMs : Math.max(0, Date.now() - startedAt),
    at: Date.now(),
    ...(error?.totvsTransportStage ? { transportStage: error.totvsTransportStage } : {}),
    ...(Number.isFinite(error?.totvsHttpStatus) ? { status: error.totvsHttpStatus } : {}),
  };
}

// v5.9.14: Chrome throttles extension requests per URL (query ignored) after repeated HTTP 5xx answers, and the
// portal answers HTTP 500 for every client without a report in the period. A matrix parameter, ignored by the
// portal (JAX-RS), gives each request its own path so one client's answer cannot block the next downloads.
let billingDownloadSeq = 0;
function billingDownloadPath(clientCode, attempt) {
  const code = String(clientCode || '').replace(/[^A-Za-z0-9]/g, '').slice(0, 24) || 'x';
  billingDownloadSeq = (billingDownloadSeq + 1) % 1679616;
  return `${DOWNLOAD_PATH};r=${code}-${Number(attempt) || 1}-${Date.now().toString(36)}${billingDownloadSeq.toString(36)}`;
}

async function downloadForClient(clientCode, dateFrom, dateTo, maxRetries = 2, signal) {
  const retries = Math.max(1, Math.min(3, Number(maxRetries) || 2));
  let stage = 'session';
  const diagnostics = [];
  for (let attempt = 1; attempt <= retries; attempt++) {
    throwIfBillingCancelled(signal);
    const attemptStartedAt = Date.now();
    try {
      stage = 'session';
      const sessionRes = await fetchWithTimeout(`${API_BASE}${SESSION_PATH}`, {
        method: 'POST', credentials: 'include', redirect: 'manual', signal,
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'X-Requested-With': 'XMLHttpRequest' },
        body: `customerCode=${encodeURIComponent(clientCode)}`
      });
      if (isTotvsAuthResponse(sessionRes)) return totvsSessionFailure();
      const sessionText = await sessionRes.text();
      if (isLoginHtml(sessionText)) return totvsSessionFailure();
      // v5.9.12: parse the body BEFORE looking at the HTTP status. TOTVS answers a business error such as
      // "Cliente não localizado" with HTTP 500 + JSON; that must fail one client, not pause the whole import.
      let sessionJson = null;
      try { sessionJson = JSON.parse(sessionText); } catch (_) { sessionJson = null; }
      const sessionError = !!sessionJson && typeof sessionJson === 'object'
        && (sessionJson.content === 'ERROR' || String(sessionJson.message?.type || '').toUpperCase() === 'ERROR');
      if (sessionError) {
        const rawMessage = typeof sessionJson.message === 'string' ? sessionJson.message
          : typeof sessionJson.message?.message === 'string' ? sessionJson.message.message : '';
        const message = rawMessage.replace(/[\t\r\n]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 500);
        const authError = /sess[aã]o|autentica|login|unauthor|expirad|access denied/i.test(message);
        const clientError = /(?:cliente|c[oó]digo).{0,60}(?:n[aã]o (?:encontrad|localizad|exist)|inv[aá]lid|inexistente)/i.test(message);
        if (authError) return totvsSessionFailure(true, 'Sessão TOTVS expirada. Faça login e retome.');
        if (clientError) {
          // A business error is not evidence of logout. Revalidate before advancing this one client.
          const session = await checkTotvsSession(signal);
          throwIfBillingCancelled(signal);
          if (session.loggedIn && session.validated) return { success: false, clientFailed: true, error: message };
          return totvsSessionFailure();
        }
      }
      if (!sessionRes.ok) {
        if (sessionRes.status >= 500 && attempt < retries) { await billingSleep(getBackoffMs(attempt), signal); continue; }
        return totvsSessionFailure(false, `Conexão TOTVS indisponível: HTTP ${sessionRes.status}.`);
      }
      if (!sessionJson || typeof sessionJson !== 'object') return totvsSessionFailure(false, 'TOTVS não confirmou criação da sessão do cliente.');
      if (sessionError) return totvsSessionFailure(false, 'TOTVS recusou criação da sessão do cliente.');
      if (sessionJson.content === undefined || sessionJson.content === null || sessionJson.content === false) {
        return totvsSessionFailure(false, 'TOTVS não confirmou sessão do cliente.');
      }
      await billingSleep(500, signal);
      stage = 'download';
      const dlRes = await fetchWithTimeout(`${API_BASE}${billingDownloadPath(clientCode, attempt)}?ini=${encodeURIComponent(dateFrom)}&end=${encodeURIComponent(dateTo)}`, {
        method: 'GET', credentials: 'include', redirect: 'manual', signal,
        headers: { Accept: '*/*', 'X-Requested-With': 'XMLHttpRequest' }
      });
      if (isTotvsAuthResponse(dlRes)) return totvsSessionFailure();
      // v5.9.12: current portal format — real XLSX (ZIP). Checked on bytes, before any text decoding.
      if (isXlsxBytes(dlRes.bytes) && (dlRes.ok || dlRes.status >= 500)) {
        throwIfBillingCancelled(signal);
        let rows;
        try { rows = await parseBillingXlsx(dlRes.bytes); }
        catch (parseError) {
          throwIfBillingCancelled(signal);
          return { success: false, error: `Ficha TOTVS (XLSX) ilegível: ${String(parseError?.message || parseError).slice(0, 200)}` };
        }
        throwIfBillingCancelled(signal);
        return { success: true, rows, rowCount: rows.length };
      }
      const text = await dlRes.text();
      if (isLoginHtml(text) || /text\/html/i.test(dlRes.headers.get('content-type') || '')) return totvsSessionFailure();
      const spreadsheet = /<Workbook\b/i.test(text) && /<Worksheet\b/i.test(text);
      if (spreadsheet && (dlRes.ok || dlRes.status >= 500)) {
        throwIfBillingCancelled(signal);
        const rows = parseSpreadsheetML(text);
        return { success: true, rows, rowCount: rows.length };
      }
      // v5.9.12: when there is no report for the period the portal answers HTTP 500 with the text
      // "Erro ao processar o download: HTTP Status Code (400)".
      // v5.9.14: it is a normal, deterministic answer (many clients have no report): no retry at all.
      if (!dlRes.ok && /HTTP Status Code \(400\)/i.test(text)) {
        return { success: false, retryable: false, errorKind: 'permanent',
          error: 'TOTVS não gerou ficha para o período (sem faturamento no período ou período recusado pelo portal).' };
      }
      if (dlRes.status === 429 || dlRes.status >= 500) {
        const error = Object.assign(new Error(`Download TOTVS HTTP ${dlRes.status}.`), { name: 'HTTPError', totvsHttpStatus: dlRes.status, totvsTransportStage: 'response' });
        diagnostics.push(billingTransportDiagnostic(error, 'download', attempt, attemptStartedAt));
        return { success: false, error: error.message, retryable: true, errorKind: 'network', diagnostics };
      }
      return { success: false, error: dlRes.ok ? 'TOTVS retornou arquivo vazio ou inválido.' : `Download TOTVS HTTP ${dlRes.status}.`, retryable: dlRes.status >= 500 };
    } catch (error) {
      throwIfBillingCancelled(signal);
      if (error.totvsSession) return totvsSessionFailure();
      diagnostics.push(billingTransportDiagnostic(error, stage, attempt, attemptStartedAt));
      // Download transport retries are durable queue cycles in the runner, not 5s/15s sleeps on one client.
      if (stage === 'download') return { success: false,
        error: error.name === 'TimeoutError' ? 'Timeout TOTVS.' : 'Falha de rede no download TOTVS.',
        retryable: true, errorKind: error.name === 'TimeoutError' ? 'timeout' : 'network', diagnostics };
      if (attempt < retries) { await billingSleep(getBackoffMs(attempt), signal); continue; }
      return { ...totvsSessionFailure(false, 'Não foi possível estabelecer sessão TOTVS após tentativas limitadas.'), diagnostics };
    }
  }
  return totvsSessionFailure(false, 'Tentativas TOTVS esgotadas.');
}

// ========== Guia de Atendimento - Fetch & Parse ==========
// Fetches the "Guia de Atendimento e Relacionamento" HTML page for a given RPS
// and extracts the item breakdown (description, qty, unit price, total)

async function fetchGuiaItems(clientCode, rpsNumero, empresa, filial, store, signal) {
  try {
    throwIfBillingCancelled(signal);
    // Build URL: /portal/p/10098/autoatendimento_document_visualizer?a=2&b={client}&c={rps}&d={empresa+filial}&e={store}
    const paramD = (empresa || '00') + (filial || '');
    const paramE = store || '00';
    const url = `${API_BASE}/portal/p/10098/autoatendimento_document_visualizer?a=2&b=${clientCode}&c=${rpsNumero}&d=${paramD}&e=${paramE}`;
    
    console.log(`[BA360 BG] Guia: buscando itens`);
    
    const res = await fetchWithTimeout(url, {
      method: 'GET',
      credentials: 'include',
      signal,
      headers: {
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Referer': `${API_BASE}/portal/p/10098/autoatendimento_nf_consulta_reimpressao`
      }
    }, 30000);
    
    if (isTotvsAuthResponse(res)) {
      const error = new Error('Sessão TOTVS expirada.'); error.totvsSession = true; throw error;
    }
    if (!res.ok) {
      console.warn(`[BA360 BG] ${clientCode} Guia: HTTP ${res.status}`);
      return null;
    }
    
    const html = await res.text();
    throwIfBillingCancelled(signal);
    if (isTotvsAuthResponse(res) || /type\s*=\s*["']password["']|SAMLRequest|SAMLResponse|<form[^>]*(?:login|signin)/i.test(html)) {
      const error = new Error('Sessão TOTVS expirada.'); error.totvsSession = true; throw error;
    }
    return parseGuiaHTML(html);
  } catch (e) {
    throwIfBillingCancelled(signal);
    if (e.totvsSession) throw e;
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
async function matchDescriptionsToPlanos(descriptions, appUrl, token, signal) {
  try {
    const res = await fetchWithTimeout(`${appUrl}/api/totvs-extension/match-planos`, {
      method: 'POST',
      signal,
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`
      },
      body: JSON.stringify({ descriptions })
    }, 25000);
    if (!res.ok) return {};
    const data = await res.json();
    throwIfBillingCancelled(signal);
    return data.matches || {};
  } catch (e) {
    throwIfBillingCancelled(signal);
    console.warn('[BA360 BG] matchDescriptionsToPlanos erro:', e.message);
    return {};
  }
}

// ========== NF Consulta Fallback ==========
// When generateBillingReportPlatDig fails, try extracting data via NF Consulta endpoints

async function fallbackNFConsulta(clientCode, dateFrom, dateTo, requestedAppUrl, signal) {
  console.log(`[BA360 BG] ${clientCode} fallback: tentando NF Consulta...`);
  try {
    // Session already created by downloadForClient, go directly to NF endpoints
    // Small pause to let TOTVS stabilize after the failed download attempt
    await billingSleep(300, signal);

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
      redirect: 'manual', signal,
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        'X-Requested-With': 'XMLHttpRequest',
        'Referer': `${API_BASE}/portal/p/10098/autoatendimento_nf_consulta_reimpressao`
      },
      body: headerParams.toString()
    }, 60000);

    let cabecalho = [];
    if (isTotvsAuthResponse(headerRes)) return totvsSessionFailure();
    if (headerRes.ok) {
      const headerData = await readTotvsJson(headerRes, signal);
      if (!Array.isArray(headerData.content.cabecalho)) return totvsSessionFailure(false, 'Fallback TOTVS não confirmou lista de NFs.');
      cabecalho = headerData.content.cabecalho;
    } else {
      // Try nextPayment as alternative (no period filter but gets recent NFs)
      console.log(`[BA360 BG] ${clientCode} fallback: header falhou (${headerRes.status}), tentando nextPayment...`);
      const npRes = await fetchWithTimeout(`${API_BASE}${NF_NEXT_PAYMENT_PATH}`, {
        method: 'GET',
        credentials: 'include',
        redirect: 'manual', signal,
        headers: {
          'X-Requested-With': 'XMLHttpRequest',
          'Referer': `${API_BASE}/portal/p/10098/autoatendimento_nf_consulta_reimpressao`
        }
      }, 60000);
      if (isTotvsAuthResponse(npRes)) return totvsSessionFailure();
      if (!npRes.ok) {
        return totvsSessionFailure(false, `Fallback indisponível: HTTP ${npRes.status}.`);
      }
      const npData = await readTotvsJson(npRes, signal);
      if (!Array.isArray(npData.content.cabecalho)) return totvsSessionFailure(false, 'Fallback TOTVS não confirmou lista de NFs.');
      cabecalho = npData.content.cabecalho;
    }

    if (!cabecalho || cabecalho.length === 0) {
      return { success: false, error: 'Fallback: nenhuma NF encontrada no período' };
    }

    console.log(`[BA360 BG] ${clientCode} fallback: ${cabecalho.length} NFs encontradas, buscando detalhes...`);

    // Get appUrl and token from storage for match-planos endpoint
    const config = await getStoredConfig();
    throwIfBillingCancelled(signal);
    const appUrl = config.appUrl || requestedAppUrl || '';
    const token = config.token || '';

    // Step 3: For each NF, get pendingInvoiceDetail to extract values
    const allRows = [];
    const guiaCache = {}; // Cache Guia results by RPS number to avoid duplicate fetches
    
    for (let i = 0; i < cabecalho.length; i++) {
      const cab = cabecalho[i];
      await billingSleep(300, signal); // Small delay between detail requests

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

      try {
        const detailRes = await fetchWithTimeout(`${API_BASE}${NF_DETAIL_PATH}`, {
          method: 'POST',
          credentials: 'include',
          redirect: 'manual', signal,
          headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'Accept': 'application/json, text/javascript, */*; q=0.01',
            'X-Requested-With': 'XMLHttpRequest',
            'Referer': `${API_BASE}/portal/p/10098/autoatendimento_nf_consulta_reimpressao`
          },
          body: JSON.stringify(detailPayload)
        }, 60000);

        if (isTotvsAuthResponse(detailRes)) return totvsSessionFailure();
        if (!detailRes.ok) {
          return totvsSessionFailure(false, `Fallback detalhe indisponível: HTTP ${detailRes.status}.`);
        }

        const detailData = await readTotvsJson(detailRes, signal);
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
          await billingSleep(500, signal); // Delay before Guia request
          guiaItems = await fetchGuiaItems(clientCode, rpsNumero, empresa, filial, store, signal);
          guiaCache[rpsNumero] = guiaItems; // Cache (even null to avoid re-fetching)
        } else {
          guiaItems = guiaCache[rpsNumero] || null;
        }

        // Step 3c: If Guia items found, match descriptions to planos
        let descToProductCode = {};
        if (guiaItems && guiaItems.length > 0 && appUrl && token) {
          const descriptions = guiaItems.map(item => item.descricao);
          descToProductCode = await matchDescriptionsToPlanos(descriptions, appUrl, token, signal);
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
        throwIfBillingCancelled(signal);
        if (e.totvsSession) return totvsSessionFailure();
        return totvsSessionFailure(false, 'Fallback TOTVS interrompido por resposta não validada.');
      }
    }

    if (allRows.length === 0) {
      return { success: false, error: 'Fallback: NFs encontradas mas sem parcelas no período' };
    }

    console.log(`[BA360 BG] ${clientCode} fallback: ${allRows.length} registros extraídos via NF Consulta`);
    return { success: true, rows: allRows, rowCount: allRows.length, fallback: true };

  } catch (e) {
    throwIfBillingCancelled(signal);
    return e.totvsSession ? totvsSessionFailure() : totvsSessionFailure(false, 'Fallback TOTVS indisponível ou resposta inválida.');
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

// ========== XLSX (OOXML) Parser — v5.9.12 ==========
// The TOTVS portal now serves the billing report as a real XLSX: a ZIP holding xl/sharedStrings.xml and
// xl/worksheets/sheet1.xml. No library: ZIP central directory + DecompressionStream('deflate-raw').
const XLSX_MAX_ENTRY_BYTES = 64 * 1024 * 1024;

function isXlsxBytes(bytes) {
  return !!bytes && bytes.length > 22 && bytes[0] === 0x50 && bytes[1] === 0x4B && bytes[2] === 0x03 && bytes[3] === 0x04;
}

async function inflateRawBytes(data) {
  const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function readZipTextEntries(bytes, wanted) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocd = -1;
  const lowest = Math.max(0, bytes.length - 22 - 65535);
  for (let i = bytes.length - 22; i >= lowest; i--) {
    if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('diretório ZIP não encontrado');
  const count = view.getUint16(eocd + 10, true);
  let pointer = view.getUint32(eocd + 16, true);
  const decoder = new TextDecoder('utf-8');
  const entries = {};
  for (let i = 0; i < count; i++) {
    if (pointer + 46 > bytes.length || view.getUint32(pointer, true) !== 0x02014b50) throw new Error('diretório ZIP corrompido');
    const method = view.getUint16(pointer + 10, true);
    const compressedSize = view.getUint32(pointer + 20, true);
    const uncompressedSize = view.getUint32(pointer + 24, true);
    const nameLength = view.getUint16(pointer + 28, true);
    const extraLength = view.getUint16(pointer + 30, true);
    const commentLength = view.getUint16(pointer + 32, true);
    const localOffset = view.getUint32(pointer + 42, true);
    const name = decoder.decode(bytes.subarray(pointer + 46, pointer + 46 + nameLength));
    pointer += 46 + nameLength + extraLength + commentLength;
    if (!wanted(name)) continue;
    if (uncompressedSize > XLSX_MAX_ENTRY_BYTES) throw new Error(`entrada ${name} grande demais`);
    if (localOffset + 30 > bytes.length || view.getUint32(localOffset, true) !== 0x04034b50) throw new Error(`entrada ${name} corrompida`);
    const start = localOffset + 30 + view.getUint16(localOffset + 26, true) + view.getUint16(localOffset + 28, true);
    if (start + compressedSize > bytes.length) throw new Error(`entrada ${name} truncada`);
    const data = bytes.subarray(start, start + compressedSize);
    if (method === 0) entries[name] = decoder.decode(data);
    else if (method === 8) entries[name] = decoder.decode(await inflateRawBytes(data));
    else throw new Error(`compressão ${method} não suportada`);
  }
  return entries;
}

function decodeXmlText(value) {
  return String(value || '')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function xlsxInlineText(xml) {
  let out = '';
  const withoutPhonetic = String(xml || '').replace(/<rPh\b[\s\S]*?<\/rPh>/g, '');
  const textRegex = /<t\b[^>]*>([\s\S]*?)<\/t>/g;
  let match;
  while ((match = textRegex.exec(withoutPhonetic)) !== null) out += decodeXmlText(match[1]);
  return out;
}

function xlsxColumnIndex(reference) {
  const letters = (/^([A-Z]+)/i.exec(reference || '') || [])[1];
  if (!letters) return -1;
  let index = 0;
  for (const ch of letters.toUpperCase()) index = index * 26 + (ch.charCodeAt(0) - 64);
  return index - 1;
}

// Returns the first worksheet as an array of rows, each an array of trimmed cell strings.
async function readXlsxGrid(bytes) {
  const entries = await readZipTextEntries(bytes, name => name === 'xl/sharedStrings.xml' || /^xl\/worksheets\/[^/]+\.xml$/i.test(name));
  const sheetName = Object.keys(entries).filter(name => name !== 'xl/sharedStrings.xml')
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))[0];
  if (!sheetName) throw new Error('planilha não encontrada no XLSX');

  const shared = [];
  const sharedRegex = /<si\b[^>]*>([\s\S]*?)<\/si>|<si\b[^>]*\/>/g;
  let match;
  while ((match = sharedRegex.exec(entries['xl/sharedStrings.xml'] || '')) !== null) shared.push(xlsxInlineText(match[1] || ''));

  const grid = [];
  const rowRegex = /<row\b[^>]*>([\s\S]*?)<\/row>/g;
  while ((match = rowRegex.exec(entries[sheetName])) !== null) {
    const cells = [];
    const cellRegex = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
    let cell;
    while ((cell = cellRegex.exec(match[1])) !== null) {
      const attrs = cell[1] || '';
      const body = cell[2] || '';
      const reference = (/\br="([^"]+)"/.exec(attrs) || [])[1];
      const type = (/\bt="([^"]+)"/.exec(attrs) || [])[1] || 'n';
      const column = xlsxColumnIndex(reference);
      const index = column >= 0 ? column : cells.length;
      const raw = (/<v\b[^>]*>([\s\S]*?)<\/v>/.exec(body) || [])[1];
      let value = '';
      if (type === 's') value = raw === undefined ? '' : (shared[Number(raw)] ?? '');
      else if (type === 'inlineStr') value = xlsxInlineText(body);
      else if (raw !== undefined) value = decodeXmlText(raw);
      while (cells.length < index) cells.push('');
      cells[index] = String(value).trim();
    }
    grid.push(cells);
  }
  return grid;
}

function normalizeBillingHeader(value) {
  return String(value || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase()
    .replace(/[^A-Z0-9]+/g, ' ').trim();
}

// "4.925,70" -> "4925.70" (same dot-decimal the server already receives). Values without a comma are kept.
function billingDecimal(value) {
  const text = String(value || '').trim();
  if (!text || !text.includes(',')) return text;
  return text.replace(/\./g, '').replace(',', '.');
}

// The new portal report has no net-value column. Business rule (same one used elsewhere in the ADM):
// Líquido = Bruto × 0,9165 — PIS 0,65% + COFINS 3% + INSS 2,70% + ISS 2% = 8,35%.
const BILLING_NET_PER_10000 = 9165;
function billingNetFromGross(grossValue) {
  const text = String(grossValue || '').trim();
  const gross = Number(text);
  if (!text || !Number.isFinite(gross)) return '';
  const grossCents = Math.round(gross * 100);
  return (Math.round(grossCents * BILLING_NET_PER_10000 / 10000) / 100).toFixed(2);
}

// Numeric date cell (Excel serial) -> dd/mm/yyyy. Text dates are kept as the portal wrote them.
function billingDate(value) {
  const text = String(value || '').trim();
  if (!/^\d{5}(?:\.\d+)?$/.test(text)) return text;
  const date = new Date(Date.UTC(1899, 11, 30) + Math.floor(Number(text)) * 86400000);
  const pad = n => String(n).padStart(2, '0');
  return `${pad(date.getUTCDate())}/${pad(date.getUTCMonth() + 1)}/${date.getUTCFullYear()}`;
}

// Maps a grid (title row, header row, data rows) to the record format of parseSpreadsheetML.
// Accepts both the new Portuguese headers and the legacy column codes.
function mapBillingGrid(grid) {
  const records = [];
  const clientHeaders = ['CLIENTE FATURADO', 'CLIEN FATU', 'CLIENTE'];
  let headerIndex = -1;
  for (let r = 0; r < Math.min(grid.length, 10); r++) {
    if (grid[r].some(cell => clientHeaders.includes(normalizeBillingHeader(cell)))) { headerIndex = r; break; }
  }
  if (headerIndex < 0) {
    if (grid.length < 3) return records; // Title/header only: no billing in the period.
    throw new Error('cabeçalho "Cliente faturado" não encontrado');
  }

  const colMap = {};
  grid[headerIndex].forEach((header, index) => {
    const key = normalizeBillingHeader(header);
    if (key && colMap[key] === undefined) colMap[key] = index; // First wins ("CNPJ" appears twice).
  });
  const legacy = colMap['DESCPRO'] !== undefined || colMap['CLIEN FATU'] !== undefined;

  for (let r = headerIndex + 1; r < grid.length; r++) {
    const cells = grid[r];
    if (!cells || cells.length === 0) continue;
    const get = (...names) => {
      for (const name of names) {
        const index = colMap[name];
        if (index !== undefined && cells[index]) return cells[index];
      }
      return '';
    };

    const clienteFatu = get('CLIENTE FATURADO', 'CLIEN FATU', 'CLIENTE').replace(/\.0+$/, '');
    if (!clienteFatu) continue;

    // New format: "Quantidade" holds "2 UN" / "0 HH". Legacy: QUANT and UN are separate columns.
    const quantityRaw = get('QUANTIDADE', 'QUANT');
    const quantityParts = /^(-?[\d.,]+)\s*(.*)$/.exec(quantityRaw);
    const quant = quantityParts ? billingDecimal(quantityParts[1]) : quantityRaw;
    const un = get('UN', 'UNIDADE') || (quantityParts ? quantityParts[2].trim() : '');

    const valTotal = billingDecimal(get('VALOR TOTAL', 'VAL TOTAL', 'TOTAL'));
    // Net value: the file's own column when it exists (legacy), otherwise Bruto × 0,9165.
    const valLiqd = billingDecimal(get('VALOR LIQUIDO', 'VAL LIQD', 'LIQUIDO')) || billingNetFromGross(valTotal);

    records.push({
      cliente_fatu: clienteFatu,
      nome_clien: get('RAZAO SOCIAL', 'NOME CLIEN', 'NOME'),
      contrato: get('COD DO CONTRATO', 'CODIGO DO CONTRATO', 'CONTRATO', 'NUM CONTRATO'),
      proposta: get('PROPOSTA'),
      cond_pagto: get('COND PAGAMENTO', 'CONDICAO DE PAGAMENTO', 'COND PAGTO'),
      // New format: "Cod. produto" = code and "Produto" = description. Legacy: PRODUTO = code, DESCPRO = description.
      produto: legacy ? get('PRODUTO', 'COD PRODUTO') : get('COD PRODUTO', 'CODIGO DO PRODUTO', 'COD DO PRODUTO'),
      descpro: legacy ? get('DESCPRO', 'DESC PRODUTO') : get('PRODUTO', 'DESCRICAO DO PRODUTO', 'DESC PRODUTO', 'DESCRICAO'),
      quant,
      un,
      val_unit: billingDecimal(get('VALOR UNITARIO DO ITEM', 'VALOR UNITARIO', 'VAL UNIT')),
      val_total: valTotal,
      per_rateio: billingDecimal(get('RATEIO', 'PER RATEIO')),
      qtd_rateio: billingDecimal(get('QTD RATEIO')),
      compet: get('COMPETENCIA', 'COMPET', 'MES REF'),
      rps: get('RPS'),
      nf_eletr: get('NF E', 'NF ELETR', 'NUM NF', 'NF'),
      emissao: billingDate(get('EMISSAO', 'DT EMISSAO')),
      vencto: billingDate(get('VENCIMENTO', 'VENCTO', 'DT VENCTO')),
      parcela: get('PARCELA'),
      val_liqd: valLiqd,
      mennota: get('MENSAGEM NF E', 'MENNOTA', 'MENSAGEM'),
    });
  }
  return records;
}

async function parseBillingXlsx(bytes) {
  return mapBillingGrid(await readXlsxGrid(bytes));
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
