import { WebContentProcessor } from "../services/webContentProcessor.js";
import { browserManager } from "../services/browserManager.js";
import { getExtensionBridge } from "../services/extensionBridge.js";
import { FetchOptions } from "../types/index.js";
import { logger } from "../utils/logger.js";
import { validateUrlProtocol } from "../utils/urlValidator.js";

/**
 * Tool definition for fetch_url
 */
export const fetchUrlTool = {
  name: "fetch_url",
  description: "Retrieve web page content from a specified URL. Use interactive=true to let user select specific content element.",
  inputSchema: {
    type: "object",
    properties: {
      url: {
        type: "string",
        description:
          "URL to fetch. Make sure to include the schema (http:// or https:// if not defined, preferring https for most cases)",
      },
      timeout: {
        type: "number",
        description:
          "Page loading timeout in milliseconds, default is 30000 (30 seconds)",
      },
      waitUntil: {
        type: "string",
        description:
          "Specifies when navigation is considered complete, options: 'load', 'domcontentloaded', 'networkidle', 'commit', default is 'load'",
      },
      extractContent: {
        type: "boolean",
        description:
          "Whether to intelligently extract the main content, default is true",
      },
      maxLength: {
        type: "number",
        description:
          "Maximum length of returned content (in characters), default is no limit",
      },
      returnHtml: {
        type: "boolean",
        description:
          "Whether to return HTML content instead of Markdown, default is false",
      },
      waitForNavigation: {
        type: "boolean",
        description:
          "Whether to wait for additional navigation after initial page load (useful for sites with anti-bot verification), default is false",
      },
      navigationTimeout: {
        type: "number",
        description:
          "Maximum time to wait for additional navigation in milliseconds, default is 10000 (10 seconds)",
      },
      disableMedia: {
        type: "boolean",
        description:
          "Whether to disable media resources (images, stylesheets, fonts, media), default is true",
      },
      debug: {
        type: "boolean",
        description:
          "Whether to enable debug mode (showing browser window), overrides the --debug command line flag if specified",
      },
      interactive: {
        type: "boolean",
        description:
          "Enable interactive mode - wait for user to click 'Fetch' button or select an element. Default is false. Extension required.",
      },
      selectMode: {
        type: "boolean",
        description:
          "When interactive=true, force element selection mode. User must select a specific element. Default is false.",
      },
    },
    required: ["url"],
  },
};

/**
 * Implementation of the fetch_url tool
 */
export async function fetchUrl(args: any) {
  const url = String(args?.url || "");
  if (!url) {
    logger.error(`URL parameter missing`);
    throw new Error("URL parameter is required");
  }

  // Validate URL protocol for security (only allow HTTP and HTTPS)
  validateUrlProtocol(url);

  // Check interactive mode first (needed for waitUntil default)
  const isInteractive = args?.interactive === true;

  const options: FetchOptions = {
    timeout: Number(args?.timeout) || 60000,
    // In interactive mode, default to 'domcontentloaded' for faster initial display
    // User can see the content and interact while resources continue loading
    waitUntil: String(args?.waitUntil || (isInteractive ? "domcontentloaded" : "load")) as
      | "load"
      | "domcontentloaded"
      | "networkidle"
      | "commit",
    extractContent: args?.extractContent !== false,
    maxLength: Number(args?.maxLength) || 0,
    returnHtml: args?.returnHtml === true,
    waitForNavigation: args?.waitForNavigation === true,
    navigationTimeout: Number(args?.navigationTimeout) || 10000,
    disableMedia: args?.disableMedia !== false,
    debug: args?.debug,
    interactive: isInteractive,
    selectMode: args?.selectMode === true,
  };

  // Create content processor
  const processor = new WebContentProcessor(options, "[FetchURL]");

  if (browserManager.getBrowserService()?.isInDebugMode()) {
    logger.debug(`Debug mode enabled for URL: ${url}`);
  }

  try {
    // Initialize or reuse browser
    await browserManager.initialize(options);

    // Get a new page (new tab)
    const page = await browserManager.getPage();

    // Check if interactive mode
    if (options.interactive) {
      return await handleInteractiveFetch(page, url, processor, options);
    }

    // Normal mode with auto-retry
    const result = await navigateWithRetry(page, url, processor, options);

    return {
      content: [{ type: "text", text: result.content }],
    };
  } catch (error: any) {
    logger.error(`[FetchURL] Error: ${error.message}`);
    throw error;
  }
}

/**
 * Handle interactive fetch - wait for user to select content
 * Uses extensionBridge for WebSocket communication with the extension
 */
async function handleInteractiveFetch(
  page: any,
  url: string,
  processor: WebContentProcessor,
  options: FetchOptions
): Promise<{ content: [{ type: string; text: string }] }> {
  logger.info(`[FetchURL] Interactive mode enabled for ${url}`);

  // In interactive mode, navigate to the page and handle errors gracefully
  // The page should remain accessible even if "load" event doesn't fire
  logger.info(`[FetchURL] Navigating to ${url}...`);
  try {
    await page.goto(url, {
      timeout: options.timeout,
      waitUntil: options.waitUntil,
    });
    logger.info(`[FetchURL] Page loaded successfully`);
  } catch (error: any) {
    // In interactive mode, don't let navigation errors prevent user interaction
    // The page may still be accessible (content loaded but "load" event pending)
    logger.warn(`[FetchURL] Page navigation warning: ${error.message}`);
    logger.info(`[FetchURL] Proceeding with interactive mode - page should be accessible`);
  }

  logger.info(`[FetchURL] Waiting for user to select content...`);

  // Use extensionBridge to wait for user interaction via WebSocket
  const bridge = getExtensionBridge();
  const result = await bridge.waitForInteraction();

  logger.info(`[FetchURL] Received user selection: ${result.type}`);

  // Process based on user action
  if (result.type === 'cancelled' || result.type === 'selection_cancelled') {
    throw new Error("User cancelled the fetch operation");
  }

  // If user selected an element
  if (result.type === 'element_selected') {
    // Use the selected HTML
    const html = result.html || '';
    const pageTitle = result.title || '';

    // Process the selected content
    const processedContent = await processor.processContent(html, url);
    const formattedContent = `Title: ${pageTitle}\nURL: ${url}\nContent:\n\n${processedContent}`;

    return {
      content: [{ type: "text", text: formattedContent }],
    };
  }

  // If user clicked "Fetch Full Page"
  if (result.type === 'fetch_full') {
    // Use the full page content
    const html = result.html || '';

    // Process the content
    const processedContent = await processor.processContent(html, url);
    const formattedContent = `Title: ${result.title || ''}\nURL: ${url}\nContent:\n\n${processedContent}`;

    return {
      content: [{ type: "text", text: formattedContent }],
    };
  }

  // Fallback: navigate and fetch normally
  logger.warn(`[FetchURL] Unknown result type: ${result.type}, falling back to normal fetch`);
  const navResult = await navigateWithRetry(page, url, processor, options);

  return {
    content: [{ type: "text", text: navResult.content }],
  };
}

/**
 * Navigate to URL with automatic retry on timeout/connection errors
 */
async function navigateWithRetry(
  page: any,
  url: string,
  processor: WebContentProcessor,
  options: FetchOptions
): Promise<{ content: string }> {
  const maxRetries = 2;
  let attempt = 0;

  while (attempt < maxRetries) {
    attempt++;
    logger.info(`[FetchURL] Navigating to ${url} (attempt ${attempt}/${maxRetries})`);

    try {
      await page.goto(url, {
        timeout: options.timeout,
        waitUntil: options.waitUntil,
      });

      // Process page content
      const result = await processor.processPageContent(page, url);
      return { content: result.content };
    } catch (error: any) {
      const errorMsg = error.message.toLowerCase();
      const isRetryableError =
        errorMsg.includes("timeout") ||
        errorMsg.includes("timed_out") ||
        errorMsg.includes("timed out") ||
        errorMsg.includes("connection") ||
        errorMsg.includes("net::err_");

      if (isRetryableError && attempt < maxRetries) {
        logger.warn(`[FetchURL] Navigation failed: ${error.message}. Retrying...`);
        // Small delay before retry
        await new Promise(resolve => setTimeout(resolve, 1000));
        continue;
      }

      // If not retryable or max retries reached, throw the error
      throw error;
    }
  }

  throw new Error(`Failed to navigate to ${url} after ${maxRetries} attempts`);
}
