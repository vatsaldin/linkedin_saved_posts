/**
 * IndexedDB Database Manager for LinkedIn Saved Posts Exporter
 * Version: 2.9.1 - Fixed template literals
 * Provides persistent caching with CHUNKED COMMITS to prevent data loss
 */

const DB_NAME = 'LinkedInPostsDB';
const DB_VERSION = 2;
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

      request.onupgradeneeded = (event) => {
        const db = event.target.result;

        // Create posts store with indexes
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          const postsStore = db.createObjectStore(STORE_NAME, { 
            keyPath: 'id', 
            autoIncrement: true 
          });
          
          // Create indexes for efficient querying
          postsStore.createIndex('postUrl', 'postUrl', { unique: false });
          postsStore.createIndex('author', 'author', { unique: false });
          postsStore.createIndex('extractedAt', 'extractedAt', { unique: false });
          postsStore.createIndex('hash', 'hash', { unique: false });
          
          console.log('Posts store created with indexes');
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
          
          // Create indexes for filtering logs
          logsStore.createIndex('type', 'type', { unique: false });
          logsStore.createIndex('timestamp', 'timestamp', { unique: false });
          logsStore.createIndex('sessionId', 'sessionId', { unique: false });
          
          console.log('Logs store created with indexes');
        }
      };
    });
  }

  /**
   * Generate a unique hash for a post
   * @private
   */
  _generateHash(post) {
    const hashString = (post.author || 'unknown') + '_' + (post.text || '') + '_' + (post.postUrl || '');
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
   * CRITICAL: Add posts in CHUNKS with immediate commits
   * This prevents data loss during crashes by committing every CHUNK_SIZE posts
   * @param {Array} posts - Array of post objects
   * @returns {Promise<Object>} - Result with added count and duplicates skipped
   */
  async addPostsChunked(posts, onProgress = null) {
    await this.init();
    
    console.log('Starting chunked save of ' + posts.length + ' posts (chunks of ' + CHUNK_SIZE + ')');
    
    // Get existing posts for deduplication
    const existingPosts = await this.getAllPosts();
    const existingHashes = new Set(existingPosts.map(p => p.hash || this._generateHash(p)));
    const existingUrls = new Set(existingPosts.map(p => p.postUrl).filter(Boolean));
    
    let totalAdded = 0;
    let totalDuplicates = 0;
    const newPosts = [];

    // First pass: identify new posts
    for (const post of posts) {
      const hash = this._generateHash(post);
      
      if (existingHashes.has(hash) || (post.postUrl && existingUrls.has(post.postUrl))) {
        totalDuplicates++;
        continue;
      }
      
      post.hash = hash;
      newPosts.push(post);
      existingHashes.add(hash);
      if (post.postUrl) existingUrls.add(post.postUrl);
    }

    // Second pass: save in chunks
    const chunks = [];
    for (let i = 0; i < newPosts.length; i += CHUNK_SIZE) {
      chunks.push(newPosts.slice(i, i + CHUNK_SIZE));
    }

    console.log('Split into ' + chunks.length + ' chunks');

    for (let i = 0; i < chunks.length; i++) {
      const chunk = chunks[i];
      
      try {
        await this._batchAdd(chunk);
        totalAdded += chunk.length;
        
        console.log('Chunk ' + (i + 1) + '/' + chunks.length + ' saved (' + chunk.length + ' posts) - Total: ' + totalAdded);
        
        if (onProgress) {
          onProgress({
            chunksProcessed: i + 1,
            totalChunks: chunks.length,
            postsAdded: totalAdded,
            duplicatesSkipped: totalDuplicates
          });
        }
        
        // Small delay to allow UI updates
        await new Promise(resolve => setTimeout(resolve, 10));
        
      } catch (error) {
        console.error('Error saving chunk ' + (i + 1) + ':', error);
        await this.logError('Chunk save failed at ' + (i + 1) + '/' + chunks.length, error, {
          chunkSize: chunk.length,
          totalProcessed: totalAdded
        });
        
        // Continue with next chunk even if this one fails
        continue;
      }
    }

    // Update last extraction time
    await this.setMetadata('lastExtraction', new Date().toISOString());
    
    const finalTotal = existingPosts.length + totalAdded;
    console.log('Chunked save complete: ' + totalAdded + ' added, ' + totalDuplicates + ' duplicates, ' + finalTotal + ' total');
    
    return { 
      addedCount: totalAdded, 
      duplicateCount: totalDuplicates, 
      total: finalTotal 
    };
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
   * Get all posts from the database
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
    
    const posts = await this.getAllPosts();
    const authors = new Set(posts.map(p => p.author).filter(Boolean));
    const lastExtraction = await this.getMetadata('lastExtraction');
    
    return {
      totalPosts: posts.length,
      uniqueAuthors: authors.size,
      lastExtraction: lastExtraction,
      databaseSize: posts.reduce((acc, post) => 
        acc + JSON.stringify(post).length, 0
      )
    };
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
}
