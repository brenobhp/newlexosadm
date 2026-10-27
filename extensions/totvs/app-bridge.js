// App Bridge v5.9.9 - runs on the ADM Lexos domain
// Handles: token configuration from URL params, extension status checks,
// and forwarding generation requests from the app to the extension background
//
// v3.4: Added ABORT forwarding to background worker

(function() {
  "use strict";

  console.log('[BA360 Bridge] v3.4 loaded on:', window.location.origin);

  // Helper: send message to background with error handling
  function sendToBackground(msg) {
    return new Promise((resolve, reject) => {
      try {
        chrome.runtime.sendMessage(msg, (response) => {
          if (chrome.runtime.lastError) {
            console.error('[BA360 Bridge] sendMessage error:', chrome.runtime.lastError.message);
            reject(new Error(chrome.runtime.lastError.message));
          } else {
            resolve(response);
          }
        });
      } catch (e) {
        console.error('[BA360 Bridge] sendMessage exception:', e);
        reject(e);
      }
    });
  }

  // Method 1: Check URL for token parameter (most reliable)
  const url = new URL(window.location.href);
  const token = url.searchParams.get("ext-token");
  if (token) {
    const appUrl = url.origin;
    sendToBackground({ type: "SAVE_CONFIG", token, appUrl })
      .then((response) => {
        const banner = document.createElement("div");
        banner.style.cssText = "position:fixed;top:0;left:0;right:0;padding:16px;background:#16a34a;color:white;text-align:center;font-size:16px;font-weight:600;z-index:999999;";
        banner.textContent = "\u2713 Token configurado com sucesso na extensão! Pode fechar esta aba.";
        document.body.prepend(banner);
        url.searchParams.delete("ext-token");
        window.history.replaceState({}, "", url.toString());
        window.postMessage({ type: "BA360_TOKEN_SAVED", success: true }, "*");
      })
      .catch((err) => {
        console.error('[BA360 Bridge] Failed to save config:', err);
      });
    return;
  }

  // Method 2: Listen for postMessage from the app (fallback token setup)
  window.addEventListener("message", (event) => {
    if (event.source !== window) return;
    if (event.data && event.data.type === "BA360_SET_TOKEN") {
      sendToBackground({ type: "SAVE_CONFIG", token: event.data.token, appUrl: event.data.appUrl })
        .then((response) => {
          window.postMessage(
            { type: "BA360_TOKEN_SAVED", success: response && response.success },
            "*"
          );
        })
        .catch(() => {
          window.postMessage({ type: "BA360_TOKEN_SAVED", success: false }, "*");
        });
    }
  });

  // Listen for extension status check requests
  window.addEventListener("message", (event) => {
    if (event.source !== window) return;
    if (event.data && event.data.type === "BA360_CHECK_EXTENSION") {
      sendToBackground({ type: "GET_STORED_CONFIG" })
        .then((result) => {
          window.postMessage(
            {
              type: "BA360_EXTENSION_STATUS",
              installed: true,
              configured: !!(result && result.token),
              version: '5.9.9',
              appUrl: result?.appUrl || null,
            },
            "*"
          );
        })
        .catch(() => {
          window.postMessage(
            { type: "BA360_EXTENSION_STATUS", installed: true, configured: false, version: '5.9.9', appUrl: null },
            "*"
          );
        });
    }
  });

  // Listen for TOTVS session check requests from the app
  window.addEventListener("message", (event) => {
    if (event.source !== window) return;
    if (event.data && event.data.type === "BA360_CHECK_TOTVS_SESSION") {
      sendToBackground({ type: "CHECK_TOTVS_SESSION" })
        .then((result) => {
          window.postMessage(
            { type: "BA360_TOTVS_SESSION_STATUS", loggedIn: result?.loggedIn || false },
            "*"
          );
        })
        .catch(() => {
          window.postMessage({ type: "BA360_TOTVS_SESSION_STATUS", loggedIn: false }, "*");
        });
    }
  });

  // Listen for batch generation requests from the app
  window.addEventListener("message", (event) => {
    if (event.source !== window) return;
    if (event.data && event.data.type === "BA360_GENERATE_BATCH") {
      const { clients, dateFrom, dateTo, useFallback } = event.data;
      console.log('[BA360 Bridge] GENERATE_BATCH received from page:', { clientCount: clients?.length, dateFrom, dateTo, useFallback });

      // Start polling for jobId immediately (background creates it quickly)
      startJobIdPolling(clients.length);

      // Single message to background — background fetches its own config
      sendToBackground({
        type: "GENERATE_BATCH_WITH_CONFIG",
        clients,
        dateFrom,
        dateTo,
        useFallback: useFallback !== false
      })
        .then((result) => {
          console.log('[BA360 Bridge] GENERATE_BATCH completed:', result);
          stopJobIdPolling();
          // Final result
          window.postMessage({
            type: "BA360_GENERATE_RESULT",
            ...result
          }, "*");
        })
        .catch((err) => {
          console.error('[BA360 Bridge] GENERATE_BATCH failed:', err);
          stopJobIdPolling();
          window.postMessage({
            type: "BA360_GENERATE_RESULT",
            success: false,
            error: err.message || "Erro na comunicação com a extensão. Verifique se está instalada."
          }, "*");
        });
    }
  });

  // Resume uses the server-issued plan; never recreate its selection or rotate runId again.
  window.addEventListener("message", (event) => {
    if (event.source !== window || event.data?.type !== "BA360_RESUME_FATURAMENTO") return;
    sendToBackground({
      type: "RESUME_FATURAMENTO_WITH_CONFIG",
      plan: event.data.plan,
      appUrl: window.location.origin,
    }).then(result => {
      window.postMessage({ ...result, type: "BA360_GENERATE_RESULT" }, "*");
    }).catch(error => {
      window.postMessage({ type: "BA360_GENERATE_RESULT", success: false, paused: true,
        jobId: event.data.plan?.jobId, error: error.message || "Falha ao retomar pela extensão." }, "*");
    });
  });

  // Listen for ABORT requests from the app
  window.addEventListener("message", (event) => {
    if (event.source !== window) return;
    if (event.data && event.data.type === "BA360_ABORT_GENERATION") {
      console.log('[BA360 Bridge] ABORT forwarded to background');
      sendToBackground({ type: "ABORT_GENERATION" })
        .then(() => {
          window.postMessage({ type: "BA360_ABORT_CONFIRMED" }, "*");
        })
        .catch(() => {
          // Even if bridge fails, the server-side stopJob should handle it
        });
    }
  });

  // Poll background for the jobId so frontend can start progress polling early
  let jobIdPollInterval = null;
  function startJobIdPolling(totalClients) {
    let attempts = 0;
    const maxAttempts = 30; // 30 * 500ms = 15s max
    jobIdPollInterval = setInterval(() => {
      attempts++;
      if (attempts > maxAttempts) {
        stopJobIdPolling();
        return;
      }
      sendToBackground({ type: "GET_CURRENT_JOB_ID" })
        .then((response) => {
          if (response && response.jobId) {
            console.log('[BA360 Bridge] Got jobId from background:', response.jobId);
            stopJobIdPolling();
            window.postMessage({
              type: "BA360_JOB_STARTED",
              jobId: response.jobId,
              totalClients
            }, "*");
          }
        })
        .catch(() => { /* ignore */ });
    }, 500);
  }

  function stopJobIdPolling() {
    if (jobIdPollInterval) {
      clearInterval(jobIdPollInterval);
      jobIdPollInterval = null;
    }
  }

  // Listen for single client generation requests
  window.addEventListener("message", (event) => {
    if (event.source !== window) return;
    if (event.data && event.data.type === "BA360_GENERATE_SINGLE") {
      const { clientCode, dateFrom, dateTo } = event.data;
      sendToBackground({
        type: "GENERATE_SINGLE",
        clientCode,
        dateFrom,
        dateTo
      })
        .then((result) => {
          window.postMessage({
            type: "BA360_GENERATE_SINGLE_RESULT",
            clientCode,
            ...result
          }, "*");
        })
        .catch((err) => {
          window.postMessage({
            type: "BA360_GENERATE_SINGLE_RESULT",
            clientCode,
            success: false,
            error: err.message
          }, "*");
        });
    }
  });

  // ========== Contratos (Empodera) Messages ==========
  // Listen for contratos batch generation requests from the app
  window.addEventListener("message", (event) => {
    if (event.source !== window) return;
    if (event.data && event.data.type === "BA360_START_CONTRATOS") {
      const { clients } = event.data;
      console.log('[BA360 Bridge] START_CONTRATOS received from page:', { clientCount: clients?.length });

      // Start polling for jobId immediately
      startJobIdPolling(clients.length);

      sendToBackground({
        type: "BA360_START_CONTRATOS",
        clients
      })
        .then((result) => {
          console.log('[BA360 Bridge] START_CONTRATOS completed:', result);
          stopJobIdPolling();
          window.postMessage({
            type: "BA360_CONTRATOS_RESULT",
            ...result
          }, "*");
        })
        .catch((err) => {
          console.error('[BA360 Bridge] START_CONTRATOS failed:', err);
          stopJobIdPolling();
          window.postMessage({
            type: "BA360_CONTRATOS_RESULT",
            success: false,
            error: err.message || "Erro na comunicação com a extensão."
          }, "*");
        });
    }
  });

  // Listen for contratos ABORT requests from the app
  window.addEventListener("message", (event) => {
    if (event.source !== window) return;
    if (event.data && event.data.type === "BA360_ABORT_CONTRATOS") {
      console.log('[BA360 Bridge] ABORT_CONTRATOS forwarded to background');
      sendToBackground({ type: "BA360_ABORT_CONTRATOS" })
        .then(() => {
          window.postMessage({ type: "BA360_CONTRATOS_ABORT_CONFIRMED" }, "*");
        })
        .catch(() => {});
    }
  });

  // Listen for Empodera auth check requests from the app
  window.addEventListener("message", (event) => {
    if (event.source !== window) return;
    if (event.data && event.data.type === "BA360_CHECK_EMPODERA_AUTH") {
      sendToBackground({ type: "BA360_CHECK_EMPODERA_AUTH" })
        .then((result) => {
          window.postMessage({
            type: "BA360_EMPODERA_AUTH_STATUS",
            hasAuth: result?.hasAuth || false,
            hasToken: result?.hasToken || false,
            hasTab: result?.hasTab || false,
            version: result?.version || '5.9.9',
            authSource: result?.authSource || null,
            error: result?.error || null
          }, "*");
        })
        .catch(() => {
          window.postMessage({
            type: "BA360_EMPODERA_AUTH_STATUS",
            hasAuth: false,
            hasToken: false
          }, "*");
        });
    }
  });

  // ========== Clientes (Empodera) Messages ==========
  // Listen for clientes import requests from the app
  window.addEventListener("message", (event) => {
    if (event.source !== window) return;
    if (event.data && event.data.type === "BA360_START_CLIENTES") {
      console.log('[BA360 Bridge] START_CLIENTES received from page');

      // Start polling for jobId immediately
      startJobIdPolling(0);

      sendToBackground({
        type: "BA360_START_CLIENTES"
      })
        .then((result) => {
          console.log('[BA360 Bridge] START_CLIENTES completed:', result);
          stopJobIdPolling();
          window.postMessage({
            type: "BA360_CLIENTES_RESULT",
            ...result
          }, "*");
        })
        .catch((err) => {
          console.error('[BA360 Bridge] START_CLIENTES failed:', err);
          stopJobIdPolling();
          window.postMessage({
            type: "BA360_CLIENTES_RESULT",
            success: false,
            error: err.message || "Erro na comunica\u00e7\u00e3o com a extens\u00e3o."
          }, "*");
        });
    }
  });

  // Listen for clientes ABORT requests from the app
  window.addEventListener("message", (event) => {
    if (event.source !== window) return;
    if (event.data && event.data.type === "BA360_ABORT_CLIENTES") {
      console.log('[BA360 Bridge] ABORT_CLIENTES forwarded to background');
      sendToBackground({ type: "BA360_ABORT_CLIENTES" })
        .then(() => {
          window.postMessage({ type: "BA360_CLIENTES_ABORT_CONFIRMED" }, "*");
        })
        .catch(() => {});
    }
  });

  // ========== Contatos (Empodera) Messages ==========
  // Listen for contatos import requests from the app
  window.addEventListener("message", (event) => {
    if (event.source !== window) return;
    if (event.data && event.data.type === "BA360_START_CONTATOS") {
      console.log('[BA360 Bridge] START_CONTATOS received from page');

      startJobIdPolling(0);

      sendToBackground({
        type: "BA360_START_CONTATOS"
      })
        .then((result) => {
          console.log('[BA360 Bridge] START_CONTATOS completed:', result);
          stopJobIdPolling();
          window.postMessage({
            type: "BA360_CONTATOS_RESULT",
            ...result
          }, "*");
        })
        .catch((err) => {
          console.error('[BA360 Bridge] START_CONTATOS failed:', err);
          stopJobIdPolling();
          window.postMessage({
            type: "BA360_CONTATOS_RESULT",
            success: false,
            error: err.message || "Erro na comunica\u00e7\u00e3o com a extens\u00e3o."
          }, "*");
        });
    }
  });

  // Listen for contatos ABORT requests from the app
  window.addEventListener("message", (event) => {
    if (event.source !== window) return;
    if (event.data && event.data.type === "BA360_ABORT_CONTATOS") {
      console.log('[BA360 Bridge] ABORT_CONTATOS forwarded to background');
      sendToBackground({ type: "BA360_ABORT_CONTATOS" })
        .then(() => {
          window.postMessage({ type: "BA360_CONTATOS_ABORT_CONFIRMED" }, "*");
        })
        .catch(() => {});
    }
  });

  // Listen for extension status polling (for reattach after navigation)
  window.addEventListener("message", (event) => {
    if (event.source !== window) return;
    if (event.data && event.data.type === "BA360_GET_EXTENSION_STATUS") {
      sendToBackground({ type: "GET_STATUS" })
        .then((result) => {
          window.postMessage({
            type: "BA360_EXTENSION_RUNNING_STATUS",
            ...result
          }, "*");
        })
        .catch(() => {
          window.postMessage({
            type: "BA360_EXTENSION_RUNNING_STATUS",
            isRunning: false,
            jobId: null
          }, "*");
        });
    }
  });

  // Listen for single client reimport requests
  window.addEventListener("message", (event) => {
    if (event.source !== window) return;
    if (event.data && event.data.type === "BA360_REIMPORT_SINGLE") {
      const { codT, customerId } = event.data;
      console.log('[BA360 Bridge] REIMPORT_SINGLE received from page:', codT);
      sendToBackground({
        type: "BA360_REIMPORT_SINGLE",
        codT,
        customerId: customerId || ''
      })
        .then((result) => {
          console.log('[BA360 Bridge] REIMPORT_SINGLE completed:', result);
          window.postMessage({
            type: "BA360_REIMPORT_SINGLE_RESULT",
            codT,
            ...result
          }, "*");
        })
        .catch((err) => {
          console.error('[BA360 Bridge] REIMPORT_SINGLE error:', err);
          window.postMessage({
            type: "BA360_REIMPORT_SINGLE_RESULT",
            codT,
            success: false,
            error: err.message || "Erro na comunica\u00e7\u00e3o com a extens\u00e3o."
          }, "*");
        });
    }
  });
})();
