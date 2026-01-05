import { WebContentProcessor } from "../services/webContentProcessor.js";
import { browserManager } from "../services/browserManager.js";
import { FetchOptions } from "../types/index.js";
import { logger } from "../utils/logger.js";
import { validateUrlProtocol } from "../utils/urlValidator.js";

/**
 * Tool definition for fetch_url
 */
export const fetchUrlTool = {
  name: "fetch_url",
  description: "Retrieve web page content from a specified URL",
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

  const options: FetchOptions = {
    timeout: Number(args?.timeout) || 60000,  // 增加到 60 秒
    waitUntil: String(args?.waitUntil || "load") as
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

    // Navigate to the URL with auto-retry for timeout/connection errors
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
 * Navigate to URL with automatic retry on timeout/connection errors
 * This helps when proxy extensions need time to initialize on new tabs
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
