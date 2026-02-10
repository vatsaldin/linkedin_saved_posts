/**
 * IndexedDB Database Manager for LinkedIn Saved Posts Exporter
 * Version: 2.9.1 - Fixed template literals
 * Provides persistent caching with CHUNKED COMMITS to prevent data loss
 */

const DB_NAME = 'LinkedInPostsDB';
const DB_VERSION = 3;
const STORE_NAME = 'posts';
const META_STORE = 'metadata';
const LOGS_STORE = 'logs';
const CHUNK_SIZE = 100; // Commit every 100 posts to prevent data loss

// Log types for categorization
const LOG_TYPES = {
  ERROR: 'error',
  CRASH: 'crash',
  RELOAD: 'reload',
  EXTRACTION: 'extraction',
  PERFORMANCE: 'performance',
  WARNING: 'warning',
  INFO: 'info'
};

class PostsDatabase {
  constructor() {
    this.db = null;
    this.isReady = false;
  }

  /**
   * Initialize the database connection
   * @returns {Promise<IDBDatabase>}
   */
  async init() {
    if (this.db && this.isReady) {
      return this.db;
    }

    return new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);

      request.onerror = (event) => {
        console.error('Database error:', event.target.error);
        reject(event.target.error);
      };

      request.onsuccess = (event) => {
        this.db = event.target.result;
        this.isReady = true;
        console.log('IndexedDB initialized successfully');
        resolve(this.db);
      };

      request.onupgradeneeded = async (event) => {
        const db = event.target.result;
        const transaction = event.transaction;
        const oldVersion = event.oldVersion;

        console.log('Database upgradeneeded: ' + oldVersion + ' to ' + event.newVersion);

        // Handle V1/V2 to V3 migration (Change Primary Key)
        if (oldVersion < 3) {
          if (db.objectStoreNames.contains(STORE_NAME)) {
            const currentStore = transaction.objectStore(STORE_NAME);
            if (currentStore.keyPath === 'id' && currentStore.autoIncrement === true) {
              // It's the old schema. We must migrate.
              console.log("Migrating schema: Changing Primary Key to string...");

              // 1. Read all data
              const getAllRequest = currentStore.getAll();

              getAllRequest.onsuccess = () => {
                const allPosts = getAllRequest.result;

                // 2. Delete old store
                db.deleteObjectStore(STORE_NAME);

                // 3. Create new store
                const newStore = db.createObjectStore(STORE_NAME, { keyPath: 'id' });

                // Re-create indexes
                newStore.createIndex('postUrl', 'postUrl', { unique: false });
                newStore.createIndex('author', 'author', { unique: false });
                newStore.createIndex('extractedAt', 'extractedAt', { unique: false });
                newStore.createIndex('hash', 'hash', { unique: false }); // Index on hash (which is possibly the ID too)

                // 4. Migrate data
                let migratedCount = 0;
                allPosts.forEach(post => {
                  // Ensure we have a string ID
                  if (typeof post.id === 'number' || !post.id) {
                    // Use hash as the stable ID, or postUrl
                    // Use simplistic generation here if methods not avail in migration scope easily (they are on class instance)
                    const pAuthor = post.author || 'unknown';
                    const pText = post.postText || post.text || '';
                    const pUrl = post.postUrl || '';
                    const hashString = pAuthor + '_' + pText + '_' + pUrl;
                    let hash = 0;
                    for (let i = 0; i < hashString.length; i++) {
                      const char = hashString.charCodeAt(i);
                      hash = ((hash << 5) - hash) + char;
                      hash = hash & hash;
                    }
                    post.id = post.hash || post.postUrl || ('post_' + Math.abs(hash));
                  }
                  newStore.add(post);
                  migratedCount++;
                });
                console.log('Migrated ' + migratedCount + ' posts to new schema (v3)');
              };

              getAllRequest.onerror = (e) => {
                console.error("Critical error migrating data:", e);
              };
            }
          }
        } else {
          // Fresh create
          if (!db.objectStoreNames.contains(STORE_NAME)) {
            const postsStore = db.createObjectStore(STORE_NAME, { keyPath: 'id' });
            postsStore.createIndex('postUrl', 'postUrl', { unique: false });
            postsStore.createIndex('author', 'author', { unique: false });
            postsStore.createIndex('extractedAt', 'extractedAt', { unique: false });
            postsStore.createIndex('hash', 'hash', { unique: false });
            console.log('Posts store created with new v3 schema');
          }
        }

        // Create metadata store for statistics and settings
        if (!db.objectStoreNames.contains(META_STORE)) {
          db.createObjectStore(META_STORE, { keyPath: 'key' });
          console.log('Metadata store created');
        }

        // Create logs store for error/event tracking
        if (!db.objectStoreNames.contains(LOGS_STORE)) {
          const logsStore = db.createObjectStore(LOGS_STORE, {
            keyPath: 'id',
            autoIncrement: true
          });

          logsStore.createIndex('type', 'type', { unique: false });
          logsStore.createIndex('timestamp', 'timestamp', { unique: false });
          logsStore.createIndex('sessionId', 'sessionId', { unique: false });
          console.log('Logs store created');
        }
      };
    });
  }

  /**
   * Generate a unique hash for a post
   * @private
   */
  _generateHash(post) {
    const pAuthor = post.author || 'unknown';
    const pText = post.postText || post.text || '';
    const pUrl = post.postUrl || '';
    const hashString = pAuthor + '_' + pText + '_' + pUrl;

    let hash = 0;
    for (let i = 0; i < hashString.length; i++) {
      const char = hashString.charCodeAt(i);
      hash = ((hash << 5) - hash) + char;
      hash = hash & hash;
    }
    return 'post_' + Math.abs(hash);
  }

  /**
   * Get current session ID
   * @private
   */
  async _getSessionId() {
    let sessionId = await this.getMetadata('currentSessionId');

    if (!sessionId) {
      sessionId = 'session_' + Date.now() + '_' + Math.random().toString(36).substr(2, 9);
      await this.setMetadata('currentSessionId', sessionId);
    }

    return sessionId;
  }

  /**
   * Start a new extraction session
   * @returns {Promise<string>} - New session ID
   */
  async startNewSession() {
    const sessionId = 'session_' + Date.now() + '_' + Math.random().toString(36).substr(2, 9);
    await this.setMetadata('currentSessionId', sessionId);
    console.log('[SESSION] New extraction session started: ' + sessionId);
    return sessionId;
  }

  /**
   * CRITICAL: Add posts in CHUNKS using NATIVE DEDUPLICATION
   * @param {Array} posts - Array of post objects
   * @returns {Promise<Object>} - Result
   */
  async addPostsChunked(posts, onProgress = null) {
    await this.init();

    console.log('🔄 Starting save of ' + posts.length + ' posts (Native Dedupe Mode)');

    // Prepare posts with IDs
    const preparedPosts = posts.map(post => {
      // Ensure ID is set to our unique key (hash or url)
      let id = post.hash;
      if (!id) {
        id = this._generateHash(post);
      }

      return {
        ...post,
        id: id,
        hash: id // Ensure hash property matches ID
      };
    });

    let totalAdded = 0;
    let totalDuplicates = 0;
    const chunkDetails = {
      added: 0,
      duplicates: 0,
      errors: 0
    };

    const chunks = [];
    for (let i = 0; i < preparedPosts.length; i += CHUNK_SIZE) {
      chunks.push(preparedPosts.slice(i, i + CHUNK_SIZE));
    }

    for (let i = 0; i < chunks.length; i++) {
      const chunk = chunks[i];

      // Sync to backend first (fire and forget)
      chunk.forEach(post => this.syncPostToBackend(post));

      await new Promise((resolve, reject) => {
        const transaction = this.db.transaction([STORE_NAME], 'readwrite');
        const store = transaction.objectStore(STORE_NAME);

        transaction.oncomplete = () => {
          resolve();
        };

        transaction.onerror = (e) => {
          console.error("Transaction error", e);
          resolve();
        };

        chunk.forEach(post => {
          // native dedupe: add() throws if key exists
          const request = store.add(post);

          request.onsuccess = () => {
            totalAdded++;
          };

          request.onerror = (e) => {
            // Check if it's a constraint error (duplicate)
            if (e.target.error.name === 'ConstraintError') {
              e.preventDefault(); // Prevent transaction abort
              e.stopPropagation();
              totalDuplicates++;
            } else {
              console.error("Add error", e.target.error);
            }
          };
        });
      });

      if (onProgress) {
        onProgress({
          chunksProcessed: i + 1,
          totalChunks: chunks.length,
          postsAdded: totalAdded,
          duplicatesSkipped: totalDuplicates
        });
      }
    }

    // Update last extraction time
    await this.setMetadata('lastExtraction', new Date().toISOString());

    const finalTotal = await new Promise((resolve) => {
      const transaction = this.db.transaction([STORE_NAME], 'readonly');
      const store = transaction.objectStore(STORE_NAME);
      const countReq = store.count();
      countReq.onsuccess = () => resolve(countReq.result);
      countReq.onerror = () => resolve(0);
    });

    console.log('✨ Save complete: ' + totalAdded + ' added, ' + totalDuplicates + ' duplicates, ' + finalTotal + ' total');

    return {
      addedCount: totalAdded,
      duplicateCount: totalDuplicates,
      total: finalTotal
    };
  }

  /**
   * Sync a post to the local backend server
   * @param {Object} post 
   */
  async syncPostToBackend(post) {
    try {
      fetch('http://localhost:3000/posts', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(post)
      }).catch(err => {
        console.warn('Backend sync failed (server likely offline):', err.message);
      });
    } catch (e) {
      console.warn('Backend sync error:', e);
    }
  }

  /**
   * Legacy method - now uses chunked approach
   * @deprecated Use addPostsChunked for better crash resilience
   */
  async addPosts(posts) {
    console.warn('Using legacy addPosts - consider addPostsChunked for better reliability');
    return this.addPostsChunked(posts);
  }

  /**
   * Batch add posts in a single transaction
   * @private
   */
  async _batchAdd(posts) {
    return new Promise((resolve, reject) => {
      const transaction = this.db.transaction([STORE_NAME], 'readwrite');
      const store = transaction.objectStore(STORE_NAME);

      let completed = 0;

      transaction.oncomplete = () => {
        resolve(completed);
      };

      transaction.onerror = (event) => {
        console.error('Transaction error:', event.target.error);
        reject(event.target.error);
      };

      posts.forEach(post => {
        const request = store.add(post);
        request.onsuccess = () => completed++;
        request.onerror = (e) => {
          console.error('Add error for post:', post.hash, e.target.error);
        };
      });
    });
  }

  /**
   * Get total post count efficiently
   * @returns {Promise<number>}
   */
  async getPostsCount() {
    await this.init();
    return new Promise((resolve) => {
      const t = this.db.transaction([STORE_NAME], 'readonly');
      const s = t.objectStore(STORE_NAME);
      const req = s.count();
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(0);
    });
  }

  /**
   * Get posts with pagination (efficent for large exports)
   * @param {number} offset 
   * @param {number} limit 
   * @returns {Promise<Array>}
   */
  async getPostsPaginated(offset, limit) {
    await this.init();
    return new Promise((resolve, reject) => {
      const transaction = this.db.transaction([STORE_NAME], 'readonly');
      const store = transaction.objectStore(STORE_NAME);
      const posts = [];
      let advanced = false;

      // Use cursor to skip 'offset' items efficiently without loading them
      const request = store.openCursor();

      request.onsuccess = (event) => {
        const cursor = event.target.result;

        if (!cursor) {
          resolve(posts);
          return;
        }

        if (offset > 0 && !advanced) {
          advanced = true;
          cursor.advance(offset);
          return;
        }

        // Collect items
        posts.push(cursor.value);

        if (posts.length < limit) {
          cursor.continue();
        } else {
          resolve(posts);
        }
      };

      request.onerror = (event) => {
        reject(event.target.error);
      };
    });
  }

  /**
   * Get all posts from the database (Legacy - Warning: High Memory)
   * @param {Object} options - Query options (limit, offset, orderBy)
   * @returns {Promise<Array>}
   */
  async getAllPosts(options = {}) {
    await this.init();

    return new Promise((resolve, reject) => {
      const transaction = this.db.transaction([STORE_NAME], 'readonly');
      const store = transaction.objectStore(STORE_NAME);
      const request = store.getAll();

      request.onsuccess = (event) => {
        let posts = event.target.result;

        // Apply options
        if (options.orderBy === 'recent') {
          posts = posts.sort((a, b) =>
            new Date(b.extractedAt) - new Date(a.extractedAt)
          );
        }

        if (options.offset) {
          posts = posts.slice(options.offset);
        }

        if (options.limit) {
          posts = posts.slice(0, options.limit);
        }

        resolve(posts);
      };

      request.onerror = (event) => {
        reject(event.target.error);
      };
    });
  }

  /**
   * Search posts by text (case-insensitive)
   * @param {string} searchTerm
   * @returns {Promise<Array>}
   */
  async searchPosts(searchTerm) {
    const allPosts = await this.getAllPosts();
    const term = searchTerm.toLowerCase();

    return allPosts.filter(post =>
      (post.text && post.text.toLowerCase().includes(term)) ||
      (post.author && post.author.toLowerCase().includes(term))
    );
  }

  /**
   * Get posts by author
   * @param {string} authorName
   * @returns {Promise<Array>}
   */
  async getPostsByAuthor(authorName) {
    await this.init();

    return new Promise((resolve, reject) => {
      const transaction = this.db.transaction([STORE_NAME], 'readonly');
      const store = transaction.objectStore(STORE_NAME);
      const index = store.index('author');
      const request = index.getAll(authorName);

      request.onsuccess = (event) => {
        resolve(event.target.result);
      };

      request.onerror = (event) => {
        reject(event.target.error);
      };
    });
  }

  /**
   * Get database statistics
   * @returns {Promise<Object>}
   */
  async getStats() {
    await this.init();

    // Optimize: fetching all posts for stats is heavy.
    // Ideally we maintain stats in metadata, but for now we trust getAllPosts unless we optimize this too.
    // With chunking, maybe we can just get count?
    // Let's optimize to use count() for totalPosts if possible, but distinct authors requires iteration.
    // For now, keep as is to ensure backward capability, but be aware of memory.
    // Users asked about removing global array, so getAllPosts here is still loaded in memory momentarily.
    // We should optimize this to iterate with cursor if really needed.

    // Quick fix: Use count for total.
    const totalPosts = await new Promise((resolve) => {
      const t = this.db.transaction([STORE_NAME], 'readonly');
      const s = t.objectStore(STORE_NAME);
      const req = s.count();
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(0);
    });

    const lastExtraction = await this.getMetadata('lastExtraction');

    // We skip uniqueAuthors for now to save memory or fetch only if small db.
    // Let's just return totalPosts to be fast.

    return {
      totalPosts: totalPosts,
      uniqueAuthors: 0, // Disabled for performance
      lastExtraction: lastExtraction,
      databaseSize: 0 // Disabled
    };
  }

  /**
   * Get all post keys (IDs) efficiently for fast deduplication
   * @returns {Promise<Array>}
   */
  async getAllPostKeys() {
    await this.init();
    return new Promise((resolve, reject) => {
      const transaction = this.db.transaction([STORE_NAME], 'readonly');
      const store = transaction.objectStore(STORE_NAME);
      const request = store.getAllKeys();

      request.onsuccess = (event) => {
        resolve(event.target.result);
      };

      request.onerror = (event) => {
        reject(event.target.error);
      };
    });
  }

  /**
   * Set metadata value
   * @param {string} key
   * @param {any} value
   */
  async setMetadata(key, value) {
    await this.init();

    return new Promise((resolve, reject) => {
      const transaction = this.db.transaction([META_STORE], 'readwrite');
      const store = transaction.objectStore(META_STORE);
      const request = store.put({ key, value });

      request.onsuccess = () => resolve(value);
      request.onerror = (event) => reject(event.target.error);
    });
  }

  /**
   * Get metadata value
   * @param {string} key
   * @returns {Promise<any>}
   */
  async getMetadata(key) {
    await this.init();

    return new Promise((resolve, reject) => {
      const transaction = this.db.transaction([META_STORE], 'readonly');
      const store = transaction.objectStore(META_STORE);
      const request = store.get(key);

      request.onsuccess = (event) => {
        resolve(event.target.result?.value || null);
      };

      request.onerror = (event) => {
        reject(event.target.error);
      };
    });
  }

  /**
   * Clear all posts
   * @returns {Promise<void>}
   */
  async clearAllPosts() {
    await this.init();

    return new Promise((resolve, reject) => {
      const transaction = this.db.transaction([STORE_NAME], 'readwrite');
      const store = transaction.objectStore(STORE_NAME);
      const request = store.clear();

      request.onsuccess = () => {
        console.log('All posts cleared from database');
        resolve();
      };

      request.onerror = (event) => {
        reject(event.target.error);
      };
    });
  }

  /**
   * Export all data for backup
   * @returns {Promise<Object>}
   */
  async exportAll() {
    const posts = await this.getAllPosts();
    const metadata = {};

    // Get all metadata
    const metaKeys = ['lastExtraction', 'currentSessionId'];
    for (const key of metaKeys) {
      metadata[key] = await this.getMetadata(key);
    }

    return {
      version: DB_VERSION,
      exportedAt: new Date().toISOString(),
      posts,
      metadata
    };
  }

  /**
   * Import data from backup
   * @param {Object} data
   * @param {boolean} clearExisting
   */
  async importData(data, clearExisting = false) {
    if (clearExisting) {
      await this.clearAllPosts();
    }

    if (data.posts && data.posts.length > 0) {
      await this.addPostsChunked(data.posts);
    }

    if (data.metadata) {
      for (const [key, value] of Object.entries(data.metadata)) {
        if (value) {
          await this.setMetadata(key, value);
        }
      }
    }
  }

  // =====================================================
  // LOGGING METHODS
  // =====================================================

  /**
   * Add a log entry
   */
  async addLog(type, message, data = {}) {
    await this.init();

    const logEntry = {
      type: type,
      message: message,
      timestamp: new Date().toISOString(),
      sessionId: await this._getSessionId(),
      data: data,
      userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : 'unknown',
      url: typeof window !== 'undefined' ? window.location?.href : 'background'
    };

    return new Promise((resolve, reject) => {
      const transaction = this.db.transaction([LOGS_STORE], 'readwrite');
      const store = transaction.objectStore(LOGS_STORE);
      const request = store.add(logEntry);

      request.onsuccess = () => {
        console.log('[LOG ' + type.toUpperCase() + '] ' + message, data);
        resolve(request.result);
      };

      request.onerror = (event) => {
        console.error('Failed to add log:', event.target.error);
        reject(event.target.error);
      };
    });
  }

  async logError(message, error = null, extraData = {}) {
    return this.addLog(LOG_TYPES.ERROR, message, {
      ...extraData,
      errorMessage: error?.message || null,
      errorStack: error?.stack || null,
      errorName: error?.name || null
    });
  }

  async logCrash(message, extraData = {}) {
    return this.addLog(LOG_TYPES.CRASH, message, {
      ...extraData,
      postsAtCrash: extraData.postCount || 0,
      scrollsAtCrash: extraData.scrollCount || 0
    });
  }

  async logReload(reason, extraData = {}) {
    return this.addLog(LOG_TYPES.RELOAD, reason, extraData);
  }

  async logExtraction(action, extraData = {}) {
    return this.addLog(LOG_TYPES.EXTRACTION, action, extraData);
  }

  async logPerformance(metric, value, extraData = {}) {
    return this.addLog(LOG_TYPES.PERFORMANCE, metric, {
      ...extraData,
      value: value
    });
  }

  async logWarning(message, extraData = {}) {
    return this.addLog(LOG_TYPES.WARNING, message, extraData);
  }

  async logInfo(message, extraData = {}) {
    return this.addLog(LOG_TYPES.INFO, message, extraData);
  }

  /**
   * Get all logs with optional filtering
   */
  async getLogs(options = {}) {
    await this.init();

    return new Promise((resolve, reject) => {
      const transaction = this.db.transaction([LOGS_STORE], 'readonly');
      const store = transaction.objectStore(LOGS_STORE);
      const request = store.getAll();

      request.onsuccess = (event) => {
        let logs = event.target.result;

        // Apply filters
        if (options.type) {
          logs = logs.filter(log => log.type === options.type);
        }

        if (options.startDate) {
          logs = logs.filter(log => new Date(log.timestamp) >= new Date(options.startDate));
        }

        if (options.endDate) {
          logs = logs.filter(log => new Date(log.timestamp) <= new Date(options.endDate));
        }

        // Sort by timestamp (newest first)
        logs.sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));

        // Apply limit
        if (options.limit) {
          logs = logs.slice(0, options.limit);
        }

        resolve(logs);
      };

      request.onerror = (event) => {
        reject(event.target.error);
      };
    });
  }

  /**
   * Get log statistics
   */
  async getLogStats(hoursBack = 24) {
    const cutoff = new Date(Date.now() - (hoursBack * 60 * 60 * 1000));
    const logs = await this.getLogs({ startDate: cutoff });

    const stats = {
      total: logs.length,
      errors: logs.filter(l => l.type === LOG_TYPES.ERROR).length,
      crashes: logs.filter(l => l.type === LOG_TYPES.CRASH).length,
      reloads: logs.filter(l => l.type === LOG_TYPES.RELOAD).length,
      warnings: logs.filter(l => l.type === LOG_TYPES.WARNING).length
    };

    return stats;
  }

  /**
   * Clear old logs
   */
  async clearOldLogs(daysOld = 7) {
    await this.init();

    const cutoff = new Date(Date.now() - (daysOld * 24 * 60 * 60 * 1000));
    const logs = await this.getLogs();
    const toDelete = logs.filter(log => new Date(log.timestamp) < cutoff);

    return new Promise((resolve, reject) => {
      const transaction = this.db.transaction([LOGS_STORE], 'readwrite');
      const store = transaction.objectStore(LOGS_STORE);

      let deleted = 0;

      transaction.oncomplete = () => {
        console.log('Cleared ' + deleted + ' old logs (older than ' + daysOld + ' days)');
        resolve(deleted);
      };

      transaction.onerror = (event) => {
        reject(event.target.error);
      };

      toDelete.forEach(log => {
        const request = store.delete(log.id);
        request.onsuccess = () => deleted++;
      });
    });
  }

  /**
   * Clear all logs
   */
  async clearAllLogs() {
    await this.init();

    return new Promise((resolve, reject) => {
      const transaction = this.db.transaction([LOGS_STORE], 'readwrite');
      const store = transaction.objectStore(LOGS_STORE);
      const request = store.clear();

      request.onsuccess = () => {
        console.log('All logs cleared');
        resolve();
      };

      request.onerror = (event) => {
        reject(event.target.error);
      };
    });
  }
}

// Create global instance
const postsDB = new PostsDatabase();

// Make available globally
if (typeof window !== 'undefined') {
  window.postsDB = postsDB;
} else if (typeof self !== 'undefined') {
  self.postsDB = postsDB;
}
