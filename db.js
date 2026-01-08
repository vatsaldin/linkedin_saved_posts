/**
 * IndexedDB Database Manager for LinkedIn Saved Posts Exporter
 * Version: 2.5.0
 * Provides persistent caching of extracted posts with full CRUD operations
 * Now includes error/event logging for performance monitoring
 */

const DB_NAME = 'LinkedInPostsDB';
const DB_VERSION = 2; // Bumped for new logs store
const STORE_NAME = 'posts';
const META_STORE = 'metadata';
const LOGS_STORE = 'logs';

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

  // =====================================================
  // LOGGING METHODS
  // =====================================================

  /**
   * Add a log entry
   * @param {string} type - Log type (error, crash, reload, extraction, performance, warning, info)
   * @param {string} message - Log message
   * @param {Object} data - Additional data to log
   * @returns {Promise<number>} - ID of the log entry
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
        console.log(`[LOG ${type.toUpperCase()}] ${message}`, data);
        resolve(request.result);
      };
      
      request.onerror = (event) => {
        console.error('Failed to add log:', event.target.error);
        reject(event.target.error);
      };
    });
  }

  /**
   * Log an error
   */
  async logError(message, error = null, extraData = {}) {
    return this.addLog(LOG_TYPES.ERROR, message, {
      ...extraData,
      errorMessage: error?.message || null,
      errorStack: error?.stack || null,
      errorName: error?.name || null
    });
  }

  /**
   * Log a crash event
   */
  async logCrash(message, extraData = {}) {
    return this.addLog(LOG_TYPES.CRASH, message, {
      ...extraData,
      postsAtCrash: extraData.postCount || 0,
      scrollsAtCrash: extraData.scrollCount || 0
    });
  }

  /**
   * Log a page reload event
   */
  async logReload(reason, extraData = {}) {
    return this.addLog(LOG_TYPES.RELOAD, reason, extraData);
  }

  /**
   * Log extraction performance
   */
  async logExtraction(action, extraData = {}) {
    return this.addLog(LOG_TYPES.EXTRACTION, action, extraData);
  }

  /**
   * Log performance metrics
   */
  async logPerformance(metric, value, extraData = {}) {
    return this.addLog(LOG_TYPES.PERFORMANCE, metric, {
      ...extraData,
      value: value
    });
  }

  /**
   * Log a warning
   */
  async logWarning(message, extraData = {}) {
    return this.addLog(LOG_TYPES.WARNING, message, extraData);
  }

  /**
   * Log info
   */
  async logInfo(message, extraData = {}) {
    return this.addLog(LOG_TYPES.INFO, message, extraData);
  }

  /**
   * Get all logs
   * @param {Object} options - Filter options (type, limit, startDate, endDate)
   * @returns {Promise<Array>}
   */
  async getLogs(options = {}) {
    await this.init();
    
    return new Promise((resolve, reject) => {
      const transaction = this.db.transaction([LOGS_STORE], 'readonly');
      const store = transaction.objectStore(LOGS_STORE);
      const request = store.getAll();
      
      request.onsuccess = () => {
        let logs = request.result || [];
        
        // Filter by type
        if (options.type) {
          logs = logs.filter(log => log.type === options.type);
        }
        
        // Filter by date range
        if (options.startDate) {
          logs = logs.filter(log => new Date(log.timestamp) >= new Date(options.startDate));
        }
        if (options.endDate) {
          logs = logs.filter(log => new Date(log.timestamp) <= new Date(options.endDate));
        }
        
        // Filter by session
        if (options.sessionId) {
          logs = logs.filter(log => log.sessionId === options.sessionId);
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
   * @returns {Promise<Object>}
   */
  async getLogStats() {
    const logs = await this.getLogs();
    
    const stats = {
      totalLogs: logs.length,
      byType: {},
      last24Hours: 0,
      lastWeek: 0,
      sessions: new Set(),
      recentErrors: [],
      recentCrashes: []
    };
    
    const now = new Date();
    const oneDayAgo = new Date(now - 24 * 60 * 60 * 1000);
    const oneWeekAgo = new Date(now - 7 * 24 * 60 * 60 * 1000);
    
    logs.forEach(log => {
      // Count by type
      stats.byType[log.type] = (stats.byType[log.type] || 0) + 1;
      
      // Count recent
      const logDate = new Date(log.timestamp);
      if (logDate >= oneDayAgo) stats.last24Hours++;
      if (logDate >= oneWeekAgo) stats.lastWeek++;
      
      // Track sessions
      if (log.sessionId) stats.sessions.add(log.sessionId);
      
      // Collect recent errors and crashes
      if (log.type === LOG_TYPES.ERROR && stats.recentErrors.length < 5) {
        stats.recentErrors.push(log);
      }
      if (log.type === LOG_TYPES.CRASH && stats.recentCrashes.length < 5) {
        stats.recentCrashes.push(log);
      }
    });
    
    stats.uniqueSessions = stats.sessions.size;
    delete stats.sessions;
    
    return stats;
  }

  /**
   * Clear old logs (keep last N days)
   * @param {number} daysToKeep - Number of days of logs to keep
   * @returns {Promise<number>} - Number of logs deleted
   */
  async clearOldLogs(daysToKeep = 30) {
    await this.init();
    
    const cutoffDate = new Date(Date.now() - daysToKeep * 24 * 60 * 60 * 1000);
    const logs = await this.getLogs();
    const logsToDelete = logs.filter(log => new Date(log.timestamp) < cutoffDate);
    
    let deletedCount = 0;
    
    for (const log of logsToDelete) {
      await new Promise((resolve, reject) => {
        const transaction = this.db.transaction([LOGS_STORE], 'readwrite');
        const store = transaction.objectStore(LOGS_STORE);
        const request = store.delete(log.id);
        
        request.onsuccess = () => {
          deletedCount++;
          resolve();
        };
        request.onerror = () => reject();
      });
    }
    
    return deletedCount;
  }

  /**
   * Clear all logs
   * @returns {Promise<boolean>}
   */
  async clearAllLogs() {
    await this.init();
    
    return new Promise((resolve, reject) => {
      const transaction = this.db.transaction([LOGS_STORE], 'readwrite');
      const store = transaction.objectStore(LOGS_STORE);
      const request = store.clear();
      
      request.onsuccess = () => resolve(true);
      request.onerror = (event) => reject(event.target.error);
    });
  }

  /**
   * Export logs for analysis
   * @returns {Promise<Object>}
   */
  async exportLogs() {
    const logs = await this.getLogs();
    const stats = await this.getLogStats();
    
    return {
      exportedAt: new Date().toISOString(),
      stats: stats,
      logs: logs
    };
  }

  /**
   * Get or create session ID for this extraction session
   * @private
   */
  async _getSessionId() {
    let sessionId = await this.getMetadata('currentSessionId');
    if (!sessionId) {
      sessionId = `session_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
      await this.setMetadata('currentSessionId', sessionId);
    }
    return sessionId;
  }

  /**
   * Start a new session (call when starting extraction)
   */
  async startNewSession() {
    await this.init();
    const sessionId = `session_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
    await this.setMetadata('currentSessionId', sessionId);
    // Note: Don't call logInfo here to avoid circular dependency
    console.log(`[SESSION] New extraction session started: ${sessionId}`);
    return sessionId;
  }

  /**
   * Add multiple posts to the database (with deduplication)
   * @param {Array} posts - Array of post objects
   * @returns {Promise<Object>} - Result with added count and duplicates skipped
   */
  async addPosts(posts) {
    await this.init();
    
    const existingPosts = await this.getAllPosts();
    const existingHashes = new Set(existingPosts.map(p => p.hash || this._generateHash(p)));
    const existingUrls = new Set(existingPosts.map(p => p.postUrl).filter(Boolean));
    
    let addedCount = 0;
    let duplicateCount = 0;
    const newPosts = [];

    for (const post of posts) {
      const hash = this._generateHash(post);
      
      // Check for duplicates by hash or URL
      if (existingHashes.has(hash) || (post.postUrl && existingUrls.has(post.postUrl))) {
        duplicateCount++;
        continue;
      }
      
      post.hash = hash;
      newPosts.push(post);
      existingHashes.add(hash);
      if (post.postUrl) existingUrls.add(post.postUrl);
    }

    // Batch insert new posts
    if (newPosts.length > 0) {
      await this._batchAdd(newPosts);
      addedCount = newPosts.length;
    }

    // Update last extraction time
    await this.setMetadata('lastExtraction', new Date().toISOString());
    
    return { addedCount, duplicateCount, total: existingPosts.length + addedCount };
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
        reject(event.target.error);
      };

      posts.forEach(post => {
        const request = store.add(post);
        request.onsuccess = () => completed++;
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
      
      request.onsuccess = () => {
        let posts = request.result || [];
        
        // Sort by extractedAt (newest first) by default
        if (options.orderBy === 'extractedAt' || !options.orderBy) {
          posts.sort((a, b) => new Date(b.extractedAt) - new Date(a.extractedAt));
        }
        
        // Apply pagination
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
   * Get a single post by ID
   * @param {number} id - Post ID
   * @returns {Promise<Object|null>}
   */
  async getPost(id) {
    await this.init();
    
    return new Promise((resolve, reject) => {
      const transaction = this.db.transaction([STORE_NAME], 'readonly');
      const store = transaction.objectStore(STORE_NAME);
      const request = store.get(id);
      
      request.onsuccess = () => {
        resolve(request.result || null);
      };
      
      request.onerror = (event) => {
        reject(event.target.error);
      };
    });
  }

  /**
   * Search posts by author name
   * @param {string} authorName - Author name to search
   * @returns {Promise<Array>}
   */
  async getPostsByAuthor(authorName) {
    await this.init();
    
    return new Promise((resolve, reject) => {
      const transaction = this.db.transaction([STORE_NAME], 'readonly');
      const store = transaction.objectStore(STORE_NAME);
      const index = store.index('author');
      const request = index.getAll(authorName);
      
      request.onsuccess = () => {
        resolve(request.result || []);
      };
      
      request.onerror = (event) => {
        reject(event.target.error);
      };
    });
  }

  /**
   * Search posts containing specific text
   * @param {string} searchText - Text to search for
   * @returns {Promise<Array>}
   */
  async searchPosts(searchText) {
    const allPosts = await this.getAllPosts();
    const searchLower = searchText.toLowerCase();
    
    return allPosts.filter(post => 
      (post.postText && post.postText.toLowerCase().includes(searchLower)) ||
      (post.author && post.author.toLowerCase().includes(searchLower)) ||
      (post.hashtags && post.hashtags.some(tag => tag.toLowerCase().includes(searchLower)))
    );
  }

  /**
   * Delete a post by ID
   * @param {number} id - Post ID
   * @returns {Promise<boolean>}
   */
  async deletePost(id) {
    await this.init();
    
    return new Promise((resolve, reject) => {
      const transaction = this.db.transaction([STORE_NAME], 'readwrite');
      const store = transaction.objectStore(STORE_NAME);
      const request = store.delete(id);
      
      request.onsuccess = () => {
        resolve(true);
      };
      
      request.onerror = (event) => {
        reject(event.target.error);
      };
    });
  }

  /**
   * Clear all posts from the database
   * @returns {Promise<boolean>}
   */
  async clearAllPosts() {
    await this.init();
    
    return new Promise((resolve, reject) => {
      const transaction = this.db.transaction([STORE_NAME], 'readwrite');
      const store = transaction.objectStore(STORE_NAME);
      const request = store.clear();
      
      request.onsuccess = () => {
        resolve(true);
      };
      
      request.onerror = (event) => {
        reject(event.target.error);
      };
    });
  }

  /**
   * Get total count of posts
   * @returns {Promise<number>}
   */
  async getPostCount() {
    await this.init();
    
    return new Promise((resolve, reject) => {
      const transaction = this.db.transaction([STORE_NAME], 'readonly');
      const store = transaction.objectStore(STORE_NAME);
      const request = store.count();
      
      request.onsuccess = () => {
        resolve(request.result);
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
    const posts = await this.getAllPosts();
    const lastExtraction = await this.getMetadata('lastExtraction');
    
    // Calculate unique authors
    const authors = new Set(posts.map(p => p.author).filter(Boolean));
    
    return {
      totalPosts: posts.length,
      uniqueAuthors: authors.size,
      lastExtraction: lastExtraction,
      oldestPost: posts.length > 0 ? posts[posts.length - 1].extractedAt : null,
      newestPost: posts.length > 0 ? posts[0].extractedAt : null
    };
  }

  /**
   * Set metadata value
   * @param {string} key - Metadata key
   * @param {any} value - Metadata value
   */
  async setMetadata(key, value) {
    await this.init();
    
    return new Promise((resolve, reject) => {
      const transaction = this.db.transaction([META_STORE], 'readwrite');
      const store = transaction.objectStore(META_STORE);
      const request = store.put({ key, value, updatedAt: new Date().toISOString() });
      
      request.onsuccess = () => resolve(true);
      request.onerror = (event) => reject(event.target.error);
    });
  }

  /**
   * Get metadata value
   * @param {string} key - Metadata key
   * @returns {Promise<any>}
   */
  async getMetadata(key) {
    await this.init();
    
    return new Promise((resolve, reject) => {
      const transaction = this.db.transaction([META_STORE], 'readonly');
      const store = transaction.objectStore(META_STORE);
      const request = store.get(key);
      
      request.onsuccess = () => {
        resolve(request.result ? request.result.value : null);
      };
      request.onerror = (event) => reject(event.target.error);
    });
  }

  /**
   * Export all data (for backup)
   * @returns {Promise<Object>}
   */
  async exportAll() {
    const posts = await this.getAllPosts();
    const stats = await this.getStats();
    
    return {
      exportedAt: new Date().toISOString(),
      version: DB_VERSION,
      stats: stats,
      posts: posts
    };
  }

  /**
   * Import data (restore from backup)
   * @param {Object} data - Exported data object
   * @param {boolean} clearExisting - Whether to clear existing data first
   * @returns {Promise<Object>}
   */
  async importData(data, clearExisting = false) {
    if (clearExisting) {
      await this.clearAllPosts();
    }
    
    if (data.posts && Array.isArray(data.posts)) {
      // Remove IDs to allow auto-generation
      const postsWithoutIds = data.posts.map(({ id, ...rest }) => rest);
      return await this.addPosts(postsWithoutIds);
    }
    
    return { addedCount: 0, duplicateCount: 0, total: await this.getPostCount() };
  }

  /**
   * Generate a hash for deduplication
   * @private
   */
  _generateHash(post) {
    const str = `${post.author || ''}|${post.postText || ''}|${post.postUrl || ''}`;
    let hash = 0;
    for (let i = 0; i < str.length; i++) {
      const char = str.charCodeAt(i);
      hash = ((hash << 5) - hash) + char;
      hash = hash & hash; // Convert to 32bit integer
    }
    return hash.toString(16);
  }

  /**
   * Close the database connection
   */
  close() {
    if (this.db) {
      this.db.close();
      this.db = null;
      this.isReady = false;
    }
  }
}

// Create singleton instance
const postsDB = new PostsDatabase();
