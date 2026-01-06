/**
 * Fetcher Control Extension - Content Script
 * Provides interactive page fetch controls and element selection
 */

(function() {
  'use strict';

  // State
  let isSelecting = false;
  let currentHighlight = null;
  let buttonCreated = false;

  // Configuration
  const CONFIG = {
    buttonId: 'mcp-fetcher-btn',
    highlightId: 'mcp-fetcher-highlight',
    wsPort: 3456
  };

  /**
   * Send message to MCP server via WebSocket through background.js
   */
  function notifyMCP(type, data) {
    const payload = {
      type,
      ...data,
      url: window.location.href,
      timestamp: Date.now()
    };

    console.log('[Fetcher Control] notifyMCP called:', type);

    // Send via chrome.runtime.sendMessage -> background.js -> WebSocket -> MCP server
    try {
      chrome.runtime.sendMessage({ action: 'fetch_result', ...payload }, (response) => {
        if (chrome.runtime.lastError) {
          console.error('[Fetcher Control] sendMessage error:', chrome.runtime.lastError.message);
        } else {
          console.log('[Fetcher Control] sendMessage response:', response);
        }
      });
    } catch (e) {
      console.error('[Fetcher Control] sendMessage error:', e);
      // Extension context invalidated, ignore
    }
  }

  /**
   * Create highlight overlay element
   */
  function createHighlight() {
    const highlight = document.createElement('div');
    highlight.id = CONFIG.highlightId;
    highlight.style.cssText = `
      position: absolute;
      pointer-events: none;
      z-index: 2147483647;
      border: 2px solid #2196F3;
      background-color: rgba(33, 150, 243, 0.1);
      box-sizing: border-box;
      transition: all 0.1s ease;
    `;
    document.body.appendChild(highlight);
    return highlight;
  }

  /**
   * Update highlight position
   */
  function updateHighlight(element) {
    if (!element || !currentHighlight) return;

    const rect = element.getBoundingClientRect();
    currentHighlight.style.left = `${rect.left + window.scrollX}px`;
    currentHighlight.style.top = `${rect.top + window.scrollY}px`;
    currentHighlight.style.width = `${rect.width}px`;
    currentHighlight.style.height = `${rect.height}px`;
  }

  /**
   * Remove highlight
   */
  function removeHighlight() {
    if (currentHighlight) {
      currentHighlight.remove();
      currentHighlight = null;
    }
  }

  /**
   * Create floating control button
   */
  function createButton() {
    if (buttonCreated) return;
    if (!document.body) {
      console.log('[Fetcher Control] document.body not ready, skipping button creation');
      return;
    }

    const btn = document.createElement('button');
    btn.id = CONFIG.buttonId;
    btn.innerHTML = `
      <span style="font-size: 14px;">📄</span>
      <span style="margin-left: 6px; font-size: 12px;">Ready to Fetch</span>
    `;

    btn.style.cssText = `
      position: fixed;
      bottom: 8dvh;
      right: 20px;
      padding: 10px 16px;
      background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
      color: white;
      border: none;
      border-radius: 8px;
      cursor: pointer;
      font-size: 12px;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      display: flex;
      align-items: center;
      box-shadow: 0 4px 15px rgba(102, 126, 234, 0.4);
      z-index: 2147483647;
      transition: transform 0.2s, box-shadow 0.2s;
    `;

    // Hover effects
    btn.onmouseenter = () => {
      btn.style.transform = 'translateY(-2px)';
      btn.style.boxShadow = '0 6px 20px rgba(102, 126, 234, 0.5)';
    };
    btn.onmouseleave = () => {
      btn.style.transform = 'translateY(0)';
      btn.style.boxShadow = '0 4px 15px rgba(102, 126, 234, 0.4)';
    };

    // Click handler - show action menu
    btn.onclick = (e) => {
      e.stopPropagation();
      showActionMenu();
    };

    document.body.appendChild(btn);
    buttonCreated = true;

    // Add styles for action menu
    addActionMenuStyles();
  }

  /**
   * Add action menu styles
   */
  function addActionMenuStyles() {
    if (document.getElementById('mcp-action-menu-styles')) return;

    const style = document.createElement('style');
    style.id = 'mcp-action-menu-styles';
    style.textContent = `
      .mcp-action-menu {
        position: fixed;
        background: white;
        border-radius: 8px;
        box-shadow: 0 4px 20px rgba(0, 0, 0, 0.15);
        padding: 8px 0;
        z-index: 2147483647;
        min-width: 180px;
        font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      }
      .mcp-action-menu-item {
        padding: 10px 16px;
        cursor: pointer;
        display: flex;
        align-items: center;
        gap: 10px;
        font-size: 13px;
        color: #333;
        transition: background 0.15s;
      }
      .mcp-action-menu-item:hover {
        background: #f0f4ff;
      }
      .mcp-action-menu-item.danger {
        color: #f44336;
      }
      .mcp-action-menu-item.danger:hover {
        background: #fff0f0;
      }
      .mcp-action-menu-divider {
        height: 1px;
        background: #eee;
        margin: 8px 0;
      }
    `;
    document.head.appendChild(style);
  }

  /**
   * Clean HTML by removing executed scripts (but preserve pre/code blocks with user code)
   */
  function cleanHtml(html) {
    const temp = document.createElement('div');
    temp.innerHTML = html;

    // Remove all <script> tags (executed scripts)
    const scripts = temp.querySelectorAll('script');
    scripts.forEach(script => script.remove());

    // Remove iframes, objects, embeds
    const embeds = temp.querySelectorAll('iframe, object, embed');
    embeds.forEach(el => el.remove());

    return temp.innerHTML;
  }

  /**
   * Show action menu above the button
   */
  function showActionMenu() {
    // Remove existing menu
    hideActionMenu();

    const menu = document.createElement('div');
    menu.className = 'mcp-action-menu';
    menu.innerHTML = `
      <div class="mcp-action-menu-item" data-action="fetch-full">
        <span>📄</span>
        <span>Fetch Full Page</span>
      </div>
      <div class="mcp-action-menu-item" data-action="fetch-full-clean">
        <span>📄</span>
        <span>Fetch Full Page (No JS)</span>
      </div>
      <div class="mcp-action-menu-divider"></div>
      <div class="mcp-action-menu-item" data-action="select-element">
        <span>🎯</span>
        <span>Select Element</span>
      </div>
      <div class="mcp-action-menu-item" data-action="select-element-clean">
        <span>🎯</span>
        <span>Select Element (No JS)</span>
      </div>
      <div class="mcp-action-menu-divider"></div>
      <div class="mcp-action-menu-item danger" data-action="cancel">
        <span>✕</span>
        <span>Cancel</span>
      </div>
    `;

    // Get button position and dimensions
    const btn = document.getElementById('mcp-fetcher-btn');
    document.body.appendChild(menu);

    if (btn) {
      const btnRect = btn.getBoundingClientRect();

      // Position menu above button with right edge aligned
      menu.style.right = '20px';
      menu.style.bottom = `${window.innerHeight - btnRect.top + 5}px`;
    }

    // Add click handlers
    menu.querySelectorAll('.mcp-action-menu-item').forEach(item => {
      item.onclick = (e) => {
        e.stopPropagation();
        const action = item.dataset.action;
        handleAction(action);
        hideActionMenu();
      };
    });

    // Close on click outside
    setTimeout(() => {
      document.addEventListener('click', hideActionMenu, { once: true });
    }, 0);

    // Store reference
    window.__mcp_actionMenu = menu;
  }

  /**
   * Hide action menu
   */
  function hideActionMenu() {
    if (window.__mcp_actionMenu) {
      window.__mcp_actionMenu.remove();
      window.__mcp_actionMenu = null;
    }
  }

  /**
   * Handle menu action
   */
  function handleAction(action) {
    const isClean = action.endsWith('-clean');
    const cleanAction = isClean ? action.replace('-clean', '') : action;

    switch (cleanAction) {
      case 'fetch-full':
        // Fetch full page
        let bodyContent = document.body ? document.body.innerHTML : document.documentElement.innerHTML;
        if (isClean) {
          bodyContent = cleanHtml(bodyContent);
        }
        notifyMCP('fetch_full', {
          html: bodyContent,
          text: document.body ? document.body.textContent.trim() : document.documentElement.textContent.trim(),
          title: document.title
        });
        break;

      case 'select-element':
        // Enter selection mode
        startSelectionMode(isClean);
        break;

      case 'cancel':
        // Cancel and notify
        notifyMCP('cancelled', {});
        break;
    }
  }

  let selectionCleanMode = false;

  /**
   * Enter element selection mode
   */
  function startSelectionMode(cleanMode = false) {
    isSelecting = true;
    selectionCleanMode = cleanMode;
    currentHighlight = createHighlight();
    document.body.style.cursor = 'crosshair';

    // Add selection mode overlay text
    const overlay = document.createElement('div');
    overlay.id = 'mcp-selection-overlay';
    overlay.style.cssText = `
      position: fixed;
      top: 20px;
      left: 50%;
      transform: translateX(-50%);
      background: rgba(33, 150, 243, 0.95);
      color: white;
      padding: 12px 24px;
      border-radius: 8px;
      font-size: 14px;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      z-index: 2147483647;
      box-shadow: 0 4px 15px rgba(33, 150, 243, 0.3);
    `;
    overlay.innerHTML = `
      <strong>Select an element${cleanMode ? ' (No JS)' : ''}</strong> &nbsp; Click any element to capture it. Press ESC to cancel.
    `;
    document.body.appendChild(overlay);
    window.__mcp_selectionOverlay = overlay;

    // Add event listeners
    document.addEventListener('mousemove', onMouseMove);
    document.addEventListener('click', onElementClick, true);
    document.addEventListener('keydown', onKeyDown);
  }

  /**
   * Exit selection mode
   */
  function exitSelectionMode() {
    isSelecting = false;
    removeHighlight();

    // Remove overlay
    if (window.__mcp_selectionOverlay) {
      window.__mcp_selectionOverlay.remove();
      window.__mcp_selectionOverlay = null;
    }

    // Remove event listeners
    document.removeEventListener('mousemove', onMouseMove);
    document.removeEventListener('click', onElementClick, true);
    document.removeEventListener('keydown', onKeyDown);

    document.body.style.cursor = '';
  }

  /**
   * Mouse move handler in selection mode
   */
  function onMouseMove(e) {
    if (!isSelecting) return;

    const element = document.elementFromPoint(e.clientX, e.clientY);
    if (element) {
      updateHighlight(element);
    }
  }

  /**
   * Click handler in selection mode
   */
  function onElementClick(e) {
    if (!isSelecting) return;
    e.preventDefault();
    e.stopPropagation();

    const element = document.elementFromPoint(e.clientX, e.clientY);
    if (element) {
      // Capture selected element
      const rect = element.getBoundingClientRect();
      let html = element.outerHTML;

      // Clean HTML if in clean mode
      if (selectionCleanMode) {
        html = cleanHtml(html);
      }

      notifyMCP('element_selected', {
        html: html,
        text: element.textContent.trim(),
        tagName: element.tagName.toLowerCase(),
        id: element.id || null,
        classes: element.className || '',
        attributes: getElementAttributes(element),
        rect: {
          left: rect.left,
          top: rect.top,
          width: rect.width,
          height: rect.height
        }
      });
    }

    exitSelectionMode();
  }

  /**
   * Key down handler in selection mode
   */
  function onKeyDown(e) {
    if (e.key === 'Escape') {
      notifyMCP('selection_cancelled', {});
      exitSelectionMode();
    }
  }

  /**
   * Get element attributes
   */
  function getElementAttributes(element) {
    const attrs = {};
    if (element.attributes) {
      for (let i = 0; i < element.attributes.length; i++) {
        const attr = element.attributes[i];
        // Skip data-* attributes to reduce size
        if (!attr.name.startsWith('data-')) {
          attrs[attr.name] = attr.value;
        }
      }
    }
    return attrs;
  }

  /**
   * Initialize on page load
   */
  function init() {
    // Wait for DOM to be ready
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', createButton);
    } else {
      createButton();
    }

    // Fallback: also try after a delay in case DOM is not ready
    setTimeout(() => {
      if (!buttonCreated) {
        createButton();
      }
    }, 2000);
  }

  // Start initialization
  init();
})();
