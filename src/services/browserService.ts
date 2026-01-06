import { Browser, BrowserContext, Page, chromium } from "playwright";
import { logger } from "../utils/logger.js";
import { FetchOptions } from "../types/index.js";
import { getUserDataDir, getAllExtensionsPaths } from "../config/index.js";

/**
 * Service for managing browser instances with anti-detection features
 */
export class BrowserService {
  private options: FetchOptions;
  private isDebugMode: boolean;
  private userDataDir: string | undefined;
  private executablePath: string | undefined;
  private persistentContext: BrowserContext | null = null;

  constructor(options: FetchOptions) {
    this.options = options;
    this.isDebugMode = process.argv.includes("--debug");

    // Debug mode from options takes precedence over command line flag
    if (options.debug !== undefined) {
      this.isDebugMode = options.debug;
    }

    // Initialize user data directory from command line argument
    this.userDataDir = getUserDataDir();
  }

  /**
   * Get whether debug mode is enabled
   */
  public isInDebugMode(): boolean {
    return this.isDebugMode;
  }

  /**
   * Check if using persistent context (userDataDir mode)
   */
  public isUsingPersistentContext(): boolean {
    return this.userDataDir !== undefined;
  }

  /**
   * Check if interactive mode is enabled
   */
  public isInteractiveMode(): boolean {
    return this.options.interactive === true;
  }

  /**
   * Generate a random user agent string
   */
  private getRandomUserAgent(): string {
    const userAgents = [
      // Chrome - Windows
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/123.0.0.0 Safari/537.36",
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36",
      // Chrome - Mac
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/123.0.0.0 Safari/537.36",
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36",
      // Firefox
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:123.0) Gecko/20100101 Firefox/123.0",
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:123.0) Gecko/20100101 Firefox/123.0",
      // Safari
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.3 Safari/605.1.15",
    ];
    return userAgents[Math.floor(Math.random() * userAgents.length)];
  }

  /**
   * Generate a random viewport size
   */
  private getRandomViewport(): {width: number, height: number} {
    const viewports = [
      { width: 1920, height: 1080 },
      { width: 1366, height: 768 },
      { width: 1536, height: 864 },
      { width: 1440, height: 900 },
      { width: 1280, height: 720 },
    ];
    return viewports[Math.floor(Math.random() * viewports.length)];
  }

  /**
   * Setup anti-detection script to evade browser automation detection
   */
  private async setupAntiDetection(context: BrowserContext): Promise<void> {
    await context.addInitScript(() => {
      // Override navigator.webdriver
      Object.defineProperty(navigator, 'webdriver', {
        get: () => false,
      });
      
      // Remove automation fingerprints
      delete (window as any).cdc_adoQpoasnfa76pfcZLmcfl_Array;
      delete (window as any).cdc_adoQpoasnfa76pfcZLmcfl_Promise;
      delete (window as any).cdc_adoQpoasnfa76pfcZLmcfl_Symbol;
      
      // Add Chrome object for fingerprinting evasion
      const chrome = {
        runtime: {},
      };
      
      // Add fingerprint characteristics
      (window as any).chrome = chrome;
      
      // Modify screen and navigator properties
      Object.defineProperty(screen, 'width', { value: window.innerWidth });
      Object.defineProperty(screen, 'height', { value: window.innerHeight });
      Object.defineProperty(screen, 'availWidth', { value: window.innerWidth });
      Object.defineProperty(screen, 'availHeight', { value: window.innerHeight });
      
      // Add language features
      Object.defineProperty(navigator, 'languages', {
        get: () => ['en-US', 'en'],
      });
      
      // Simulate random number of plugins
      Object.defineProperty(navigator, 'plugins', {
        get: () => {
          const plugins = [];
          for (let i = 0; i < 5 + Math.floor(Math.random() * 5); i++) {
            plugins.push({
              name: 'Plugin ' + i,
              description: 'Description ' + i,
              filename: 'plugin' + i + '.dll',
            });
          }
          return plugins;
        },
      });
    });
  }

  /**
   * Setup media handling - disable media loading if needed
   */
  private async setupMediaHandling(context: BrowserContext): Promise<void> {
    if (this.options.disableMedia) {
      await context.route("**/*", async (route) => {
        const resourceType = route.request().resourceType();
        if (["image", "stylesheet", "font", "media"].includes(resourceType)) {
          await route.abort();
        } else {
          await route.continue();
        }
      });
    }
  }

  /**
   * Get the extensions directory path from command line argument
   * Supports multiple paths separated by semicolon (Windows) or comma
   * Returns comma-separated paths for Chrome's --load-extension argument
   * Converts relative paths to absolute paths
   */
  private getExtensionsPath(): string | undefined {
    const extArg = process.argv.find((arg) => arg.startsWith("--load-extension="));
    if (extArg) {
      const pathValue = extArg.split("=")[1];
      // Split by semicolon or comma
      const paths = pathValue.split(/[;,]/).map(p => p.trim()).filter(p => p.length > 0);

      if (paths.length > 0) {
        // Convert relative paths to absolute
        const absolutePaths = paths.map(p => {
          if (p.match(/^[a-zA-Z]:[/\\]/) || p.startsWith('/')) {
            // Already an absolute path
            return p;
          }
          // Convert relative path to absolute using project root
          const projectRoot = process.cwd();
          return `${projectRoot}/${p}`.replace(/\\/g, '/').replace(/\/+/g, '/');
        });

        // Join with comma for Chrome
        return absolutePaths.join(",");
      }
    }
    return undefined;
  }

  /**
   * Create a new stealth browser instance
   * When userDataDir is specified, uses launchPersistentContext to maintain browser state
   */
  public async createBrowser(): Promise<Browser> {
    const extensionsPath = this.getExtensionsPath();

    try {
      // If userDataDir is specified, use launchPersistentContext for persistent state
      if (this.userDataDir) {
        logger.debug(`[BrowserService] userDataDir: ${this.userDataDir}`);
        logger.debug(`[BrowserService] extensionsPath: ${extensionsPath}`);
        logger.debug(`[BrowserService] isDebugMode: ${this.isDebugMode}`);

        // For persistent context, let Chrome determine window size automatically
        // This ensures position:fixed elements work correctly with the actual viewport
        const args: string[] = [
          '--disable-blink-features=AutomationControlled',
          '--disable-features=IsolateOrigins,site-per-process',
          '--no-sandbox',
          '--disable-setuid-sandbox',
          '--disable-dev-shm-usage',
          '--disable-webgl',
          '--disable-infobars',
        ];

        // Load extensions if specified
        if (extensionsPath) {
          // Both --disable-extensions-except and --load-extension are required
          args.push('--disable-extensions-except=' + extensionsPath);
          args.push('--load-extension=' + extensionsPath);
          logger.debug(`[BrowserService] Extension args added: --load-extension=${extensionsPath}`);
        }

        logger.debug(`[BrowserService] All args: ${args.join(' ')}`);

        const context = await chromium.launchPersistentContext(this.userDataDir, {
          headless: !this.isDebugMode,
          channel: 'chromium',
          args: args,
          viewport: null,  // null makes viewport depend on host window size defined by OS
        });
        // Store the persistent context for later use
        this.persistentContext = context;
        // Return a minimal Browser-like object for compatibility
        return context.browser() as Browser;
      }

      // Default: use standard launch without userDataDir
      // For non-persistent mode, random viewport helps fingerprinting evasion
      const viewport = this.getRandomViewport();
      return await chromium.launch({
        headless: !this.isDebugMode,
        args: [
          '--disable-blink-features=AutomationControlled',
          '--disable-features=IsolateOrigins,site-per-process',
          '--no-sandbox',
          '--disable-setuid-sandbox',
          '--disable-dev-shm-usage',
          '--disable-webgl',
          '--disable-infobars',
          '--window-size=' + viewport.width + ',' + viewport.height,
          '--disable-extensions'
        ]
      });
    } catch (error: any) {
      // Check if the error is related to missing browser installation
      if (this.isBrowserNotInstalledError(error)) {
        const enhancedError = new Error(
          `Browser not installed. ${error.message}\n\n` +
          `💡 To fix this issue, please call the 'browser_install' tool to install the required browser binaries.`
        );
        enhancedError.name = 'BrowserNotInstalledError';
        throw enhancedError;
      }
      throw error;
    }
  }

  /**
   * Check if error is related to browser not being installed
   */
  private isBrowserNotInstalledError(error: any): boolean {
    const errorMessage = error.message?.toLowerCase() || '';

    return errorMessage.includes('executable doesn\'t exist') ||
           errorMessage.includes('browser not found') ||
           errorMessage.includes('could not find browser') ||
           errorMessage.includes('failed to launch browser') ||
           errorMessage.includes('browser executable not found') ||
           errorMessage.includes('chromium browser not found');
  }

  /**
   * Create a new browser context with stealth configurations
   */
  public async createContext(browser: Browser): Promise<{ context: BrowserContext, viewport: {width: number, height: number} }> {
    const viewport = this.getRandomViewport();

    // If we have a persistent context (from launchPersistentContext), use it directly
    // This preserves cookies, extensions, and browser state
    if (this.persistentContext) {
      return { context: this.persistentContext, viewport };
    }

    const context = await browser.newContext({
      javaScriptEnabled: true,
      ignoreHTTPSErrors: true,
      userAgent: this.getRandomUserAgent(),
      viewport: viewport,
      deviceScaleFactor: Math.random() > 0.5 ? 1 : 2,
      isMobile: false,
      hasTouch: false,
      locale: 'en-US',
      timezoneId: 'America/New_York',
      colorScheme: 'light',
      acceptDownloads: true,
      extraHTTPHeaders: {
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9',
        'Accept-Encoding': 'gzip, deflate, br',
        'DNT': '1',
        'Connection': 'keep-alive',
        'Upgrade-Insecure-Requests': '1',
        'Sec-Fetch-Dest': 'document',
        'Sec-Fetch-Mode': 'navigate',
        'Sec-Fetch-Site': 'none',
        'Sec-Fetch-User': '?1',
        'Cache-Control': 'max-age=0',
      }
    });

    // Set up anti-detection measures
    await this.setupAntiDetection(context);

    // Configure media handling
    await this.setupMediaHandling(context);

    return { context, viewport };
  }

  /**
   * Create a new page
   * When using persistent context, reuse the existing first page to preserve state
   */
  public async createPage(context: BrowserContext, viewport: {width: number, height: number}): Promise<Page> {
    // If using persistent context, get the first existing page instead of creating a new one
    // This preserves the browser state and avoids creating additional windows
    if (this.persistentContext) {
      const pages = this.persistentContext.pages();
      if (pages.length > 0) {
        return pages[0];
      }
    }
    const page = await context.newPage();
    return page;
  }

  /**
   * Clean up resources
   * When using persistent context, only close the page, keep browser running to preserve state
   */
  public async cleanup(browser: Browser | null, page: Page | null): Promise<void> {
    // When using persistent context, never close the browser - state must be preserved
    if (this.isUsingPersistentContext()) {
      logger.debug(`Persistent context mode - keeping browser open for state preservation`);
      return;
    }

    if (!this.isDebugMode) {
      if (page) {
        await page
          .close()
          .catch((e) => logger.error(`Failed to close page: ${e.message}`));
      }
      if (browser) {
        await browser
          .close()
          .catch((e) => logger.error(`Failed to close browser: ${e.message}`));
      }
    }
  }
}