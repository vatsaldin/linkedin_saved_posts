/**
 * IndexedDB Database Manager for LinkedIn Saved Posts Exporter
 * Version: 2.3.0
 * Provides persistent caching of extracted posts with full CRUD operations
 */

const DB_NAME = 'LinkedInPostsDB';
const DB_VERSION = 1;
const STORE_NAME = 'posts';
const META_STORE = 'metadata';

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
      };
    });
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
