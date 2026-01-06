/**
 * Fetcher Control Extension - Background Script
 * Handles WebSocket communication with MCP server
 * Port is configured via options page (chrome.storage)
 */

(function() {
  'use strict';

  const STORAGE_KEY = 'fetcher_mcp_config';
  const DEFAULT_PORT = '8082';
  const RECONNECT_INTERVAL = 3000;
  const MAX_RECONNECT_ATTEMPTS = 2;

  // State
  let ws = null;
  let reconnectAttempts = 0;
  let isConnected = false;
  let pendingFetches = new Map();
  let currentWsPort = DEFAULT_PORT;

  /**
   * Get WebSocket URL based on stored config
   */
  function getWsUrl() {
    const url = `ws://localhost:${currentWsPort}`;
    console.log('[Fetcher Control] getWsUrl:', url, 'currentWsPort:', currentWsPort);
    return url;
  }

  /**
   * Connect to WebSocket server
   */
  function connectWebSocket() {
    const wsUrl = getWsUrl();

    console.log('[Fetcher Control] connectWebSocket called, ws:', ws ? ws.readyState : 'null', 'isConnected:', isConnected);

    if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
      console.log('[Fetcher Control] WebSocket already connected or connecting, skipping');
      return;
    }

    console.log('[Fetcher Control] Creating new WebSocket connection to:', wsUrl);

    try {
      ws = new WebSocket(wsUrl);

      ws.onopen = () => {
        console.log('[Fetcher Control] ✅ WebSocket OPEN');
        isConnected = true;
        reconnectAttempts = 0;
        console.log('[Fetcher Control] Sending register message...');

        // Send registration
        sendMessage({
          type: 'register',
          extensionId: chrome.runtime.id,
          version: '1.0.0',
          timestamp: Date.now()
        });
      };

      ws.onmessage = (event) => {
        console.log('[Fetcher Control] WebSocket message received:', event.data.substring(0, 100));
        try {
          const message = JSON.parse(event.data);
          handleServerMessage(message);
        } catch (e) {
          console.error('[Fetcher Control] Failed to parse WebSocket message:', e);
        }
      };

      ws.onclose = (event) => {
        console.log('[Fetcher Control] ❌ WebSocket CLOSED, code:', event.code, 'reason:', event.reason);
        isConnected = false;
        ws = null;

        // Attempt reconnection
        if (reconnectAttempts < MAX_RECONNECT_ATTEMPTS) {
          reconnectAttempts++;
          console.log(`[Fetcher Control] Reconnecting in ${RECONNECT_INTERVAL}ms... (attempt ${reconnectAttempts}/${MAX_RECONNECT_ATTEMPTS})`);
          setTimeout(connectWebSocket, RECONNECT_INTERVAL);
        } else {
          console.error('[Fetcher Control] Max reconnection attempts reached');
        }
      };

      ws.onerror = (error) => {
        console.error('[Fetcher Control] ❌ WebSocket ERROR:', error);
        console.error('[Fetcher Control] WebSocket readyState:', ws ? ws.readyState : 'null');
      };
    } catch (e) {
      console.error('[Fetcher Control] Failed to create WebSocket:', e);
    }
  }

  /**
   * Send message to server
   */
  function sendMessage(message) {
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(message));
    } else {
      console.warn('[Fetcher Control] WebSocket not connected, message queued');
    }
  }

  /**
   * Handle message from server
   */
  function handleServerMessage(message) {
    console.log('[Fetcher Control] Received:', message.type);

    switch (message.type) {
      case 'ping':
        // Respond to ping
        sendMessage({ type: 'pong', timestamp: Date.now() });
        break;

      case 'prepare_fetch':
        // Server wants us to prepare for a fetch
        // This is handled by content scripts, just acknowledge
        sendMessage({
          type: 'ready',
          url: message.url,
          timestamp: Date.now()
        });
        break;

      case 'unknown_command':
        console.warn('[Fetcher Control] Unknown command from server:', message.command);
        break;
    }
  }

  /**
   * Handle message from content scripts
   */
  function handleContentMessage(message, sender, sendResponse) {
    console.log('[Fetcher Control] Content message:', message.action);

    switch (message.action) {
      case 'fetch_result':
        // Forward to server
        sendMessage({
          type: message.type || 'fetch_result',
          ...message,
          timestamp: Date.now()
        });

        // Store pending fetch
        if (message.type === 'element_selected' || message.type === 'fetch_full') {
          const fetchId = Date.now().toString();
          pendingFetches.set(fetchId, {
            ...message,
            timestamp: Date.now()
          });
        }

        sendResponse({ success: true });
        break;

      case 'ping':
        // Quick health check
        sendResponse({
          connected: isConnected,
          pendingFetches: pendingFetches.size,
          wsPort: currentWsPort
        });
        break;

      case 'get_port':
        // Return current port configuration
        sendResponse({ wsPort: currentWsPort });
        break;
    }

    return true; // Keep message channel open for async response
  }

  /**
   * Load configuration from storage
   */
  function loadConfig() {
    chrome.storage.sync.get(STORAGE_KEY, (result) => {
      const config = result[STORAGE_KEY];
      const newPort = config && config.wsPort ? config.wsPort : DEFAULT_PORT;

      console.log('[Fetcher Control] loadConfig callback, newPort:', newPort, 'currentWsPort:', currentWsPort);

      // If storage is empty, save the default port
      if (!config) {
        console.log('[Fetcher Control] Storage empty, saving default port:', DEFAULT_PORT);
        chrome.storage.sync.set({ [STORAGE_KEY]: { wsPort: DEFAULT_PORT } });
      }

      if (newPort !== currentWsPort) {
        console.log('[Fetcher Control] Port changed from', currentWsPort, 'to', newPort);
        currentWsPort = newPort;
        reconnectAttempts = 0; // Reset reconnect attempts on port change

        // Close existing connection if any
        if (ws) {
          ws.close();
          ws = null;
        }
      }

      // Always try to connect (regardless of port change)
      console.log('[Fetcher Control] Calling connectWebSocket from loadConfig...');
      connectWebSocket();
    });
  }

  /**
   * Initialize background script
   */
  function init() {
    // Expose functions to global scope for debugging
    globalThis.connectWebSocket = connectWebSocket;
    globalThis.getStatus = () => ({
      wsReadyState: ws ? ws.readyState : null,
      isConnected,
      currentWsPort,
      reconnectAttempts,
      pendingFetches: pendingFetches.size
    });
    globalThis.getWsUrl = getWsUrl;

    console.log('[Fetcher Control] Debug functions exposed: connectWebSocket(), getStatus(), getWsUrl()');

    // Listen for messages from content scripts
    chrome.runtime.onMessage.addListener(handleContentMessage);

    // Listen for storage changes (config updates)
    chrome.storage.onChanged.addListener((changes, namespace) => {
      if (namespace === 'sync' && changes[STORAGE_KEY]) {
        loadConfig();
      }
    });

    // Handle port_changed message from options page
    chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
      if (message.action === 'port_changed') {
        currentWsPort = message.wsPort;
        // Reconnect with new port
        if (ws) {
          ws.close();
          ws = null;
        }
        connectWebSocket();
        sendResponse({ success: true });
      }
      return true;
    });

    // Load configuration and start WebSocket
    console.log('[Fetcher Control] Loading config from storage...');
    loadConfig();

    // Note: Actual initialization completes in loadConfig callback
    console.log('[Fetcher Control] Background script startup initiated');
  }

  // Start
  init();
})();
