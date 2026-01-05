import { parseTransportConfig, isDebugMode, getUserDataDir } from "./args.js";
import { TransportConfig } from "../transports/types.js";

/**
 * Get application configuration
 */
export function getConfig(): {
  transport: TransportConfig;
  debug: boolean;
  userDataDir: string | undefined;
} {
  return {
    transport: parseTransportConfig(),
    debug: isDebugMode(),
    userDataDir: getUserDataDir(),
  };
}

export { isDebugMode, getUserDataDir };
