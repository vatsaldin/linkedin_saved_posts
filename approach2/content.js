// content.js - Auto-injected on LinkedIn Saved Posts page
(function () {
  'use strict';

  // Prevent double injection
  if (window.__liSavedPostsExporterLoaded) return;
  window.__liSavedPostsExporterLoaded = true;

  // ========== IndexedDB ==========
  const DB_NAME = 'LinkedInSavedPostsDB';
  const DB_VERSION = 1;
  const STORE_POSTS = 'posts';
  const STORE_META = 'meta';

  class PostsDB {
    constructor() { this.db = null; }

    async open() {
      if (this.db) return this.db;
      return new Promise((resolve, reject) => {
        const request = indexedDB.open(DB_NAME, DB_VERSION);
        request.onupgradeneeded = (event) => {
          const db = event.target.result;
          if (!db.objectStoreNames.contains(STORE_POSTS)) {
            const store = db.createObjectStore(STORE_POSTS, { keyPath: 'urn' });
            store.createIndex('capturedAt', 'capturedAt', { unique: false });
            store.createIndex('authorName', 'authorName', { unique: false });
          }
          if (!db.objectStoreNames.contains(STORE_META)) {
            db.createObjectStore(STORE_META, { keyPath: 'key' });
          }
        };
        request.onsuccess = (e) => { this.db = e.target.result; resolve(this.db); };
        request.onerror = (e) => reject(e.target.error);
      });
    }

    async addPost(post) {
      await this.open();
      return new Promise((resolve, reject) => {
        const tx = this.db.transaction(STORE_POSTS, 'readwrite');
        const store = tx.objectStore(STORE_POSTS);
        const getReq = store.get(post.urn);
        getReq.onsuccess = () => {
          if (getReq.result) {
            resolve({ status: 'duplicate', urn: post.urn });
          } else {
            const putReq = store.put(post);
            putReq.onsuccess = () => resolve({ status: 'added', urn: post.urn });
            putReq.onerror = () => reject(putReq.error);
          }
        };
        getReq.onerror = () => reject(getReq.error);
      });
    }

    async getAllPosts() {
      await this.open();
      return new Promise((resolve, reject) => {
        const tx = this.db.transaction(STORE_POSTS, 'readonly');
        const store = tx.objectStore(STORE_POSTS);
        const req = store.getAll();
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
    }

    async getPostCount() {
      await this.open();
      return new Promise((resolve, reject) => {
        const tx = this.db.transaction(STORE_POSTS, 'readonly');
        const store = tx.objectStore(STORE_POSTS);
        const req = store.count();
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
    }

    async clearPosts() {
      await this.open();
      return new Promise((resolve, reject) => {
        const tx = this.db.transaction(STORE_POSTS, 'readwrite');
        const store = tx.objectStore(STORE_POSTS);
        const req = store.clear();
        req.onsuccess = () => resolve();
        req.onerror = () => reject(req.error);
      });
    }

    async setMeta(key, value) {
      await this.open();
      return new Promise((resolve, reject) => {
        const tx = this.db.transaction(STORE_META, 'readwrite');
        const store = tx.objectStore(STORE_META);
        const req = store.put({ key, value, updatedAt: Date.now() });
        req.onsuccess = () => resolve();
        req.onerror = () => reject(req.error);
      });
    }

    async getMeta(key) {
      await this.open();
      return new Promise((resolve, reject) => {
        const tx = this.db.transaction(STORE_META, 'readonly');
        const store = tx.objectStore(STORE_META);
        const req = store.get(key);
        req.onsuccess = () => resolve(req.result ? req.result.value : null);
        req.onerror = () => reject(req.error);
      });
    }
  }

  // ========== Post Extraction ==========
  function extractPostData(li) {
    const urnEl = li.querySelector('[data-chameleon-result-urn]');
    const urn = urnEl ? urnEl.getAttribute('data-chameleon-result-urn') : null;
    if (!urn) return null;

    // Author info
    const authorLink = li.querySelector('a[href*="/in/"], a[href*="/company/"]');
    const authorImg = li.querySelector('img');
    const authorImgSrc = authorImg ? authorImg.getAttribute('src') : '';

    // Author name
    const allSpans = li.querySelectorAll('span[aria-hidden="true"]');
    let authorName = 'Unknown';
    if (allSpans.length > 0) {
      authorName = allSpans[0].textContent.trim();
    }

    // Subtitle
    const subtitleEl = li.querySelector('[class*="primary-subtitle"]');
    const authorTitle = subtitleEl ? subtitleEl.textContent.trim() : '';

    // Time
    const timeEl = li.querySelector('[class*="caption"]') || li.querySelector('[class*="badge-text"]');
    let timePosted = '';
    if (timeEl) {
      const timeMatch = timeEl.textContent.match(/(\\d+\\w?\\s*(h|m|d|w|mo|yr|hour|min|day|week|month|year)\\w*)/i);
      timePosted = timeMatch ? timeMatch[0] : timeEl.textContent.trim().substring(0, 30);
    }

    // Post text
    const summaryEl = li.querySelector('[class*="summary"]');
    const postText = summaryEl ? summaryEl.textContent.trim() : '';

    // Post URL
    const postLink = li.querySelector('a[href*="feed/update"]');
    const postUrl = postLink ? postLink.href : '';

    // Degree
    const degreeEl = li.querySelector('[class*="badge-text"]');
    let degree = '';
    if (degreeEl) {
      const degMatch = degreeEl.textContent.match(/(1st|2nd|3rd\\+?)/);
      degree = degMatch ? degMatch[0] : '';
    }

    // Full HTML
    const fullHTML = li.outerHTML;

    return {
      urn,
      authorName,
      authorTitle,
      authorImg: authorImgSrc,
      authorLink: authorLink ? authorLink.href : '',
      timePosted,
      postText,
      postUrl,
      fullHTML,
      degree,
      capturedAt: Date.now()
    };
  }

  // ========== Scroll Engine ==========
  class ScrollEngine {
    constructor(options = {}) {
      this.scrollDelay = options.scrollDelay || 1500;
      this.maxScrolls = options.maxScrolls || 500;
      this.isRunning = false;
      this.scrollCount = 0;
      this.postsAdded = 0;
      this.duplicatesSkipped = 0;
      this.db = new PostsDB();
      this.processedUrns = new Set();
    }

    async init() {
      await this.db.open();

      // Load previously captured URNs
      const existingPosts = await this.db.getAllPosts();
      existingPosts.forEach(p => this.processedUrns.add(p.urn));

      // Restore scroll count
      const savedScrollCount = await this.db.getMeta('scrollCount');
      this.scrollCount = savedScrollCount || 0;
      this.postsAdded = 0;
      this.duplicatesSkipped = 0;
    }

    getPostListItems() {
      // Find all li elements that contain a post URN
      return document.querySelectorAll('li [data-chameleon-result-urn]');
    }

    async captureVisiblePosts() {
      const postUrnEls = this.getPostListItems();
      let newCount = 0;

      for (const urnEl of postUrnEls) {
        const urn = urnEl.getAttribute('data-chameleon-result-urn');
        if (this.processedUrns.has(urn)) continue;

        const li = urnEl.closest('li');
        if (!li) continue;

        const postData = extractPostData(li);
        if (postData) {
          const result = await this.db.addPost(postData);
          if (result.status === 'added') {
            this.processedUrns.add(urn);
            this.postsAdded++;
            newCount++;
          } else {
            this.duplicatesSkipped++;
          }
        }
      }
      return newCount;
    }

    async clickShowMore() {
      // Find "Show more results" button
      const buttons = document.querySelectorAll('button');
      let showMoreBtn = null;
      for (const btn of buttons) {
        if (btn.textContent.trim().toLowerCase().includes('show more')) {
          showMoreBtn = btn;
          break;
        }
      }

      if (showMoreBtn && showMoreBtn.offsetParent !== null) {
        showMoreBtn.scrollIntoView({ behavior: 'smooth', block: 'center' });
        await this.sleep(600);
        showMoreBtn.click();
        await this.sleep(2500); // Wait for new posts to load
        return true;
      }
      return false;
    }

    async scrollDown() {
      window.scrollBy({ top: 600, behavior: 'smooth' });
      this.scrollCount++;
      await this.db.setMeta('scrollCount', this.scrollCount);
    }

    sleep(ms) {
      return new Promise(resolve => setTimeout(resolve, ms));
    }

    sendProgress(message) {
      try {
        chrome.runtime.sendMessage({
          type: 'progress',
          scrollCount: this.scrollCount,
          postsAdded: this.postsAdded,
          duplicatesSkipped: this.duplicatesSkipped,
          totalInDB: this.processedUrns.size,
          isRunning: this.isRunning,
          message: message || `Scrolling... ${this.postsAdded} new, ${this.duplicatesSkipped} duplicates skipped`
        });
      } catch (e) { /* popup closed */ }
    }

    async start() {
      if (this.isRunning) return;
      this.isRunning = true;

      try {
        await this.init();
        this.sendProgress('Starting capture...');

        let noNewPostsCount = 0;
        const MAX_NO_NEW = 6;

        while (this.isRunning && this.scrollCount < this.maxScrolls) {
          // Capture visible posts
          const newPosts = await this.captureVisiblePosts();

          if (newPosts === 0) {
            noNewPostsCount++;
          } else {
            noNewPostsCount = 0;
          }

          this.sendProgress();

          // Try "Show more results" button
          const clickedMore = await this.clickShowMore();

          if (clickedMore) {
            await this.sleep(1000);
            await this.captureVisiblePosts();
            this.sendProgress();
            noNewPostsCount = 0; // Reset since new content loaded
          } else {
            // Scroll down
            await this.scrollDown();
            await this.sleep(this.scrollDelay);
          }

          // Check if we've reached the end
          if (noNewPostsCount >= MAX_NO_NEW) {
            // One final attempt at show more
            const finalTry = await this.clickShowMore();
            if (!finalTry) {
              this.sendProgress('Reached end of saved posts.');
              break;
            } else {
              noNewPostsCount = 0;
            }
          }

          // Save meta
          await this.db.setMeta('totalCaptured', this.processedUrns.size);
          await this.db.setMeta('lastCaptureTime', Date.now());
        }

        this.isRunning = false;
        const totalPosts = await this.db.getPostCount();
        try {
          chrome.runtime.sendMessage({
            type: 'complete',
            totalPosts,
            scrollCount: this.scrollCount,
            newPosts: this.postsAdded,
            duplicates: this.duplicatesSkipped
          });
        } catch (e) { /* popup closed */ }

      } catch (err) {
        this.isRunning = false;
        try {
          chrome.runtime.sendMessage({ type: 'error', error: err.message });
        } catch (e) { /* popup closed */ }
      }
    }

    stop() {
      this.isRunning = false;
      this.sendProgress('Stopped by user.');
    }
  }

  // ========== HTML Generator ==========
  function generatePaginatedHTML(posts, postsPerPage) {
    const postsJSON = JSON.stringify(posts.map(p => ({
      urn: p.urn,
      authorName: p.authorName,
      authorTitle: p.authorTitle,
      authorImg: p.authorImg,
      authorLink: p.authorLink,
      timePosted: p.timePosted,
      postText: p.postText,
      postUrl: p.postUrl,
      degree: p.degree,
      capturedAt: p.capturedAt
    })));

    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>LinkedIn Saved Posts (${posts.length} posts)</title>
  <style>
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background: #f3f2ef; color: #000000e6; line-height: 1.5; }
    .header { background: white; border-bottom: 1px solid #e0e0e0; padding: 16px 24px; position: sticky; top: 0; z-index: 100; display: flex; align-items: center; justify-content: space-between; }
    .header h1 { font-size: 20px; color: #0a66c2; }
    .header .stats { font-size: 13px; color: #666; }
    .container { max-width: 740px; margin: 20px auto; padding: 0 16px; }
    .post-card { background: white; border-radius: 8px; border: 1px solid #e0e0e0; margin-bottom: 12px; padding: 16px 20px; transition: box-shadow 0.2s; }
    .post-card:hover { box-shadow: 0 2px 8px rgba(0,0,0,0.1); }
    .post-author { display: flex; align-items: flex-start; margin-bottom: 12px; }
    .post-author img { width: 48px; height: 48px; border-radius: 50%; margin-right: 12px; object-fit: cover; background: #e0e0e0; }
    .post-author-info { flex: 1; }
    .post-author-name { font-weight: 600; font-size: 14px; color: #000000e6; text-decoration: none; }
    .post-author-name:hover { color: #0a66c2; text-decoration: underline; }
    .post-author-title { font-size: 12px; color: #666; margin-top: 2px; }
    .post-time { font-size: 12px; color: #999; margin-top: 2px; }
    .post-degree { font-size: 11px; color: #0a66c2; background: #e8f0fe; padding: 1px 6px; border-radius: 10px; margin-left: 6px; }
    .post-content { font-size: 14px; line-height: 1.6; color: #333; white-space: pre-wrap; word-wrap: break-word; }
    .post-link { display: inline-block; margin-top: 10px; color: #0a66c2; font-size: 13px; text-decoration: none; }
    .post-link:hover { text-decoration: underline; }
    .pagination { display: flex; justify-content: center; align-items: center; gap: 6px; margin: 24px 0 40px; flex-wrap: wrap; }
    .pagination button, .pagination .page-num { padding: 8px 14px; border: 1px solid #e0e0e0; background: white; border-radius: 20px; font-size: 13px; cursor: pointer; transition: all 0.2s; color: #333; }
    .pagination button:hover, .pagination .page-num:hover { background: #0a66c2; color: white; border-color: #0a66c2; }
    .pagination .active { background: #0a66c2; color: white; border-color: #0a66c2; font-weight: 600; }
    .pagination .disabled { opacity: 0.4; cursor: not-allowed; pointer-events: none; }
    .search-bar { margin-bottom: 16px; display: flex; gap: 8px; }
    .search-bar input { flex: 1; padding: 10px 16px; border: 1px solid #e0e0e0; border-radius: 20px; font-size: 14px; outline: none; }
    .search-bar input:focus { border-color: #0a66c2; box-shadow: 0 0 0 2px rgba(10,102,194,0.1); }
    .search-bar button { padding: 8px 16px; background: #0a66c2; color: white; border: none; border-radius: 20px; cursor: pointer; font-size: 13px; }
    .search-bar .btn-clear { background: #666; }
    .post-number { font-size: 11px; color: #999; float: right; }
    .footer { text-align: center; font-size: 11px; color: #999; padding: 20px; }
  </style>
</head>
<body>
  <div class="header">
    <h1>LinkedIn Saved Posts</h1>
    <div class="stats">${posts.length} posts | Exported ${new Date().toLocaleDateString()}</div>
  </div>
  <div class="container">
    <div class="search-bar">
      <input type="text" id="searchInput" placeholder="Search by author or content..." onkeyup="if(event.key==='Enter')searchPosts()">
      <button onclick="searchPosts()">Search</button>
      <button class="btn-clear" onclick="clearSearch()">Clear</button>
    </div>
    <div id="postsContainer"></div>
    <div class="pagination" id="pagination"></div>
  </div>
  <div class="footer">Exported from LinkedIn Saved Posts | ${new Date().toISOString()}</div>
  <script>
    const POSTS_PER_PAGE = ${postsPerPage};
    const allPosts = ${postsJSON};
    let filteredPosts = [...allPosts];
    let currentPage = 1;

    function escapeHtml(t) { const d = document.createElement('div'); d.textContent = t; return d.innerHTML; }

    function renderPosts() {
      const start = (currentPage - 1) * POSTS_PER_PAGE;
      const pagePosts = filteredPosts.slice(start, start + POSTS_PER_PAGE);
      document.getElementById('postsContainer').innerHTML = pagePosts.map((p, i) =>
        '<div class="post-card">' +
          '<span class="post-number">#' + (start + i + 1) + '</span>' +
          '<div class="post-author">' +
            '<img src="' + (p.authorImg || '') + '" onerror="this.style.display=\\\\'none\\\\'">' +
            '<div class="post-author-info">' +
              '<a class="post-author-name" href="' + p.authorLink + '" target="_blank">' + escapeHtml(p.authorName) + '</a>' +
              (p.degree ? '<span class="post-degree">' + p.degree + '</span>' : '') +
              '<div class="post-author-title">' + escapeHtml(p.authorTitle) + '</div>' +
              '<div class="post-time">' + escapeHtml(p.timePosted) + ' | Captured: ' + new Date(p.capturedAt).toLocaleString() + '</div>' +
            '</div>' +
          '</div>' +
          '<div class="post-content">' + escapeHtml(p.postText) + '</div>' +
          (p.postUrl ? '<a class="post-link" href="' + p.postUrl + '" target="_blank">View on LinkedIn \\\\u2192</a>' : '') +
        '</div>'
      ).join('');
      renderPagination();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }

    function renderPagination() {
      const totalPages = Math.ceil(filteredPosts.length / POSTS_PER_PAGE);
      if (totalPages <= 1) { document.getElementById('pagination').innerHTML = ''; return; }
      let html = '<button class="' + (currentPage === 1 ? 'disabled' : '') + '" onclick="goToPage(' + (currentPage - 1) + ')">\\\\u2190 Prev</button>';
      const pages = new Set([1, totalPages]);
      for (let i = Math.max(1, currentPage - 2); i <= Math.min(totalPages, currentPage + 2); i++) pages.add(i);
      let last = 0;
      [...pages].sort((a, b) => a - b).forEach(pg => {
        if (pg - last > 1) html += '<span style="color:#999">...</span>';
        html += '<span class="page-num ' + (pg === currentPage ? 'active' : '') + '" onclick="goToPage(' + pg + ')">' + pg + '</span>';
        last = pg;
      });
      html += '<button class="' + (currentPage === totalPages ? 'disabled' : '') + '" onclick="goToPage(' + (currentPage + 1) + ')">Next \\\\u2192</button>';
      document.getElementById('pagination').innerHTML = html;
    }

    function goToPage(p) { const tp = Math.ceil(filteredPosts.length / POSTS_PER_PAGE); if (p < 1 || p > tp) return; currentPage = p; renderPosts(); }
    function searchPosts() { const q = document.getElementById('searchInput').value.toLowerCase(); filteredPosts = q ? allPosts.filter(p => p.authorName.toLowerCase().includes(q) || p.postText.toLowerCase().includes(q) || p.authorTitle.toLowerCase().includes(q)) : [...allPosts]; currentPage = 1; renderPosts(); }
    function clearSearch() { document.getElementById('searchInput').value = ''; filteredPosts = [...allPosts]; currentPage = 1; renderPosts(); }
    renderPosts();
  </script>
</body>
</html>`;
  }

  // ========== Message Listener ==========
  let engine = null;

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message.action === 'ping') {
      sendResponse({ status: 'alive' });
      return true;
    }

    // Handle async responses
    (async () => {
      try {
        switch (message.action) {
          case 'start': {
            if (engine && engine.isRunning) {
              sendResponse({ error: 'Already running' });
              return;
            }
            engine = new ScrollEngine({
              scrollDelay: message.scrollDelay || 1500,
              maxScrolls: message.maxScrolls || 500
            });
            sendResponse({ status: 'started' });
            // Start after responding (don't block)
            engine.start();
            break;
          }
          case 'stop': {
            if (engine) engine.stop();
            sendResponse({ status: 'stopped' });
            break;
          }
          case 'getStats': {
            const db = new PostsDB();
            await db.open();
            const count = await db.getPostCount();
            const scrollCount = await db.getMeta('scrollCount') || 0;
            const lastCapture = await db.getMeta('lastCaptureTime');
            sendResponse({
              totalPosts: count,
              scrollCount,
              lastCapture,
              isRunning: engine ? engine.isRunning : false
            });
            break;
          }
          case 'export': {
            const db = new PostsDB();
            await db.open();
            const posts = await db.getAllPosts();
            const html = generatePaginatedHTML(posts, message.postsPerPage || 10);
            sendResponse({ html, postCount: posts.length });
            break;
          }
          case 'clearDB': {
            const db = new PostsDB();
            await db.open();
            await db.clearPosts();
            await db.setMeta('scrollCount', 0);
            await db.setMeta('totalCaptured', 0);
            sendResponse({ status: 'cleared' });
            break;
          }
          default:
            sendResponse({ error: 'Unknown action: ' + message.action });
        }
      } catch (err) {
        sendResponse({ error: err.message });
      }
    })();

    return true; // Keep message channel open for async response
  });

  console.log('[LinkedIn Saved Posts Exporter] Content script ready.');
})();