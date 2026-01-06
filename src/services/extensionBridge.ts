import { WebSocketServer, WebSocket } from 'ws';
import { logger } from '../utils/logger.js';
import { getWebSocketPort } from '../config/index.js';

interface PendingFetch {
  resolve: (value: any) => void;
  reject: (reason: any) => void;
  timestamp: number;
}

/**
 * ExtensionBridge - WebSocket server for communication with standalone extension
 * Supports Mode 2: User manually installs extension in their browser
 */
export class ExtensionBridge {
  private wss: WebSocketServer | null = null;
  private port: number;
  private pendingFetches: Map<string, PendingFetch> = new Map();
  private connection: WebSocket | null = null;

  constructor(port?: number) {
    this.port = port || getWebSocketPort();
  }

  /**
   * Start the WebSocket server
   */
  public async start(): Promise<void> {
    return new Promise((resolve, reject) => {
      try {
        this.wss = new WebSocketServer({ port: this.port });

        this.wss.on('listening', () => {
          logger.info(`[ExtensionBridge] WebSocket server started on port ${this.port}`);
          resolve();
        });

        this.wss.on('connection', (ws: WebSocket) => {
          this.handleConnection(ws);
        });

        this.wss.on('error', (error: Error) => {
          logger.error(`[ExtensionBridge] WebSocket server error: ${error.message}`);
          reject(error);
        });
      } catch (error) {
        reject(error);
      }
    });
  }

  /**
   * Handle new WebSocket connection
   */
  private handleConnection(ws: WebSocket): void {
    logger.info('[ExtensionBridge] Extension connected');

    // Store connection
    this.connection = ws;

    // Handle incoming messages
    ws.on('message', (data: Buffer) => {
      try {
        const message = JSON.parse(data.toString());
        this.handleMessage(message);
      } catch (e) {
        logger.error(`[ExtensionBridge] Failed to parse message: ${e}`);
      }
    });

    // Handle disconnection
    ws.on('close', () => {
      logger.info('[ExtensionBridge] Extension disconnected');
      this.connection = null;
    });

    ws.on('error', (error: Error) => {
      logger.error(`[ExtensionBridge] Connection error: ${error.message}`);
    });

    // Send registration request
    this.send(ws, {
      type: 'ping',
      timestamp: Date.now()
    });
  }

  /**
   * Handle message from extension
   */
  private handleMessage(message: any): void {
    logger.debug(`[ExtensionBridge] Received: ${message.type}`);

    switch (message.type) {
      case 'register':
        // Extension registered
        logger.info(`[ExtensionBridge] Extension registered: ${message.extensionId}`);
        break;

      case 'pong':
        // Response to ping
        break;

      case 'fetch_result':
      case 'element_selected':
      case 'fetch_full':
      case 'cancelled':
      case 'selection_cancelled':
        // Complete pending fetch
        this.completeFetch(message);
        break;

      case 'ready':
        // Extension is ready for fetch
        logger.info(`[ExtensionBridge] Extension ready for: ${message.url}`);
        break;

      default:
        logger.warn(`[ExtensionBridge] Unknown message type: ${message.type}`);
    }
  }

  /**
   * Send message to extension
   */
  private send(ws: WebSocket, message: any): void {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(message));
    }
  }

  /**
   * Send command to extension
   */
  public sendCommand(command: string, data?: any): void {
    if (this.connection) {
      this.send(this.connection, {
        type: command,
        ...data,
        timestamp: Date.now()
      });
    } else {
      logger.warn('[ExtensionBridge] No extension connected');
    }
  }

  /**
   * Wait for user interaction (interactive mode for standalone extension)
   * No timeout - wait indefinitely until user interaction
   */
  public async waitForInteraction(): Promise<any> {
    const fetchId = Date.now().toString();
    logger.debug(`[ExtensionBridge] waitForInteraction called, fetchId: ${fetchId}`);

    return new Promise((resolve, reject) => {
      // Store the promise handlers
      this.pendingFetches.set(fetchId, {
        resolve,
        reject,
        timestamp: Date.now()
      });
      logger.debug(`[ExtensionBridge] Pending fetch added, fetchId: ${fetchId}`);
      // No timeout - wait indefinitely for user interaction
    });
  }

  /**
   * Complete a pending fetch
   */
  private completeFetch(message: any): void {
    logger.debug(`[ExtensionBridge] completeFetch called, message type: ${message.type}`);

    // Find pending fetch (use the most recent one)
    const entries = Array.from(this.pendingFetches.entries());
    if (entries.length > 0) {
      const [fetchId, pending] = entries[entries.length - 1];
      logger.debug(`[ExtensionBridge] Resolving fetch, fetchId: ${fetchId}`);
      pending.resolve(message);
      this.pendingFetches.delete(fetchId);
    } else {
      logger.warn('[ExtensionBridge] No pending fetch to complete');
    }
  }

  /**
   * Check if extension is connected
   */
  public isConnected(): boolean {
    return this.connection !== null && this.connection.readyState === WebSocket.OPEN;
  }

  /**
   * Stop the WebSocket server
   */
  public async stop(): Promise<void> {
    return new Promise((resolve) => {
      if (this.wss) {
        this.wss.close(() => {
          logger.info('[ExtensionBridge] WebSocket server stopped');
          this.wss = null;
          this.connection = null;
          resolve();
        });
      } else {
        resolve();
      }
    });
  }
}

// Singleton instance
let bridgeInstance: ExtensionBridge | null = null;

export function getExtensionBridge(): ExtensionBridge {
  if (!bridgeInstance) {
    bridgeInstance = new ExtensionBridge();
  }
  return bridgeInstance;
}

export function createExtensionBridge(port?: number): ExtensionBridge {
  bridgeInstance = new ExtensionBridge(port);
  return bridgeInstance;
}
