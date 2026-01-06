/**
 * Options page for fetcher-mcp extension
 * Allows user to configure WebSocket port
 */

(function() {
  'use strict';

  const DEFAULT_PORT = '8082';
  const STORAGE_KEY = 'fetcher_mcp_config';

  const wsPortInput = document.getElementById('wsPort');
  const saveBtn = document.getElementById('saveBtn');
  const statusDiv = document.getElementById('status');

  /**
   * Show status message
   */
  function showStatus(message, isError = false) {
    statusDiv.textContent = message;
    statusDiv.className = isError ? 'status error' : 'status success';
    setTimeout(() => {
      statusDiv.className = 'status';
    }, 3000);
  }

  /**
   * Load settings from storage
   */
  function loadSettings() {
    // Always use default port first (for immediate display)
    wsPortInput.value = DEFAULT_PORT;

    chrome.storage.sync.get(STORAGE_KEY, (result) => {
      const config = result[STORAGE_KEY];
      if (config && config.wsPort) {
        wsPortInput.value = config.wsPort;
      } else {
        // Storage is empty or invalid, use default and save it
        console.log('[Options] Storage empty, using default port:', DEFAULT_PORT);
        saveSettings();
      }
    });
  }

  /**
   * Save settings to storage
   */
  function saveSettings() {
    const port = wsPortInput.value.trim();

    // Validate port
    const portNum = parseInt(port, 10);
    if (!port || isNaN(portNum) || portNum < 1024 || portNum > 65535) {
      showStatus('Please enter a valid port number (1024-65535)', true);
      return;
    }

    const config = { wsPort: port };

    chrome.storage.sync.set({ [STORAGE_KEY]: config }, () => {
      showStatus('Settings saved! All tabs will use the new port.');

      // Notify all background scripts to reconnect with new port
      chrome.runtime.sendMessage({
        action: 'port_changed',
        wsPort: port
      }, () => {
        // Ignore errors if no listeners
      });
    });
  }

  // Event listeners
  saveBtn.addEventListener('click', saveSettings);

  // Load settings on page load
  loadSettings();
})();
