/**
 * LinkedIn Saved Posts Exporter - Universal Logging Adapter
 * Intercepts console.* calls and persists them to IndexedDB
 */

(function () {
    // Prevent double initialization
    const _global = typeof globalThis !== 'undefined' ? globalThis : (typeof self !== 'undefined' ? self : {});
    if (_global.isLoggingInitialized) return;
    _global.isLoggingInitialized = true;

    const originalConsole = {
        log: console.log,
        info: console.info,
        warn: console.warn,
        error: console.error,
        debug: console.debug
    };

    /**
     * Safe stringify for arguments
     */
    function formatArgs(args) {
        return args.map(arg => {
            try {
                if (typeof arg === 'object') {
                    if (arg instanceof Error) {
                        return arg.stack || arg.message;
                    }
                    return JSON.stringify(arg);
                }
                return String(arg);
            } catch (e) {
                return '[Circular/Unserializable]';
            }
        }).join(' ');
    }

    /**
     * Intercept console methods
     */
    function intercept(level, args) {
        // 1. Call original method (so it still shows in DevTools)
        originalConsole[level].apply(console, args);

        const message = formatArgs(args);

        // 2. RECURSION PROTECTION
        // db.js logs with [LOG TYPE] prefix - ignore these to prevent infinite loops
        if (message.startsWith('[LOG ') || message.startsWith('[SESSION]')) {
            return;
        }

        // 3. Persist to DB
        // Check if we are in a context with direct DB access (Popup / Background)
        if (typeof postsDB !== 'undefined' && postsDB.addLog) {
            // We use a "fire and forget" promise here to avoid awaiting logging
            // But we must be careful not to trigger another log if addLog fails
            postsDB.addLog(level, message)
                .catch(e => {
                    // Fail silently to avoid infinite error loop
                });
        }
        // Check if we are in a Content Script (no DB access, use messaging)
        else if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.sendMessage) {
            try {
                chrome.runtime.sendMessage({
                    action: 'LOG_ENTRY',
                    level: level,
                    message: message,
                    timestamp: new Date().toISOString(),
                    url: (typeof location !== 'undefined' ? location.href : 'background')
                });
            } catch (e) {
                // Extension context invalidated or other error - ignore
            }
        }
    }

    // Override methods
    console.log = function (...args) { intercept('info', args); };
    console.info = function (...args) { intercept('info', args); };
    console.warn = function (...args) { intercept('warning', args); };
    console.error = function (...args) { intercept('error', args); };
    console.debug = function (...args) { intercept('debug', args); }; // Map debug to info/debug in DB?

    console.log('[SYSTEM] Console logging intercepted and redirected to DB');

})();
