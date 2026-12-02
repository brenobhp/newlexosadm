/* ADM Lexos — TOTVS billing runner v5.9.13.
 * Classic service-worker script. Exposes a dependency-injected runner for MV3 and VM tests.
 */
(function attachBillingRunner(global) {
  'use strict';

  const ADM_TIMEOUT_MS = 25_000;
  const ADM_RETRIES = 3;
  const HEARTBEAT_MS = 30_000;
  const MAX_STORED_PAYLOAD_BYTES = 8 * 1024 * 1024;
  const MAX_DOWNLOAD_CYCLES = 3;
  const NETWORK_PAUSE_STREAK = 5;
  const MAX_AUTO_RESUMES = 3;
  const MAX_PENDING_DIAGNOSTICS = 100;

  // Same conservative legacy classification as shared/billingImport.ts (classic JS cannot import TS).
  function classifyError(error, kind) {
    if (['network', 'timeout', 'permanent', 'unknown'].includes(String(kind))) return kind;
    const text = typeof error === 'string' ? error : '';
    if (/timeout|tempo.{0,20}(?:esgot|limite)/i.test(text)) return 'timeout';
    if (/falha de rede|failed to fetch|network|download totvs http (?:429|5\d\d)/i.test(text)) return 'network';
    if (/TOTVS n[aã]o gerou ficha|cliente n[aã]o (?:localizado|encontrado)|arquivo vazio ou inv[aá]lido|XLSX\) ileg[ií]vel/i.test(text)) return 'permanent';
    return 'unknown';
  }

  function resumePriority(client) {
    if (String(client.status).toLowerCase() === 'pending') return 0;
    return classifyError(client.error, client.errorKind) === 'permanent' ? 2 : 1;
  }

  function asError(value, fallback) {
    if (typeof value === 'string' && value.trim()) return value.trim();
    if (value && typeof value.error === 'string' && value.error.trim()) return value.error.trim();
    if (value && typeof value.message === 'string' && value.message.trim()) return value.message.trim();
    return fallback;
  }

  function parseJson(text) {
    try { return { ok: true, value: JSON.parse(text) }; }
    catch (_) { return { ok: false, value: null }; }
  }

  function baseUrl(value) {
    return String(value || '').replace(/\/$/, '');
  }

  function pauseReason(source, message, autoResume, now, extra) {
    return {
      source,
      reason: message,
      autoResume: autoResume === true,
      nextRetryAt: autoResume ? now() + 30_000 : null,
      at: now(),
      ...(extra || {})
    };
  }

  function isTerminalStatus(status) {
    return ['completed', 'completed_with_errors', 'aborted'].includes(String(status || '').toLowerCase());
  }

  function createBillingRunner(deps) {
    if (!deps || typeof deps.fetch !== 'function' || typeof deps.getConfig !== 'function' ||
        typeof deps.saveState !== 'function' || typeof deps.clearState !== 'function' ||
        typeof deps.download !== 'function') {
      throw new Error('Dependências de faturamento incompletas.');
    }

    const sleep = deps.sleep || (ms => new Promise(resolve => setTimeout(resolve, ms)));
    const now = deps.now || (() => Date.now());
    const random = deps.random || Math.random;
    const setIntervalFn = deps.setInterval || setInterval;
    const clearIntervalFn = deps.clearInterval || clearInterval;
    const log = deps.log || console;
    let running = false;
    let cancelled = false;
    const controllers = new Set();
    const waiters = new Set();
    let activeControl = null;

    function uniqueId(state, label) {
      state.attemptSequence = Number(state.attemptSequence || 0) + 1;
      return `${state.runId}:${label}:${now()}:${state.attemptSequence}:${random().toString(36).slice(2, 10)}`;
    }

    function queueDiagnostic(state, clientCode, entry) {
      if (entry.diagnosticQueued || !entry.result?.diagnostics?.length) return true;
      const diagnosticId = entry.attemptId || (entry.attemptId = uniqueId(state, 'diagnostic'));
      const runId = entry.runId || state.retryBudgetRunId || state.runId;
      if (!state.pendingDiagnostics.some(event => event.diagnosticId === diagnosticId && event.runId === runId)) {
        // Never evict an unacknowledged event. A full outbox applies backpressure before another download.
        if (state.pendingDiagnostics.length >= MAX_PENDING_DIAGNOSTICS) return false;
        state.pendingDiagnostics.push({ jobId: state.jobId, runId, clientCode, diagnosticId,
          errorKind: classifyError(entry.result.error, entry.result.errorKind), diagnostics: entry.result.diagnostics.slice(-12) });
      }
      entry.diagnosticQueued = true;
      return true;
    }

    function initialize(state) {
      state.pendingDiagnostics = Array.isArray(state.pendingDiagnostics) ? state.pendingDiagnostics : [];
      // Upgrade legacy deferrals before a reconciliation/new run can replace or remove them.
      for (const [code, entry] of Object.entries(state.deferredDownloads || {})) queueDiagnostic(state, code, entry);
      if (state.retryBudgetRunId && state.retryBudgetRunId !== state.runId) {
        state.downloadRetryCounts = {};
        state.deferredClients = [];
        state.deferredDownloads = {};
        state.pendingDownloadAttempt = null;
        state.settledClients = [];
        state.reprocessedFailureCodes = [];
        state.queueIndex = 0;
        state.queueTotal = null;
        state.totalFailures = null;
        state.autoResumeAttempts = 0;
        state.networkResumeAttempts = 0;
        state.downloadNetworkResumeAttempts = 0;
        state.consecutiveNetworkFailures = 0;
      }
      state.retryBudgetRunId = state.runId;
      state.clients = Array.isArray(state.clients) ? state.clients : [];
      state.index = Number(state.index || 0);
      state.clientStatuses = state.clientStatuses || {};
      state.errorKinds = state.errorKinds || {};
      state.clientRecordCounts = state.clientRecordCounts || {};
      for (const client of state.clientStates || []) {
        if (!state.clientStatuses[client.code]) state.clientStatuses[client.code] = client.status;
        if (!state.errorKinds[client.code]) state.errorKinds[client.code] = classifyError(client.error, client.errorKind);
      }
      for (const code of state.clients) state.clientStatuses[code] = state.clientStatuses[code] || 'pending';
      state.downloadRetryCounts = state.downloadRetryCounts || {};
      state.deferredClients = state.deferredClients || [];
      state.deferredDownloads = state.deferredDownloads || {};
      const pending = state.pendingDownloadAttempt;
      if (pending && !pending.status) {
        // Legacy markers preceded dispatch without reserving the budget. A matching deferral proves
        // its response was already processed; otherwise conservatively consume the interrupted call.
        if (state.inFlight || state.deferredDownloads[pending.clientCode]?.attemptId === pending.attemptId) {
          state.pendingDownloadAttempt = null;
        } else {
          pending.status = 'reserved';
          pending.runId = state.runId;
          pending.attempt = Math.min(MAX_DOWNLOAD_CYCLES, Number(state.downloadRetryCounts[pending.clientCode] || 0) + 1);
          state.downloadRetryCounts[pending.clientCode] = pending.attempt;
        }
      }
      state.settledClients = state.settledClients || [];
      state.reprocessedFailureCodes = state.reprocessedFailureCodes || [];
      state.pendingPauseHistory = state.pendingPauseHistory || [];
      state.pauseHistory = state.pauseHistory || [];
      state.queueIndex = Number(state.queueIndex || 0);
      state.queueTotal = state.queueTotal ?? state.clients.length;
      state.totalFailures = state.totalFailures ?? state.clients.filter(code => state.clientStatuses[code] === 'error').length;
      state.autoResumeAttempts = Math.min(MAX_AUTO_RESUMES, Number(state.autoResumeAttempts || 0));
      state.pendingCount = state.pendingCount ?? Math.max(0, Number(state.totalClients || state.clients.length) - Number(state.successCount || 0) - Number(state.errorCount || 0));
    }

    function activity(state, phase, clientCode, cycle) {
      state.activity = {
        currentClient: clientCode ?? null,
        phase,
        queueIndex: Number(state.queueIndex || 0),
        queueTotal: Number(state.queueTotal ?? state.clients.length),
        reprocessedFailures: (state.reprocessedFailureCodes || []).length,
        totalFailures: Number(state.totalFailures || 0),
        cycle: Math.min(MAX_DOWNLOAD_CYCLES, Number(cycle || 1)),
        updatedAt: now()
      };
      return state.activity;
    }

    function recordReprocessed(state, code) {
      if (state.clientStatuses[code] === 'error' && !state.reprocessedFailureCodes.includes(code)) state.reprocessedFailureCodes.push(code);
    }

    function setPause(state, source, message, autoResume, extra) {
      initialize(state);
      // Repeated persistence/cancellation must not mint another event for the same pause.
      if (!state.pause || state.pause.source !== source || state.pause.reason !== message) {
        const automatic = autoResume === true && state.autoResumeAttempts < MAX_AUTO_RESUMES && (source === 'totvs_download_network'
          ? Number(state.downloadNetworkResumeAttempts || 0) < MAX_AUTO_RESUMES
          : Number(state.networkResumeAttempts || 0) < MAX_AUTO_RESUMES);
        if (automatic) state.autoResumeAttempts = Math.min(MAX_AUTO_RESUMES, state.autoResumeAttempts + 1);
        state.pause = pauseReason(source, message, automatic, now, {
          pauseId: uniqueId(state, 'pause'), message, clientCode: state.activity?.currentClient ?? state.clients[state.index] ?? null,
          ...(extra || {})
        });
        state.pause.id = state.pause.pauseId;
        const event = { id: state.pause.pauseId, source, message, at: state.pause.at, runId: state.runId,
          autoResume: state.pause.autoResume, nextRetryAt: state.pause.nextRetryAt, clientCode: state.pause.clientCode };
        state.pauseHistory.push(event);
        state.pendingPauseHistory.push(event);
      } else if (extra) Object.assign(state.pause, extra);
      state.status = 'paused';
      activity(state, 'paused', state.pause.clientCode, state.activity?.cycle);
      state.pause.activity = { ...state.activity };
      return state.pause;
    }

    function isCancelled() {
      return cancelled || (typeof deps.isAbortRequested === 'function' && deps.isAbortRequested());
    }

    function cancel() {
      cancelled = true;
      for (const controller of controllers) controller.abort();
      for (const finish of [...waiters]) finish();
      if (typeof deps.cancelDownload === 'function') deps.cancelDownload();
    }

    function resetCancellation() {
      if (running) return false;
      cancelled = false;
      return true;
    }

    async function wait(ms) {
      if (isCancelled()) return;
      await new Promise((resolve, reject) => {
        const finish = () => { waiters.delete(finish); resolve(); };
        waiters.add(finish);
        Promise.resolve().then(() => sleep(ms)).then(finish, error => {
          waiters.delete(finish);
          reject(error);
        });
      });
    }

    function manualPause(state) {
      setPause(state, 'manual', 'Importação interrompida pelo usuário.', false);
      return { success: false, paused: true, aborted: true, jobId: state.jobId, runId: state.runId,
        status: 'paused', authSource: 'manual', error: state.pause.reason };
    }

    async function persist(state) {
      if (isCancelled()) manualPause(state);
      state.updatedAt = now();
      await deps.saveState(state);
      if (state.pause) {
        // Storage may disable autoResume when its background-owned budget is exhausted.
        state.pause.pauseId = state.pause.id || state.pause.pauseId;
        state.pause.message = state.pause.reason || state.pause.message;
        for (const event of [...(state.pendingPauseHistory || []), ...(state.pauseHistory || [])]) {
          if (event.id === state.pause.pauseId) {
            event.autoResume = state.pause.autoResume;
            event.nextRetryAt = state.pause.nextRetryAt;
            event.message = state.pause.message;
          }
        }
      }
    }

    async function request(state, path, options) {
      const settings = options || {};
      let lastNetworkError = 'Falha de rede ao comunicar com ADM.';

      const attempts = settings.maxAttempts || ADM_RETRIES;
      const timeoutMs = settings.timeoutMs || ADM_TIMEOUT_MS;
      for (let attempt = 1; attempt <= attempts; attempt++) {
        if ((!settings.allowOnAbort || attempt > 1) && isCancelled()) return { kind: 'aborted', error: 'Importação interrompida pelo usuário.' };
        const config = await deps.getConfig();
        const token = config && config.token;
        const appUrl = baseUrl(state.appUrl || (config && config.appUrl));
        if (!token || !appUrl) {
          return { kind: 'auth', error: 'Token ADM não configurado ou removido.' };
        }
        if (config?.appUrl && baseUrl(config.appUrl) !== appUrl) {
          return { kind: 'auth', error: 'Configure o token no mesmo endereço ADM desta importação.' };
        }

        if (!settings.allowOnAbort && isCancelled()) return { kind: 'aborted', error: 'Importação interrompida pelo usuário.' };
        const controller = new AbortController();
        if (!settings.allowOnAbort) controllers.add(controller);
        const timeout = setTimeout(() => controller.abort(), timeoutMs);
        try {
          const response = await deps.fetch(`${appUrl}${path}`, {
            method: settings.method || 'GET',
            headers: {
              Authorization: `Bearer ${token}`,
              ...(settings.body === undefined ? {} : { 'Content-Type': 'application/json' }),
              ...(settings.headers || {})
            },
            body: settings.body === undefined ? undefined : JSON.stringify(settings.body),
            signal: controller.signal
          });
          const text = await response.text();
          const json = parseJson(text);

          if (response.status === 401) return { kind: 'auth', status: 401, error: 'Credencial ADM expirada ou inválida.' };
          if (response.status === 403) return { kind: 'forbidden', status: 403, error: 'Credencial ADM sem permissão para faturamento.' };
          if (response.status === 409) {
            const message = asError(json.value, 'Execução de faturamento não está mais ativa.');
            return {
              kind: 'conflict',
              status: 409,
              conflict: /pausad|paused/i.test(message) ? 'paused' : 'stale',
              error: message
            };
          }

          if (response.ok) {
            if (!json.ok) {
              lastNetworkError = 'Resposta ADM inválida: JSON esperado (proxy ou infraestrutura).';
              if (attempt < attempts) { await wait(750 * (2 ** (attempt - 1))); continue; }
              return { kind: 'network', status: response.status, error: lastNetworkError };
            }
            return { kind: 'ok', status: response.status, data: json.value };
          }

          if (response.status === 429 || response.status >= 500) {
            lastNetworkError = asError(json.value, `ADM HTTP ${response.status}.`);
            if (attempt < attempts) {
              await wait((750 * (2 ** (attempt - 1))) + Math.floor(random() * 300));
              continue;
            }
            return { kind: 'network', status: response.status, error: lastNetworkError };
          }

          return { kind: 'permanent', status: response.status, error: asError(json.value, `ADM HTTP ${response.status}.`) };
        } catch (error) {
          if (!settings.allowOnAbort && isCancelled()) return { kind: 'aborted', error: 'Importação interrompida pelo usuário.' };
          lastNetworkError = error && error.name === 'AbortError'
            ? `Timeout ADM após ${Math.round(timeoutMs / 1000)}s.`
            : asError(error, 'Falha de rede ao comunicar com ADM.');
          if (attempt < attempts) {
            await wait((750 * (2 ** (attempt - 1))) + Math.floor(random() * 300));
            continue;
          }
          return { kind: 'network', error: lastNetworkError };
        } finally {
          clearTimeout(timeout);
          controllers.delete(controller);
        }
      }

      return { kind: 'network', error: lastNetworkError };
    }

    async function markPaused(state, source, message, autoResume, extra) {
      if (isCancelled()) {
        const result = manualPause(state);
        await persist(state);
        return result;
      }
      state.status = 'paused';
      setPause(state, source, message, autoResume, extra);
      await persist(state);
      // Outbox survives an offline/auth failure. Telemetry never invokes applyRequestFailure recursively.
      if (activeControl && !activeControl.finished && !isCancelled()) {
        await heartbeat(state, activeControl, { bestEffort: true });
      }
      return { success: false, paused: true, jobId: state.jobId, runId: state.runId, error: message, authSource: source, status: 'paused',
        autoResume: state.pause.autoResume === true, nextRetryAt: state.pause.nextRetryAt };
    }

    async function applyRequestFailure(state, result) {
      if (result.kind === 'aborted' || isCancelled()) return pauseAndComplete(state, 'manual', 'Importação interrompida pelo usuário.', { aborted: true });
      if (result.kind === 'auth') return markPaused(state, 'adm_token', result.error, false);
      if (result.kind === 'forbidden') return markPaused(state, 'forbidden', result.error, false);
      if (result.kind === 'conflict') return markPaused(state, result.conflict === 'paused' ? 'server_paused' : 'stale_run', result.error, false);
      if (result.kind === 'network') return markPaused(state, 'network', result.error, true);
      return markPaused(state, 'server', result.error || 'Resposta ADM não confirmada.', false);
    }

    async function complete(state, fields) {
      const pausing = fields && (fields.paused === true || fields.aborted === true);
      if (!pausing && (state.inFlight || state.index < state.clients.length)) {
        return { kind: 'blocked', error: 'Ainda há clientes sem ACK; complete-job não enviado.' };
      }
      return request(state, '/api/totvs-extension/complete-job', {
        method: 'POST',
        ...(pausing ? { allowOnAbort: true, maxAttempts: 1, timeoutMs: 5_000 } : {}),
        body: { jobId: state.jobId, runId: state.runId, ...(fields || {}) }
      });
    }

    async function pauseAndComplete(state, source, message, fields) {
      const paused = await markPaused(state, source, message, fields?.autoResume === true, fields?.diagnostics ? { diagnostics: fields.diagnostics } : undefined);
      const pause = state.pause;
      const result = await complete(state, { paused: true, reason: pause.source, message: pause.message,
        pauseId: pause.pauseId, autoResume: pause.autoResume, nextRetryAt: pause.nextRetryAt,
        clientCode: pause.clientCode, activity: pause.activity, diagnostics: pause.diagnostics,
        pauseHistory: state.pendingPauseHistory, ...(fields || {}), autoResume: pause.autoResume });
      if (result.kind === 'ok' && result.data?.success === true) {
        state.pendingPauseHistory = state.pendingPauseHistory.filter(event => event.id !== pause.pauseId);
        await persist(state);
      } else {
        pause.completePending = true;
        await persist(state);
      }
      return paused;
    }

    async function acknowledgeInFlight(state) {
      const payload = state.inFlight;
      if (!payload) return { kind: 'ok' };
      if (isCancelled()) return { kind: 'aborted', error: 'Importação interrompida pelo usuário.' };

      payload.metadata = payload.metadata || { errorKind: payload.error ? classifyError(payload.error) : undefined,
        activity: { ...state.activity }, attemptId: uniqueId(state, 'ack') };
      payload.deliveryAttempts = Number(payload.deliveryAttempts || 0) + 1;
      payload.isRetry = payload.deliveryAttempts > 1;
      try {
        await persist(state);
      } catch (error) {
        return { kind: 'storage', error: asError(error, 'Não foi possível persistir ACK pendente.') };
      }

      const result = await request(state, '/api/totvs-extension/receive-results', {
        method: 'POST',
        body: {
          jobId: state.jobId,
          clientCode: payload.clientCode,
          records: payload.records,
          error: payload.error,
          dateFrom: state.dateFrom,
          dateTo: state.dateTo,
          runId: state.runId,
          ...(payload.metadata || {}),
          ...(payload.isRetry ? { isRetry: true } : {})
        }
      });
      if (result.kind !== 'ok') return result;

      const data = result.data || {};
      if (data.success !== true || data.confirmed !== true || !['success', 'error'].includes(data.status)) {
        return { kind: 'protocol', error: 'ADM não confirmou o ledger deste cliente.' };
      }

      state.inFlight = null;
      state.index += 1;
      const previousStatus = state.clientStatuses[payload.clientCode] === data.status ? data.status
        : data.previousStatus || state.clientStatuses[payload.clientCode] || 'pending';
      const counts = data.counts || data;
      const previousRecords = Number(state.clientRecordCounts[payload.clientCode] || 0);
      if (previousStatus !== data.status) {
        if (previousStatus === 'success') state.successCount = Math.max(0, Number(state.successCount || 0) - 1);
        if (previousStatus === 'error') state.errorCount = Math.max(0, Number(state.errorCount || 0) - 1);
        if (previousStatus === 'pending') state.pendingCount = Math.max(0, Number(state.pendingCount || 0) - 1);
        if (data.status === 'success') state.successCount = Number(state.successCount || 0) + 1;
        else state.errorCount = Number(state.errorCount || 0) + 1;
      }
      if (data.status === 'success' && previousStatus !== 'success') {
        state.totalRecords = Math.max(0, Number(state.totalRecords || 0) - previousRecords) + Number(payload.rowCount ?? payload.records?.length ?? 0);
      }
      for (const field of ['successCount', 'errorCount', 'pendingCount', 'totalRecords', 'totalClients']) {
        if (Number.isFinite(counts[field])) state[field] = counts[field];
      }
      state.clientStatuses[payload.clientCode] = data.status;
      state.clientRecordCounts[payload.clientCode] = data.status === 'success' ? Number(data.recordCount ?? payload.rowCount ?? payload.records?.length ?? 0) : 0;
      state.errorKinds[payload.clientCode] = data.status === 'error' ? classifyError(payload.error, payload.metadata?.errorKind) : null;
      if (!state.settledClients.includes(payload.clientCode)) {
        state.settledClients.push(payload.clientCode);
        state.queueIndex += 1;
      }
      if (state.deferredDownloads[payload.clientCode]) queueDiagnostic(state, payload.clientCode, state.deferredDownloads[payload.clientCode]);
      state.deferredClients = state.deferredClients.filter(code => code !== payload.clientCode);
      delete state.deferredDownloads[payload.clientCode];
      if (data.status === 'success' && payload.error == null) {
        state.autoResumeAttempts = 0;
        state.networkResumeAttempts = 0;
        state.downloadNetworkResumeAttempts = 0;
        state.consecutiveNetworkFailures = 0;
      }
      activity(state, state.index < state.clients.length ? 'pending' : 'confirming', null, state.activity?.cycle);
      try {
        await persist(state);
      } catch (error) {
        // Server may already have committed. Keep no in-flight locally; server reconciliation will be authoritative.
        return { kind: 'storage', error: asError(error, 'ACK confirmado, mas progresso local não foi salvo.') };
      }
      if (activeControl) await heartbeat(state, activeControl);
      return { kind: 'ack', data };
    }

    async function reconcile(state) {
      initialize(state);
      if (!state.runId) return markPaused(state, 'legacy_upgrade', 'Importação legada sem runId. Reinicie pelo ADM para criar ledger seguro.', false);
      const result = await request(state, `/api/totvs-extension/job-state?jobId=${encodeURIComponent(state.jobId)}`);
      if (result.kind !== 'ok') return applyRequestFailure(state, result);

      const overview = result.data || {};
      if (!overview.runId || overview.runId !== state.runId) {
        return markPaused(state, 'stale_run', 'runId local não corresponde ao ledger do servidor.', false);
      }
      if (['paused', 'stopped'].includes(String(overview.status || '').toLowerCase())) {
        return markPaused(state, 'server_paused', overview.reason || 'Job pausado no ADM.', false);
      }
      if (isTerminalStatus(overview.status)) {
        if (Number(overview.pendingCount || 0) > 0) {
          return markPaused(state, 'server', 'ADM marcou job como finalizado com clientes ainda pendentes.', false);
        }
        if (!state.pendingDiagnostics.length) await deps.clearState();
        else await persist(state);
        return { success: true, terminal: true, jobId: state.jobId, status: overview.status,
          successCount: overview.successCount, errorCount: overview.errorCount, totalClients: overview.totalClients,
          pendingCount: overview.pendingCount, totalRecords: overview.totalRecords };
      }

      const serverClients = Array.isArray(overview.clients) ? overview.clients : null;
      if (!serverClients && Number(overview.pendingCount || 0) > 0) {
        return markPaused(state, 'server', 'ADM não retornou clientes pendentes para reconciliação segura.', false);
      }

      for (const client of serverClients || []) {
        if (!client?.code) continue;
        state.clientStatuses[String(client.code).trim()] = String(client.status || 'pending').toLowerCase();
        state.errorKinds[String(client.code).trim()] = classifyError(client.error, client.errorKind);
        state.clientRecordCounts[String(client.code).trim()] = Number(client.recordCount || 0);
      }
      const pending = (serverClients || [])
        .filter(client => client && ['pending', 'error'].includes(String(client.status || '').toLowerCase()))
        .filter(client => !state.restrictSelection || (state.originalClients || []).includes(String(client.code).trim()))
        .map((client, originalIndex) => ({ client, originalIndex }))
        .sort((a, b) => resumePriority(a.client) - resumePriority(b.client) || a.originalIndex - b.originalIndex)
        .map(entry => String(entry.client.code || '').trim())
        .filter(code => code && !state.settledClients.includes(code));
      const deferred = state.deferredClients.filter(code => pending.includes(code));
      const ordered = [...pending.filter(code => !deferred.includes(code)), ...deferred];
      // An ACK payload is always pinned and replayed idempotently, even if the previous send committed.
      state.clients = state.inFlight
        ? [state.inFlight.clientCode, ...ordered.filter(code => code !== state.inFlight.clientCode)]
        : ordered;
      state.index = 0;
      state.successCount = Number(overview.successCount || 0);
      state.errorCount = Number(overview.errorCount || 0);
      state.pendingCount = overview.pendingCount ?? Math.max(0, Number(overview.totalClients || state.totalClients || 0) - state.successCount - state.errorCount);
      state.totalRecords = Number(overview.totalRecords || 0);
      state.totalClients = overview.totalClients ?? state.totalClients;
      state.queueTotal = Math.max(Number(state.queueTotal || 0), state.queueIndex + state.clients.length);
      state.totalFailures = Math.max(Number(state.totalFailures || 0), state.clients.filter(code => state.clientStatuses[code] === 'error').length);
      state.status = 'running';
      state.pause = null;
      state.reconciledAt = now();
      await persist(state);

      if (isTerminalStatus(overview.status) && state.clients.length > 0) {
        return markPaused(state, 'server', 'ADM marcou job como finalizado com clientes ainda pendentes.', false);
      }
      return { success: true, overview };
    }

    function heartbeat(state, control, options) {
      if (isCancelled() || control.finished) return Promise.resolve();
      const settings = options || {};
      const body = JSON.parse(JSON.stringify({ jobId: state.jobId, runId: state.runId,
        activity: state.activity, ...(settings.extra || {}),
        ...(state.pendingPauseHistory.length ? { pauseHistory: state.pendingPauseHistory } : {}),
        ...(state.pause ? { pause: state.pause } : {}) }));
      const diagnostics = JSON.parse(JSON.stringify(state.pendingDiagnostics));
      const signature = JSON.stringify({ body, diagnostics });
      // One request at a time, with immutable snapshots; periodic ticks never duplicate an active send.
      if (control.heartbeatPending && control.heartbeatSignature === signature) return settings.extra?.autoResume
        ? control.heartbeatPending : Promise.resolve();
      const previous = control.heartbeatPending || Promise.resolve();
      const queued = !!control.heartbeatPending;
      control.heartbeatSignature = signature;
      const sending = previous.catch(() => {}).then(async () => {
        if (control.finished || isCancelled() || (control.stop && !settings.bestEffort)) return;
        // The outbox is part of every serialized heartbeat, not just the original deferral call.
        // Event identity retains the original run/client; transport uses the current authorized run fence.
        for (const event of diagnostics) {
          if (control.finished || isCancelled()) return;
          if (event.jobId !== body.jobId) continue; // Never transmit telemetry belonging to a different job.
          if (!state.pendingDiagnostics.some(row => row.diagnosticId === event.diagnosticId && row.runId === event.runId)) continue;
          const delivered = await request(state, '/api/totvs-extension/heartbeat', {
            method: 'POST', maxAttempts: 1, timeoutMs: 5_000, body: { ...event, jobId: body.jobId, runId: body.runId,
              ...(settings.extra?.autoResume ? { autoResume: true } : {}) }
          });
          if (control.finished || isCancelled()) return;
          if (delivered.kind === 'ok' && delivered.data?.success === true) {
            state.pendingDiagnostics = state.pendingDiagnostics.filter(row => row.diagnosticId !== event.diagnosticId || row.runId !== event.runId);
            await persist(state);
          } else break;
        }
        if (control.finished || isCancelled()) return;
        const result = await request(state, '/api/totvs-extension/heartbeat', {
          method: 'POST', maxAttempts: 1, timeoutMs: 5_000, body
        });
        if (control.finished || isCancelled()) return;
        if (result.kind === 'ok' && result.data?.success === true && (settings.bestEffort || result.data?.status === 'running')) {
          if (body.pauseHistory?.length) {
            const acknowledged = new Set(body.pauseHistory.map(event => event.id));
            state.pendingPauseHistory = state.pendingPauseHistory.filter(event => !acknowledged.has(event.id));
            await persist(state);
          }
          return result;
        }
        if (settings.bestEffort) return result;
        if (!control.stop) control.stop = result.kind === 'ok'
          ? { kind: 'protocol', error: 'Heartbeat ADM não confirmou status running.' }
          : result;
        if (typeof deps.cancelDownload === 'function') deps.cancelDownload();
        return result;
      });
      control.heartbeatPending = sending;
      sending.finally(() => { if (control.heartbeatPending === sending) control.heartbeatPending = null; }).catch(() => {});
      return queued && !settings.extra?.autoResume ? Promise.resolve() : sending;
    }

    async function run(state, options) {
      if (running) return { success: false, error: 'Faturamento já está em execução.' };
      if (!state || state.type !== 'faturamento' || !state.runId) {
        return { success: false, error: 'Estado de faturamento inválido ou legado.' };
      }

      running = true;
      if (typeof deps.onActivity === 'function') deps.onActivity(true);
      const settings = options || {};
      const control = { stop: null, finished: false };
      let heartbeatTimer = null;
      activeControl = control;

      try {
        initialize(state);
        if (isCancelled()) return pauseAndComplete(state, 'manual', 'Importação interrompida pelo usuário.', { aborted: true });
        if (settings.reconcile === true && state.pause?.source === 'totvs_download_network' && state.pause.autoResume === true) {
          // Only the exact same paused run may reopen through the fenced heartbeat endpoint.
          const resumed = await heartbeat(state, control, { extra: { autoResume: true } });
          const failure = control.stop || (!resumed || resumed.kind !== 'ok' ? resumed || { kind: 'network', error: 'Retomada ADM não confirmada.' } : null);
          if (failure?.kind === 'network') {
            const automatic = Number(state.downloadNetworkResumeAttempts || 0) < MAX_AUTO_RESUMES && state.autoResumeAttempts <= MAX_AUTO_RESUMES;
            return markPaused(state, 'totvs_download_network', state.pause.reason, automatic,
              { autoResume: automatic, nextRetryAt: automatic ? now() + HEARTBEAT_MS : null, reopenError: failure.error });
          }
          if (failure) return applyRequestFailure(state, failure);
          state.consecutiveNetworkFailures = 0;
          state.status = 'running';
          state.pause = null;
          await persist(state);
        }
        if (settings.reconcile === true) {
          const reconciled = await reconcile(state);
          if (!reconciled || reconciled.success === false) return reconciled;
          if (reconciled.terminal) return reconciled;
        }

        heartbeatTimer = setIntervalFn(() => {
          if (control.heartbeatPending || isCancelled() || control.finished) return;
          heartbeat(state, control).catch(error => {
            if (!control.finished && !control.stop) control.stop = { kind: 'network', error: asError(error, 'Heartbeat indisponível.') };
          });
        }, HEARTBEAT_MS);

        while (state.index < state.clients.length || state.inFlight) {
          if (isCancelled()) {
            return pauseAndComplete(state, 'manual', 'Importação interrompida pelo usuário.', { aborted: true });
          }
          if (control.stop) return applyRequestFailure(state, control.stop);

          if (state.inFlight) {
            recordReprocessed(state, state.inFlight.clientCode);
            activity(state, 'confirming', state.inFlight.clientCode, state.activity?.cycle);
            await persist(state);
            await heartbeat(state, control);
            if (isCancelled()) return pauseAndComplete(state, 'manual', 'Importação interrompida pelo usuário.', { aborted: true });
            if (control.stop) return applyRequestFailure(state, control.stop);
            const ack = await acknowledgeInFlight(state);
            if (ack.kind === 'ack') { await wait(800); continue; }
            if (ack.kind === 'storage') return markPaused(state, 'storage', ack.error, false);
            return applyRequestFailure(state, ack);
          }

          const clientCode = state.clients[state.index];
          const retryCount = Math.min(MAX_DOWNLOAD_CYCLES, Number(state.downloadRetryCounts[clientCode] || 0));
          const pending = state.pendingDownloadAttempt?.clientCode === clientCode && state.pendingDownloadAttempt.runId === state.runId
            ? state.pendingDownloadAttempt : null;
          const consumesAttempt = !!pending || retryCount < MAX_DOWNLOAD_CYCLES;
          const cycle = pending ? pending.attempt : Math.min(MAX_DOWNLOAD_CYCLES, retryCount + 1);
          recordReprocessed(state, clientCode);
          activity(state, retryCount > 0 ? 'retry_network' : state.clientStatuses[clientCode] === 'error' ? 'retry_errors' : 'pending',
            clientCode, cycle);
          const attemptId = pending?.attemptId || (retryCount >= MAX_DOWNLOAD_CYCLES
            ? state.deferredDownloads[clientCode]?.attemptId || uniqueId(state, 'download') : uniqueId(state, 'download'));
          await persist(state);
          await heartbeat(state, control);
          if (isCancelled()) return pauseAndComplete(state, 'manual', 'Importação interrompida pelo usuário.', { aborted: true });
          if (control.stop) return applyRequestFailure(state, control.stop);
          if (state.pendingDiagnostics.length >= MAX_PENDING_DIAGNOSTICS) return markPaused(state, 'network', 'Diagnósticos TOTVS aguardando confirmação ADM.', true);
          let downloaded;
          if (pending) {
            downloaded = pending.status === 'received' ? pending.result : {
              success: false, error: 'Download TOTVS interrompido antes de persistir a resposta.', retryable: true, errorKind: 'network'
            };
          } else if (retryCount >= MAX_DOWNLOAD_CYCLES) {
            downloaded = state.deferredDownloads[clientCode]?.result || {
              success: false, error: 'Falha de rede no download TOTVS.', retryable: true, errorKind: state.errorKinds[clientCode] || 'network'
            };
          } else {
            // Reserve durably before dispatch: an interrupted third call cannot become a fourth on restart.
            state.downloadRetryCounts[clientCode] = cycle;
            state.pendingDownloadAttempt = { runId: state.runId, clientCode, attemptId, attempt: cycle, status: 'reserved' };
            await persist(state);
            if (isCancelled()) return pauseAndComplete(state, 'manual', 'Importação interrompida pelo usuário.', { aborted: true });
            if (control.stop) return applyRequestFailure(state, control.stop);
            try {
              downloaded = await deps.download(clientCode, state.dateFrom, state.dateTo, 4);
            } catch (error) {
              downloaded = { success: false, error: asError(error, 'Falha ao baixar faturamento.'), retryable: true,
                errorKind: classifyError(asError(error, ''), error?.name === 'AbortError' || error?.name === 'TimeoutError' ? 'timeout' : undefined) };
            }
          }
          if (Array.isArray(downloaded?.diagnostics) && consumesAttempt) {
            downloaded = { ...downloaded, diagnostics: downloaded.diagnostics.map(diagnostic => ({ ...diagnostic, attempt: cycle })) };
          }
          if (consumesAttempt) {
            const received = state.pendingDownloadAttempt;
            received.status = downloaded?.aborted ? 'reserved' : 'received';
            if (!downloaded?.aborted) received.result = downloaded;
            queueDiagnostic(state, clientCode, received);
            if (new Blob([JSON.stringify(downloaded)]).size > MAX_STORED_PAYLOAD_BYTES) {
              delete received.result;
              received.status = 'reserved';
              return markPaused(state, 'storage', `Payload de ${clientCode} excede limite seguro de armazenamento local.`, false);
            }
            await persist(state);
          }

          // A completed download is persisted below even if Stop/heartbeat raced its response.
          if ((isCancelled() || downloaded?.aborted) && !downloaded?.success) return pauseAndComplete(state, 'manual', 'Importação interrompida pelo usuário.', { aborted: true });
          if (control.stop && !downloaded?.success) return applyRequestFailure(state, control.stop);
          if (downloaded && downloaded.expired) {
            state.pendingDownloadAttempt = null;
            return pauseAndComplete(state, 'totvs_session', 'Sessão TOTVS expirada. Faça login e retome a importação.', { diagnostics: downloaded.diagnostics });
          }
          if (downloaded?.sessionFailed) {
            state.pendingDownloadAttempt = null;
            return pauseAndComplete(state, 'totvs_connection', asError(downloaded, 'Conexão com o portal TOTVS indisponível. Verifique a sessão e retome.'), { diagnostics: downloaded.diagnostics });
          }

          const downloadKind = classifyError(downloaded?.error, downloaded?.errorKind);
          const networkFailure = !downloaded?.success && downloaded?.retryable !== false && ['network', 'timeout'].includes(downloadKind);
          if (networkFailure && consumesAttempt) {
            const count = cycle;
            state.consecutiveNetworkFailures = Number(state.consecutiveNetworkFailures || 0) + 1;
            state.errorKinds[clientCode] = downloadKind;
            if (state.deferredDownloads[clientCode]) queueDiagnostic(state, clientCode, state.deferredDownloads[clientCode]);
            state.deferredDownloads[clientCode] = { result: downloaded, attemptId, runId: state.runId,
              diagnosticQueued: state.pendingDownloadAttempt?.diagnosticQueued };
            state.pendingDownloadAttempt = null;
            const needsPause = state.consecutiveNetworkFailures >= NETWORK_PAUSE_STREAK;
            if (count < MAX_DOWNLOAD_CYCLES || needsPause) {
              state.clients.splice(state.index, 1);
              state.clients.push(clientCode);
              state.deferredClients = [...state.deferredClients.filter(code => code !== clientCode), clientCode];
              state.queueIndex += 1;
              state.queueTotal += 1;
              activity(state, 'retry_network', clientCode, count);
              await persist(state);
              await heartbeat(state, control);
              if (isCancelled()) return pauseAndComplete(state, 'manual', 'Importação interrompida pelo usuário.', { aborted: true });
              if (control.stop) return applyRequestFailure(state, control.stop);
              if (needsPause) return pauseAndComplete(state, 'totvs_download_network',
                'Falhas consecutivas no download TOTVS. Aguardando 30s para retomar.', { autoResume: true, diagnostics: downloaded.diagnostics });
              continue;
            }
            await persist(state); // A worker restart during final fallback must never redownload a fourth time.
          } else if (downloaded?.success || downloadKind === 'permanent') {
            state.consecutiveNetworkFailures = 0;
          }

          let result = downloaded || { success: false, error: 'TOTVS não retornou resultado.' };
          if (state.useFallback !== false && !result.success && !result.expired && !result.sessionFailed && !result.clientFailed && typeof deps.fallback === 'function') {
            try {
              result = await deps.fallback(clientCode, state.dateFrom, state.dateTo, state.appUrl);
            } catch (error) {
              result = { success: false, error: asError(error, 'Fallback TOTVS falhou.') };
            }
          }
          if ((isCancelled() || result?.aborted) && !result?.success) return pauseAndComplete(state, 'manual', 'Importação interrompida pelo usuário.', { aborted: true });
          if (control.stop && !result?.success) return applyRequestFailure(state, control.stop);
          if (result.expired) return pauseAndComplete(state, 'totvs_session', 'Sessão TOTVS expirada. Faça login e retome a importação.', { diagnostics: result.diagnostics });
          if (result.sessionFailed) return pauseAndComplete(state, 'totvs_connection', asError(result, 'Conexão com o portal TOTVS indisponível. Verifique a sessão e retome.'), { diagnostics: result.diagnostics });
          if (result.success || classifyError(result.error, result.errorKind) === 'permanent') state.consecutiveNetworkFailures = 0;

          const records = result && result.success && Array.isArray(result.rows) ? result.rows : [];
          const inFlight = {
            clientCode,
            records,
            error: result && result.success ? null : asError(result, 'Falha ao baixar faturamento no TOTVS.'),
            rowCount: records.length,
            createdAt: now(),
            deliveryAttempts: 0,
            isRetry: false,
            metadata: { errorKind: result.success ? undefined : classifyError(result.error, result.errorKind),
              diagnostics: result.diagnostics || downloaded?.diagnostics, activity: { ...activity(state, 'confirming', clientCode, cycle) }, attemptId }
          };

          let serializedBytes = 0;
          try { serializedBytes = new Blob([JSON.stringify(inFlight)]).size; }
          catch (_) { serializedBytes = JSON.stringify(inFlight).length * 2; }
          if (serializedBytes > MAX_STORED_PAYLOAD_BYTES) {
            return markPaused(state, 'storage', `Payload de ${clientCode} excede limite seguro de armazenamento local.`, false, { bytes: serializedBytes });
          }

          state.inFlight = inFlight;
          state.pendingDownloadAttempt = null;
          try {
            await persist(state); // Persist before any receive-results request: replay survives a worker restart.
          } catch (error) {
            state.inFlight = null;
            return markPaused(state, 'storage', asError(error, 'Não foi possível salvar payload pendente.'), false);
          }
        }

        if (isCancelled()) return pauseAndComplete(state, 'manual', 'Importação interrompida pelo usuário.', { aborted: true });
        if (control.stop) return applyRequestFailure(state, control.stop);
        activity(state, 'confirming', null, state.activity?.cycle);
        await persist(state);
        if (state.pendingDiagnostics.length) {
          await heartbeat(state, control);
          if (control.stop) return applyRequestFailure(state, control.stop);
          // The server rejects heartbeats after completion; drain while this run is still authorized.
          if (state.pendingDiagnostics.length) return markPaused(state, 'network', 'Diagnósticos TOTVS aguardando confirmação ADM.', true);
        }
        const completed = await complete(state, {});
        if (completed.kind !== 'ok') return applyRequestFailure(state, completed);
        if (!completed.data || completed.data.success !== true) {
          return markPaused(state, 'server', 'ADM não confirmou encerramento do job.', false);
        }
        if (!isTerminalStatus(completed.data.status) || Number(completed.data.pendingCount || 0) > 0) {
          return markPaused(state, 'server_paused', 'Ainda existem pendências no servidor. Retome pelo histórico.', false);
        }
        if (isCancelled()) return markPaused(state, 'manual', 'Importação interrompida pelo usuário.', false);

        activity(state, 'completed', null, state.activity?.cycle);
        await persist(state);
        if (!state.pendingDiagnostics.length) await deps.clearState(); // Never erase telemetry without its heartbeat ACK.
        return {
          success: true,
          jobId: state.jobId,
          runId: state.runId,
          status: completed.data.status,
          successCount: completed.data.successCount ?? state.successCount,
          errorCount: completed.data.errorCount ?? state.errorCount,
          pendingCount: completed.data.pendingCount ?? 0,
          totalClients: state.totalClients
        };
      } catch (error) {
        try {
          return await markPaused(state, 'worker', asError(error, 'Falha inesperada no faturamento.'), false);
        } catch (_) {
          return { success: false, jobId: state.jobId, runId: state.runId, error: asError(error, 'Falha inesperada no faturamento.') };
        }
      } finally {
        control.finished = true;
        if (heartbeatTimer) clearIntervalFn(heartbeatTimer);
        if (activeControl === control) activeControl = null;
        running = false;
        if (typeof deps.onActivity === 'function') deps.onActivity(false);
      }
    }

    return {
      request,
      cancel,
      resetCancellation,
      reconcile,
      run,
      isRunning: () => running,
      constants: { ADM_TIMEOUT_MS, ADM_RETRIES, HEARTBEAT_MS, MAX_STORED_PAYLOAD_BYTES, MAX_DOWNLOAD_CYCLES, NETWORK_PAUSE_STREAK, MAX_AUTO_RESUMES }
    };
  }

  global.BA360BillingRunner = { create: createBillingRunner };
})(typeof self !== 'undefined' ? self : globalThis);
