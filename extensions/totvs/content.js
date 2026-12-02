/**
 * Content script for suporte.totvs.com
 * Shows a floating indicator confirming the extension is active and session is valid.
 * The actual TOTVS API calls happen in background.js via credentials:include.
 */
(function () {
  "use strict";

  // Dynamic: get appUrl from stored config (set during token configuration)
  const DEFAULT_APP_URL = "https://baseativa-dqtjrgzp.manus.space"; // fallback only

  // Create floating UI
  const container = document.createElement("div");
  container.id = "ba360-totvs-connector";
  container.innerHTML = `
    <div id="ba360-indicator">
      <span id="ba360-dot"></span>
      <span id="ba360-text">Base Ativa 360</span>
    </div>
    <div id="ba360-status" style="display:none"></div>
  `;
  document.body.appendChild(container);

  // Check session and update indicator
  let statusSequence = 0;
  async function updateStatus() {
    const sequence = ++statusSequence;
    const dot = document.getElementById("ba360-dot");
    const text = document.getElementById("ba360-text");

    try {
      const result = await chrome.runtime.sendMessage({ type: "CHECK_TOTVS_SESSION" });
      if (sequence !== statusSequence) return;
      if (result?.loggedIn === true && result?.validated === true) {
        dot.classList.add("online");
        dot.classList.remove("offline");
        text.textContent = "TOTVS Sessão Ativa";
      } else {
        dot.classList.add("offline");
        dot.classList.remove("online");
        text.textContent = "Faça login no TOTVS";
      }
    } catch {
      if (sequence !== statusSequence) return;
      dot.classList.add("offline");
      dot.classList.remove("online");
      text.textContent = "Extensão BA360";
    }

    // Also check if token is configured
    try {
      const config = await chrome.runtime.sendMessage({ type: "GET_STORED_CONFIG" });
      if (sequence !== statusSequence) return;
      if (!config || !config.token) {
        text.textContent += " (sem token)";
      }
    } catch { /* ignore */ }
  }

  // Show temporary status message
  function showStatus(message, type) {
    const status = document.getElementById("ba360-status");
    status.textContent = message;
    status.className = `ba360-status-${type}`;
    status.style.display = "block";
    setTimeout(() => {
      status.style.display = "none";
    }, 4000);
  }

  // Click handler — open the app (uses stored appUrl from token configuration)
  const indicator = document.getElementById("ba360-indicator");
  indicator.addEventListener("click", async () => {
    try {
      const config = await chrome.runtime.sendMessage({ type: "GET_STORED_CONFIG" });
      const appUrl = config?.appUrl || DEFAULT_APP_URL;

      if (!config?.token) {
        showStatus("Token não configurado. Abrindo app para configurar...", "warning");
        window.open(`${appUrl}/totvs?setup-extension=1`, "_blank");
      } else {
        window.open(`${appUrl}/totvs`, "_blank");
      }
    } catch (e) {
      window.open(DEFAULT_APP_URL + "/totvs", "_blank");
    }
  });

  // Initial check
  updateStatus();

  // Periodic check every 30s
  setInterval(updateStatus, 30000);
})();
