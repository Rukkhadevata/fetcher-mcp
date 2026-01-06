import { TransportConfig } from "../transports/types.js";

/**
 * Parse command line arguments
 * @returns Transport configuration object
 */
export function parseTransportConfig(): TransportConfig {
  const args = process.argv.slice(2);
  const config: TransportConfig = {
    type: "stdio",
  };

  // Parse transport type
  const transportArg = args.find((arg) => arg.startsWith("--transport="));
  if (transportArg) {
    const transportValue = transportArg.split("=")[1].toLowerCase();
    if (transportValue === "http") {
      config.type = "http";
    }
  }

  // If HTTP transport, parse port and host
  if (config.type === "http") {
    // Parse port
    const portArg = args.find((arg) => arg.startsWith("--port="));
    if (portArg) {
      const portValue = parseInt(portArg.split("=")[1], 10);
      if (!isNaN(portValue)) {
        config.port = portValue;
      }
    }

    // Parse host
    const hostArg = args.find((arg) => arg.startsWith("--host="));
    if (hostArg) {
      config.host = hostArg.split("=")[1];
    }
  }

  return config;
}

/**
 * Check debug mode
 * @returns Whether debug mode is enabled
 */
export function isDebugMode(): boolean {
  return process.argv.includes("--debug");
}

/**
 * Get user data directory for browser persistence
 * @returns User data directory path or undefined if not specified
 */
export function getUserDataDir(): string | undefined {
  const userDataDirArg = process.argv.find((arg) => arg.startsWith("--user-data-dir="));
  if (userDataDirArg) {
    return userDataDirArg.split("=")[1];
  }
  return undefined;
}

/**
 * Get extensions directory path from command line argument
 * Supports multiple paths separated by semicolon (Windows) or colon (Unix)
 * @returns Extension directory path (first one) or undefined if not specified
 */
export function getExtensionsPath(): string | undefined {
  const extArg = process.argv.find((arg) => arg.startsWith("--load-extension="));
  if (extArg) {
    const pathValue = extArg.split("=")[1];
    // Return first path if multiple are specified
    const firstPath = pathValue.split(";").map(p => p.trim())[0];
    return firstPath || undefined;
  }
  return undefined;
}

/**
 * Get all extension paths (for multi-extension support)
 * Converts relative paths to absolute paths using the project root as base directory
 * @returns Array of extension directory paths (all absolute)
 */
export function getAllExtensionsPaths(): string[] {
  const extArg = process.argv.find((arg) => arg.startsWith("--load-extension="));
  if (extArg) {
    const pathValue = extArg.split("=")[1];
    // Split by semicolon and filter empty paths
    const paths = pathValue.split(";").map(p => p.trim()).filter(p => p.length > 0);

    // Convert relative paths to absolute paths
    return paths.map(p => {
      if (p.match(/^[a-zA-Z]:[/\\]/) || p.startsWith('/')) {
        // Already an absolute path (Windows drive letter or Unix absolute)
        return p;
      }
      // Convert relative path to absolute using project root
      const projectRoot = process.cwd();
      return `${projectRoot}/${p}`.replace(/\\/g, '/').replace(/\/+/g, '/');
    });
  }
  return [];
}

/**
 * Get WebSocket server port for extension bridge
 * @returns WebSocket port number (default 3456)
 */
export function getWebSocketPort(): number {
  const portArg = process.argv.find((arg) => arg.startsWith("--ws-port="));
  if (portArg) {
    const portValue = parseInt(portArg.split("=")[1], 10);
    if (!isNaN(portValue) && portValue > 0) {
      return portValue;
    }
  }
  return 3456;  // Default port
}
