/* ADM Lexos — TOTVS billing runner v5.9.9.
 * Classic service-worker script. Exposes a dependency-injected runner for MV3 and VM tests.
 */
(function attachBillingRunner(global) {
  'use strict';

  const ADM_TIMEOUT_MS = 25_000;
  const ADM_RETRIES = 3;
  const HEARTBEAT_MS = 30_000;
  const MAX_STORED_PAYLOAD_BYTES = 8 * 1024 * 1024;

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

    async function persist(state) {
      state.updatedAt = now();
      await deps.saveState(state);
    }

    async function request(state, path, options) {
      const settings = options || {};
      let lastNetworkError = 'Falha de rede ao comunicar com ADM.';

      for (let attempt = 1; attempt <= ADM_RETRIES; attempt++) {
        const config = await deps.getConfig();
        const token = config && config.token;
        const appUrl = baseUrl(state.appUrl || (config && config.appUrl));
        if (!token || !appUrl) {
          return { kind: 'auth', error: 'Token ADM não configurado ou removido.' };
        }
        if (config?.appUrl && baseUrl(config.appUrl) !== appUrl) {
          return { kind: 'auth', error: 'Configure o token no mesmo endereço ADM desta importação.' };
        }

        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), ADM_TIMEOUT_MS);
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
              if (attempt < ADM_RETRIES) { await sleep(750 * (2 ** (attempt - 1))); continue; }
              return { kind: 'network', status: response.status, error: lastNetworkError };
            }
            return { kind: 'ok', status: response.status, data: json.value };
          }

          if (response.status === 429 || response.status >= 500) {
            lastNetworkError = asError(json.value, `ADM HTTP ${response.status}.`);
            if (attempt < ADM_RETRIES) {
              await sleep((750 * (2 ** (attempt - 1))) + Math.floor(random() * 300));
              continue;
            }
            return { kind: 'network', status: response.status, error: lastNetworkError };
          }

          return { kind: 'permanent', status: response.status, error: asError(json.value, `ADM HTTP ${response.status}.`) };
        } catch (error) {
          lastNetworkError = error && error.name === 'AbortError'
            ? `Timeout ADM após ${Math.round(ADM_TIMEOUT_MS / 1000)}s.`
            : asError(error, 'Falha de rede ao comunicar com ADM.');
          if (attempt < ADM_RETRIES) {
            await sleep((750 * (2 ** (attempt - 1))) + Math.floor(random() * 300));
            continue;
          }
          return { kind: 'network', error: lastNetworkError };
        } finally {
          clearTimeout(timeout);
        }
      }

      return { kind: 'network', error: lastNetworkError };
    }

    async function markPaused(state, source, message, autoResume, extra) {
      state.status = 'paused';
      state.pause = pauseReason(source, message, autoResume, now, extra);
      await persist(state);
      return { success: false, paused: true, jobId: state.jobId, runId: state.runId, error: message, authSource: source, status: 'paused' };
    }

    async function applyRequestFailure(state, result) {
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
        body: { jobId: state.jobId, runId: state.runId, ...(fields || {}) }
      });
    }

    async function pauseAndComplete(state, source, message, fields) {
      const paused = await markPaused(state, source, message, false);
      const result = await complete(state, { paused: true, reason: source, ...(fields || {}) });
      if (result.kind !== 'ok' || result.data?.success !== true) {
        if (result.kind === 'auth') await markPaused(state, 'adm_token', result.error, false);
        else if (result.kind === 'forbidden') await markPaused(state, 'forbidden', result.error, false);
        else if (result.kind === 'network') await markPaused(state, source, message, false, { completePending: true });
      }
      return paused;
    }

    async function acknowledgeInFlight(state) {
      const payload = state.inFlight;
      if (!payload) return { kind: 'ok' };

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
      if (data.status === 'success') state.successCount = Number(state.successCount || 0) + 1;
      else state.errorCount = Number(state.errorCount || 0) + 1;
      try {
        await persist(state);
      } catch (error) {
        // Server may already have committed. Keep no in-flight locally; server reconciliation will be authoritative.
        return { kind: 'storage', error: asError(error, 'ACK confirmado, mas progresso local não foi salvo.') };
      }
      return { kind: 'ack', data };
    }

    async function reconcile(state) {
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
        await deps.clearState();
        return { success: true, terminal: true, jobId: state.jobId, status: overview.status,
          successCount: overview.successCount, errorCount: overview.errorCount, totalClients: overview.totalClients,
          pendingCount: overview.pendingCount, totalRecords: overview.totalRecords };
      }

      const serverClients = Array.isArray(overview.clients) ? overview.clients : null;
      if (!serverClients && Number(overview.pendingCount || 0) > 0) {
        return markPaused(state, 'server', 'ADM não retornou clientes pendentes para reconciliação segura.', false);
      }

      const pending = (serverClients || [])
        .filter(client => client && ['pending', 'error'].includes(String(client.status || '').toLowerCase()))
        .filter(client => !state.restrictSelection || (state.originalClients || []).includes(client.code))
        .map(client => String(client.code || '').trim())
        .filter(Boolean);
      const pendingSet = new Set(pending);

      if (state.inFlight && !pendingSet.has(state.inFlight.clientCode)) {
        // The previous send was committed before the worker stopped; never redownload/replay it.
        state.inFlight = null;
      }

      state.clients = state.inFlight
        ? [state.inFlight.clientCode, ...pending.filter(code => code !== state.inFlight.clientCode)]
        : pending;
      state.index = 0;
      state.successCount = Number(overview.successCount || 0);
      state.errorCount = Number(overview.errorCount || 0);
      state.totalRecords = Number(overview.totalRecords || 0);
      state.status = 'running';
      state.pause = null;
      state.reconciledAt = now();
      await persist(state);

      if (isTerminalStatus(overview.status) && state.clients.length > 0) {
        return markPaused(state, 'server', 'ADM marcou job como finalizado com clientes ainda pendentes.', false);
      }
      return { success: true, overview };
    }

    async function heartbeat(state, control) {
      const result = await request(state, '/api/totvs-extension/heartbeat', {
        method: 'POST',
        body: { jobId: state.jobId, runId: state.runId }
      });
      if (result.kind === 'ok' && result.data?.success === true && result.data?.status === 'running') return;
      if (!control.stop) control.stop = result.kind === 'ok'
        ? { kind: 'protocol', error: 'Heartbeat ADM não confirmou status running.' }
        : result;
    }

    async function run(state, options) {
      if (running) return { success: false, error: 'Faturamento já está em execução.' };
      if (!state || state.type !== 'faturamento' || !state.runId) {
        return { success: false, error: 'Estado de faturamento inválido ou legado.' };
      }

      running = true;
      if (typeof deps.onActivity === 'function') deps.onActivity(true);
      const settings = options || {};
      const control = { stop: null };
      let heartbeatTimer = null;

      try {
        if (settings.reconcile === true) {
          const reconciled = await reconcile(state);
          if (!reconciled || reconciled.success === false) return reconciled;
          if (reconciled.terminal) return reconciled;
        }

        heartbeatTimer = setIntervalFn(() => {
          heartbeat(state, control).catch(error => {
            if (!control.stop) control.stop = { kind: 'network', error: asError(error, 'Heartbeat indisponível.') };
          });
        }, HEARTBEAT_MS);

        while (state.index < state.clients.length || state.inFlight) {
          if (typeof deps.isAbortRequested === 'function' && deps.isAbortRequested()) {
            return pauseAndComplete(state, 'manual', 'Importação interrompida pelo usuário.', { aborted: true });
          }
          if (control.stop) return applyRequestFailure(state, control.stop);

          if (state.inFlight) {
            const ack = await acknowledgeInFlight(state);
            if (ack.kind === 'ack') { await sleep(800); continue; }
            if (ack.kind === 'storage') return markPaused(state, 'storage', ack.error, false);
            return applyRequestFailure(state, ack);
          }

          const clientCode = state.clients[state.index];
          let downloaded;
          try {
            downloaded = await deps.download(clientCode, state.dateFrom, state.dateTo, 4);
          } catch (error) {
            downloaded = { success: false, error: asError(error, 'Falha ao baixar faturamento.'), retryable: true };
          }

          if (control.stop) return applyRequestFailure(state, control.stop);
          if (downloaded && downloaded.expired) {
            return pauseAndComplete(state, 'totvs_session', 'Sessão TOTVS expirada. Faça login e retome a importação.', {});
          }

          let result = downloaded || { success: false, error: 'TOTVS não retornou resultado.' };
          if (state.useFallback !== false && !result.success && !result.expired && !result.sessionFailed && typeof deps.fallback === 'function') {
            try {
              result = await deps.fallback(clientCode, state.dateFrom, state.dateTo, state.appUrl);
            } catch (error) {
              result = { success: false, error: asError(error, 'Fallback TOTVS falhou.') };
            }
          }
          if (control.stop) return applyRequestFailure(state, control.stop);
          if (result.expired) return pauseAndComplete(state, 'totvs_session', 'Sessão TOTVS expirada. Faça login e retome a importação.', {});

          const records = result && result.success && Array.isArray(result.rows) ? result.rows : [];
          const inFlight = {
            clientCode,
            records,
            error: result && result.success ? null : asError(result, 'Falha ao baixar faturamento no TOTVS.'),
            rowCount: records.length,
            createdAt: now(),
            deliveryAttempts: 0,
            isRetry: false
          };

          let serializedBytes = 0;
          try { serializedBytes = new Blob([JSON.stringify(inFlight)]).size; }
          catch (_) { serializedBytes = JSON.stringify(inFlight).length * 2; }
          if (serializedBytes > MAX_STORED_PAYLOAD_BYTES) {
            return markPaused(state, 'storage', `Payload de ${clientCode} excede limite seguro de armazenamento local.`, false, { bytes: serializedBytes });
          }

          state.inFlight = inFlight;
          try {
            await persist(state); // Persist before any receive-results request: replay survives a worker restart.
          } catch (error) {
            state.inFlight = null;
            return markPaused(state, 'storage', asError(error, 'Não foi possível salvar payload pendente.'), false);
          }
        }

        const completed = await complete(state, {});
        if (completed.kind !== 'ok') return applyRequestFailure(state, completed);
        if (!completed.data || completed.data.success !== true) {
          return markPaused(state, 'server', 'ADM não confirmou encerramento do job.', false);
        }
        if (!isTerminalStatus(completed.data.status)) {
          return markPaused(state, 'server_paused', 'Ainda existem pendências no servidor. Retome pelo histórico.', false);
        }

        await deps.clearState(); // Only clear after complete-job ACK.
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
        if (heartbeatTimer) clearIntervalFn(heartbeatTimer);
        running = false;
        if (typeof deps.onActivity === 'function') deps.onActivity(false);
      }
    }

    return {
      request,
      reconcile,
      run,
      isRunning: () => running,
      constants: { ADM_TIMEOUT_MS, ADM_RETRIES, HEARTBEAT_MS, MAX_STORED_PAYLOAD_BYTES }
    };
  }

  global.BA360BillingRunner = { create: createBillingRunner };
})(typeof self !== 'undefined' ? self : globalThis);
