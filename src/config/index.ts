import { parseTransportConfig, isDebugMode, getUserDataDir, getExtensionsPath, getAllExtensionsPaths, getWebSocketPort } from "./args.js";
import { TransportConfig } from "../transports/types.js";

/**
 * Get application configuration
 */
export function getConfig(): {
  transport: TransportConfig;
  debug: boolean;
  userDataDir: string | undefined;
  extensionsPaths: string[];
  wsPort: number;
} {
  return {
    transport: parseTransportConfig(),
    debug: isDebugMode(),
    userDataDir: getUserDataDir(),
    extensionsPaths: getAllExtensionsPaths(),
    wsPort: getWebSocketPort(),
  };
}

export { isDebugMode, getUserDataDir, getExtensionsPath, getAllExtensionsPaths, getWebSocketPort };
