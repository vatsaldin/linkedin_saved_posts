// db.js - IndexedDB wrapper for LinkedIn Saved Posts
const DB_NAME = 'LinkedInSavedPostsDB';
const DB_VERSION = 1;
const STORE_POSTS = 'posts';
const STORE_META = 'meta';

class PostsDB {
  constructor() {
    this.db = null;
  }

  async open() {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);

      request.onupgradeneeded = (event) => {
        const db = event.target.result;

        if (!db.objectStoreNames.contains(STORE_POSTS)) {
          const postsStore = db.createObjectStore(STORE_POSTS, { keyPath: 'urn' });
          postsStore.createIndex('capturedAt', 'capturedAt', { unique: false });
          postsStore.createIndex('authorName', 'authorName', { unique: false });
        }

        if (!db.objectStoreNames.contains(STORE_META)) {
          db.createObjectStore(STORE_META, { keyPath: 'key' });
        }
      };

      request.onsuccess = (event) => {
        this.db = event.target.result;
        resolve(this.db);
      };

      request.onerror = (event) => {
        reject(event.target.error);
      };
    });
  }

  async addPost(post) {
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction(STORE_POSTS, 'readwrite');
      const store = tx.objectStore(STORE_POSTS);

      // Check if already exists (duplicate check)
      const getReq = store.get(post.urn);
      getReq.onsuccess = () => {
        if (getReq.result) {
          resolve({ status: 'duplicate', urn: post.urn });
        } else {
          const addReq = store.put(post);
          addReq.onsuccess = () => resolve({ status: 'added', urn: post.urn });
          addReq.onerror = () => reject(addReq.error);
        }
      };
      getReq.onerror = () => reject(getReq.error);
    });
  }

  async getAllPosts() {
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction(STORE_POSTS, 'readonly');
      const store = tx.objectStore(STORE_POSTS);
      const request = store.getAll();
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  async getPostCount() {
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction(STORE_POSTS, 'readonly');
      const store = tx.objectStore(STORE_POSTS);
      const request = store.count();
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  async clearPosts() {
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction(STORE_POSTS, 'readwrite');
      const store = tx.objectStore(STORE_POSTS);
      const request = store.clear();
      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error);
    });
  }

  async setMeta(key, value) {
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction(STORE_META, 'readwrite');
      const store = tx.objectStore(STORE_META);
      const request = store.put({ key, value, updatedAt: Date.now() });
      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error);
    });
  }

  async getMeta(key) {
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction(STORE_META, 'readonly');
      const store = tx.objectStore(STORE_META);
      const request = store.get(key);
      request.onsuccess = () => resolve(request.result ? request.result.value : null);
      request.onerror = () => reject(request.error);
    });
  }
}