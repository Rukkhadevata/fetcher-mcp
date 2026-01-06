import { Browser, BrowserContext, Page } from "playwright";
import { BrowserService } from "./browserService.js";
import { getExtensionBridge, ExtensionBridge } from "./extensionBridge.js";
import { FetchOptions } from "../types/index.js";
import { logger } from "../utils/logger.js";

/**
 * Singleton browser manager to reuse browser instances across requests
 * This preserves browser state (cookies, extensions, etc.)
 */
class BrowserManager {
  private static instance: BrowserManager;
  private browser: Browser | null = null;
  private context: BrowserContext | null = null;
  private page: Page | null = null;
  private browserService: BrowserService | null = null;
  private extensionBridge: ExtensionBridge | null = null;
  private initialized = false;

  private constructor() {}

  /**
   * Get the singleton instance
   */
  public static getInstance(): BrowserManager {
    if (!BrowserManager.instance) {
      BrowserManager.instance = new BrowserManager();
    }
    return BrowserManager.instance;
  }

  /**
   * Initialize browser, context, and extension bridge if not already done
   */
  public async initialize(options: FetchOptions): Promise<void> {
    // Start extension bridge first if needed (before the early return)
    if (options.interactive) {
      if (!this.extensionBridge) {
        logger.info("[BrowserManager] Starting extension bridge for interactive mode...");
        this.extensionBridge = getExtensionBridge();
        await this.extensionBridge.start();
        logger.info("[BrowserManager] Extension bridge started");
      }
    }

    if (this.initialized && this.browser && this.context) {
      logger.debug("[BrowserManager] Browser already initialized, reusing...");
      return;
    }

    logger.info("[BrowserManager] Initializing browser...");

    this.browserService = new BrowserService(options);
    this.browser = await this.browserService.createBrowser();
    const result = await this.browserService.createContext(this.browser);
    this.context = result.context;
    this.page = await this.browserService.createPage(this.context, result.viewport);

    this.initialized = true;
    logger.info("[BrowserManager] Browser initialized successfully");
  }

  /**
   * Get the current page (creates a new one if needed)
   */
  public async getPage(): Promise<Page> {
    if (!this.initialized || !this.browserService) {
      throw new Error("BrowserManager not initialized. Call initialize() first.");
    }

    // Create a new page in a new tab
    if (this.context) {
      this.page = await this.context.newPage();
      logger.debug("[BrowserManager] Created new page (tab)");
      return this.page;
    } else {
      throw new Error("Browser context not available");
    }
  }

  /**
   * Get the browser service for cleanup operations
   */
  public getBrowserService(): BrowserService | null {
    return this.browserService;
  }

  /**
   * Check if browser is initialized
   */
  public isInitialized(): boolean {
    return this.initialized;
  }

  /**
   * Get current page for navigation
   */
  public getCurrentPage(): Page | null {
    return this.page;
  }

  /**
   * Navigate to a URL on the current page
   */
  public async navigateTo(url: string): Promise<void> {
    const page = await this.getPage();
    await page.goto(url);
  }

  /**
   * Clean up resources
   * Only closes if not using persistent context (userDataDir mode)
   */
  public async cleanup(): Promise<void> {
    if (this.browserService) {
      await this.browserService.cleanup(this.browser, this.page);
    }
  }

  /**
   * Force cleanup (for shutdown)
   */
  public async forceClose(): Promise<void> {
    if (this.page) {
      await this.page.close().catch((e) => logger.error(`Failed to close page: ${e.message}`));
      this.page = null;
    }
    if (this.browser) {
      await this.browser.close().catch((e) => logger.error(`Failed to close browser: ${e.message}`));
      this.browser = null;
    }
    this.initialized = false;
    logger.info("[BrowserManager] Browser closed");
  }
}

export const browserManager = BrowserManager.getInstance();
