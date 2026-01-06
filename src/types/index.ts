export interface FetchOptions {
    timeout: number;
    waitUntil: 'load' | 'domcontentloaded' | 'networkidle' | 'commit';
    extractContent: boolean;
    maxLength: number;
    returnHtml: boolean;
    waitForNavigation: boolean;
    navigationTimeout: number;
    disableMedia: boolean;
    debug?: boolean;
    interactive?: boolean;  // Wait for user to select element
    selectMode?: boolean;   // Force element selection mode
  }
  
  export interface FetchResult {
    success: boolean;
    content: string;
    error?: string;
    index?: number;
  }