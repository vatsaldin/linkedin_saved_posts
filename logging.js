/**
 * LinkedIn Saved Posts Exporter - Universal Logging Adapter
 * Intercepts console.* calls and sends them to the backend server.
 * No IndexedDB dependency — just fire-and-forget POST to localhost:3000/logs.
 */

(function () {
    // Prevent double initialization
    const _global = typeof globalThis !== 'undefined' ? globalThis : (typeof self !== 'undefined' ? self : {});
    if (_global.isLoggingInitialized) return;
    _global.isLoggingInitialized = true;

    const BACKEND_URL = 'http://localhost:3000/logs';

    const originalConsole = {
        log: console.log,
        info: console.info,
        warn: console.warn,
        error: console.error,
        debug: console.debug
    };

    // Map console method names to log type names for the backend
    const levelToType = {
        log: 'info',
        info: 'info',
        warn: 'warning',
        error: 'error',
        debug: 'debug'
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
     * Send log to backend (fire-and-forget)
     */
    function sendToBackend(type, message) {
        try {
            fetch(BACKEND_URL, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    type: type,
                    message: message,
                    timestamp: new Date().toISOString(),
                    url: (typeof location !== 'undefined' ? location.href : 'unknown'),
                    userAgent: (typeof navigator !== 'undefined' ? navigator.userAgent : 'unknown')
                })
            }).catch(() => {
                // Backend offline — silently ignore
            });
        } catch (e) {
            // fetch not available or other error — silently ignore
        }
    }

    /**
     * Intercept console methods
     */
    function intercept(level, args) {
        // 1. Call original method (so it still shows in DevTools)
        if (originalConsole[level]) {
            originalConsole[level].apply(console, args);
        }

        const message = formatArgs(args);

        // 2. Skip internal prefixed messages to avoid noise
        if (message.startsWith('[LOG ') || message.startsWith('[SESSION]') || message.startsWith('[SYSTEM]') || message.startsWith('[SERVER]')) {
            return;
        }

        // 3. Send to backend
        const type = levelToType[level] || level;
        sendToBackend(type, message);
    }

    // Override methods — level names MUST match originalConsole keys
    console.log = function (...args) { intercept('log', args); };
    console.info = function (...args) { intercept('info', args); };
    console.warn = function (...args) { intercept('warn', args); };
    console.error = function (...args) { intercept('error', args); };
    console.debug = function (...args) { intercept('debug', args); };

    console.log('[SYSTEM] Console logging intercepted and redirected to backend');

})();
