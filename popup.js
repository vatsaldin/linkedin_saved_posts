/**
 * LinkedIn Saved Posts Exporter - Popup Script
 * Version: 2.8.0 - SCROLL POSITION RESTORATION UPDATE
 * 
 * NEW: Stores scroll position before soft refresh and scrolls back to it after cleanup
 * This prevents re-scrolling through already-seen posts and significantly improves efficiency
 */

// let extractedPosts = []; // REMOVED for memory efficiency
let isExtracting = false;

// =====================================================
// INITIALIZATION
// =====================================================

async function initializePopup() {
  try {
    // Attempt DB init
    await postsDB.init();

    const stats = await postsDB.getStats();

    // Hide error UI if successful
    const warning = document.getElementById('warning');
    if (warning && !window.location.href.includes('/saved-posts')) {
      // Only show if needed, logic might be handled elsewhere for page check
    }

    if (document.getElementById('postCount')) {
      document.getElementById('postCount').textContent = stats.totalPosts || 0;
    }

    if (stats.lastExtraction) {
      const lastExtractionEl = document.getElementById('lastExtraction');
      if (lastExtractionEl) {
        lastExtractionEl.textContent = new Date(stats.lastExtraction).toLocaleString();
      }
    }

    try {
      await updateLogStats();
    } catch (logError) {
      console.warn('Log stats loading failed (non-critical):', logError);
    }

    console.log(`Loaded stats: ${stats.totalPosts} posts in DB`);

  } catch (error) {
    console.error('Error initializing popup:', error);

    // Check for DOMException (Database corruption)
    if (error.name === 'DOMException' || error.message.includes('DOMException')) {
      const status = document.getElementById('status');
      if (status) {
        status.textContent = 'DATABASE CORRUPTED. Please use Hard Reset below.';
        status.className = 'status error show';
      }
      const resetBtn = document.getElementById('hardResetBtn');
      if (resetBtn) resetBtn.style.display = 'block';
    } else {
      const status = document.getElementById('status');
      if (status) status.textContent = 'Error loading database. Please reload extension.';
    }
  }
}

// =====================================================
// HARD RESET FUNCTION
// =====================================================
async function hardResetDatabase() {
  if (!confirm('💥 ARE YOU SURE? This will delete ALL saved posts and reset the database to fix the corruption error. This cannot be undone.')) {
    return;
  }

  try {
    // Close existing connection if any
    if (postsDB.db) {
      postsDB.db.close();
    }

    await new Promise((resolve, reject) => {
      const req = indexedDB.deleteDatabase('LinkedInPostsDB');
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
      req.onblocked = () => {
        console.warn('Delete blocked - closing other tabs might be needed');
        alert('Database deletion blocked. Please close all LinkedIn tabs and try again.');
        reject(new Error('Blocked'));
      }
    });

    alert('Database reset successfully. Please reload the extension.');
    window.location.reload();
  } catch (e) {
    console.error('Reset failed:', e);
    alert('Reset failed: ' + e.message);
  }
}

// =====================================================
// EVENT LISTENERS
// =====================================================

document.addEventListener('DOMContentLoaded', async () => {
  await initializePopup();

  // Add event listeners with null checks
  const addListener = (id, handler) => {
    const element = document.getElementById(id);
    if (element) {
      element.addEventListener('click', handler);
    } else {
      console.log(`Optional element not found: ${id}`);
    }
  };

  addListener('extractBtn', extractPosts);
  addListener('extractScrollBtn', extractAndScrollLoop);
  addListener('extractScrollBtnSaveRemvHtml', extractAndScrollSaveRemoveLoop);
  addListener('autoScrollBtn', autoScrollAndExtract);
  addListener('exportJsonBtn', exportToJSON);
  addListener('exportCsvBtn', exportToCSV);
  addListener('exportMdBtn', exportToMarkdown);
  addListener('clearBtn', clearAllData);
  addListener('viewLogsBtn', toggleLogsPanel);
  addListener('exportLogsBtn', exportLogs);
  addListener('clearLogsBtn', clearLogs);
  addListener('hardResetBtn', hardResetDatabase);

  document.querySelectorAll('.tab').forEach(tab => {
    tab.addEventListener('click', () => {
      document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
      tab.classList.add('active');
      displayLogs(tab.dataset.filter);
    });
  });
});

// --- UI HELPER FUNCTIONS ---

function showStatus(message, type = 'info') {
  const statusEl = document.getElementById('status');
  if (!statusEl) return;

  statusEl.textContent = message;
  statusEl.className = `status ${type} show`;

  // Auto-hide after 5 seconds if not error
  if (type !== 'error') {
    setTimeout(() => {
      statusEl.className = 'status';
    }, 5000);
  }
}

function showProgress(show) {
  const progressEl = document.getElementById('progressBar');
  if (progressEl) {
    progressEl.style.display = show ? 'block' : 'none';
  }
}

function toggleLogsPanel() {
  const panel = document.getElementById('logsPanel');
  if (panel) {
    panel.classList.toggle('visible');
    if (panel.classList.contains('visible')) {
      displayLogs('all');
    }
  }
}

async function displayLogs(filter = 'all') {
  const container = document.getElementById('logsContainer');
  if (!container) return;

  container.innerHTML = '<div class="log-entry">Loading logs...</div>';

  try {
    // Get logs from DB or memory
    // For now, just show a placeholder or basic stats as we don't have a full log viewer implementation here yet
    // But we need the function to exist to prevent errors
    const logs = await postsDB.getLogs(50); // Assuming getLogs exists in db.js, if not we catch error

    container.innerHTML = '';

    if (!logs || logs.length === 0) {
      container.innerHTML = '<div class="log-entry">No logs found.</div>';
      return;
    }

    logs.forEach(log => {
      if (filter !== 'all' && log.level !== filter) return;

      const div = document.createElement('div');
      div.className = `log-entry ${log.level}`;
      div.textContent = `[${new Date(log.timestamp).toLocaleTimeString()}] ${log.message}`;
      container.appendChild(div);
    });

  } catch (e) {
    container.innerHTML = `<div class="log-entry error">Error loading logs: ${e.message}</div>`;
  }
}

async function exportLogs() {
  try {
    const logs = await postsDB.getLogs(1000);
    const blob = new Blob([JSON.stringify(logs, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `linkedin_exporter_logs_${Date.now()}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  } catch (e) {
    console.error('Export logs failed', e);
    showStatus('Failed to export logs', 'error');
  }
}

async function clearLogs() {
  try {
    await postsDB.clearLogs();
    displayLogs('all');
    showStatus('Logs cleared', 'success');
  } catch (e) {
    console.error('Clear logs failed', e);
    showStatus('Failed to clear logs', 'error');
  }
}

// =====================================================
// REUSABLE EXTRACTION LOGIC (INJECTED INTO PAGE)
// =====================================================

function defineExtractor() {
  // --- RING BUFFER IMPLEMENTATION ---
  class RingBuffer {
    constructor(capacity) {
      this.buffer = new Array(capacity);
      this.capacity = capacity;
      this.count = 0;
      this.writePtr = 0;
    }

    add(item) {
      this.buffer[this.writePtr] = item;
      this.writePtr = (this.writePtr + 1) % this.capacity;
      if (this.count < this.capacity) {
        this.count++;
      }
    }

    isFull() {
      return this.count === this.capacity;
    }

    flush() {
      const items = [];
      for (let i = 0; i < this.capacity; i++) {
        if (this.buffer[i]) items.push(this.buffer[i]);
      }
      this.buffer = new Array(this.capacity);
      this.count = 0;
      this.writePtr = 0;
      return items;
    }
  }

  // Global Ring Buffer Instance
  window.postRingBuffer = new RingBuffer(10);

  // Helper to flush manually
  window.flushRingBuffer = function () {
    const items = window.postRingBuffer.flush();
    if (items.length > 0) {
      chrome.runtime.sendMessage({ action: 'SAVE_BATCH', posts: items }, (response) => {
        console.log('Flushed Ring Buffer:', items.length);
      });
    }
    return items.length;
  };

  // DOM Cleanup
  window.cleanupDOM = function () {
    const MAX_DOM_ELEMENTS = 50;
    // UPDATED SELECTOR STRATEGY
    const fallbackSelectors = [
      'div[data-chameleon-result-urn]',
      'li.reusable-search__result-container',
      '.entity-result',
      'ul[role="list"] > li'
    ];

    let postElements = [];
    for (const selector of fallbackSelectors) {
      const found = document.querySelectorAll(selector);
      if (found.length > 0) {
        postElements = found;
        break;
      }
    }

    if (postElements.length > MAX_DOM_ELEMENTS) {
      const removeCount = postElements.length - MAX_DOM_ELEMENTS;
      for (let i = 0; i < removeCount; i++) {
        postElements[i].remove();
      }
      console.log(`Cleaned up DOM: Removed ${removeCount} old posts.`);
    }
  };

  // ROBUST EXTRACTION FUNCTION
  window.extractAndSavePosts = function () {
    return new Promise((resolve) => {
      // 0. Cleanup DOM first
      if (window.cleanupDOM) window.cleanupDOM();

      // 1. Extract posts
      const posts = [];
      const postSelectors = [
        'li.reusable-search__result-container',
        '.entity-result',
        'ul[role="list"] > li',
        'div[data-chameleon-result-urn]'
      ];

      let postElements = [];
      for (const selector of postSelectors) {
        postElements = document.querySelectorAll(selector);
        if (postElements.length > 0) break;
      }

      postElements.forEach((postElement) => {
        try {
          const data = {
            extractedAt: new Date().toISOString(),
            author: '', authorTitle: '', authorUrl: '', postText: '', postUrl: '',
            timestamp: '', hashtags: []
          };

          // --- ROBUST AUTHOR EXTRACTION ---
          // Strategy 1: Standard actor container
          const contentActorElement = postElement.querySelector('.entity-result__content-actor');
          if (contentActorElement) {
            const actorText = contentActorElement.textContent.trim();
            const parts = actorText.split(/[•·|]/);
            data.author = parts[0]?.trim() || '';
            data.authorTitle = parts.slice(1).join(' ').trim();

            const link = contentActorElement.querySelector('a');
            if (link) data.authorUrl = link.href.split('?')[0];
          }

          // Strategy 2: Title text link
          if (!data.author) {
            const titleLink = postElement.querySelector('.entity-result__title-text a');
            if (titleLink) {
              data.author = titleLink.textContent.trim();
              data.authorUrl = titleLink.href.split('?')[0];
            }
          }

          // Strategy 3: Update components name
          if (!data.author) {
            const updateName = postElement.querySelector('.update-components-actor__name');
            if (updateName) {
              data.author = updateName.textContent.trim();
            }
          }

          // Strategy 4: Profile link pattern
          if (!data.author) {
            const profileLink = postElement.querySelector('a.app-aware-link[href*="/in/"]');
            if (profileLink) {
              data.author = profileLink.textContent.trim();
              data.authorUrl = profileLink.href.split('?')[0];
            }
          }


          // --- ROBUST TEXT EXTRACTION ---
          // Strategy 1: Content summary
          const contentSummary = postElement.querySelector('p.entity-result__content-summary');
          if (contentSummary) {
            const textParagraph = contentSummary.querySelector('span[aria-hidden="true"]');
            data.postText = textParagraph ?
              textParagraph.textContent.trim() : contentSummary.textContent.trim();
          }

          // Strategy 2: Entity result summary (generic)
          if (!data.postText) {
            const summary = postElement.querySelector('.entity-result__summary');
            if (summary) data.postText = summary.textContent.trim();
          }

          // Strategy 3: Update components text
          if (!data.postText) {
            const updateText = postElement.querySelector('.update-components-text');
            if (updateText) data.postText = updateText.textContent.trim();
          }

          // Strategy 4: Break words / Dir LTR
          if (!data.postText) {
            const miscText = postElement.querySelector('.break-words') || postElement.querySelector('[dir="ltr"]');
            if (miscText) data.postText = miscText.textContent.trim();
          }


          // --- POST URL ---
          // Prefer View Name attribute if available
          const viewName = postElement.getAttribute('data-view-name');
          if (viewName && viewName.includes('urn:li:activity')) {
            // data-view-name="search-entity-result-content-a-template" usually
            // The URN is in data-chameleon-result-urn
          }

          const urn = postElement.getAttribute('data-chameleon-result-urn');
          if (urn) {
            // Convert URN to URL: urn:li:activity:74269... -> https://www.linkedin.com/feed/update/urn:li:activity:74269...
            data.postUrl = `https://www.linkedin.com/feed/update/${urn}`;
          }

          if (!data.postUrl) {
            const postLink = postElement.querySelector('a[href*="/feed/update/"]') ||
              postElement.querySelector('a[href*="/posts/"]');
            if (postLink) data.postUrl = postLink.href.split('?')[0];
          }

          // Hashtags
          const hashtagElements = postElement.querySelectorAll('a[href*="/feed/hashtag/"]');
          hashtagElements.forEach(tag => {
            const hashtag = tag.textContent.trim();
            if (hashtag && !data.hashtags.includes(hashtag)) data.hashtags.push(hashtag);
          });

          if (data.author) {
            // Clean using provided function or fallback
            if (window.cleanText) {
              data.author = window.cleanText(data.author);
            } else {
              data.author = data.author.replace(/Status is (offline|online|reachable|busy)/gi, '').trim();
            }
          }

          if (data.author || data.postText) {
            if (window.cleanText) {
              if (data.postText) data.postText = window.cleanText(data.postText);
              const cleaner = window.cleanOneLine || window.cleanText;
              if (data.author) data.author = cleaner(data.author);
              if (data.authorTitle) data.authorTitle = cleaner(data.authorTitle);
            }

            // Buffering
            window.postRingBuffer.add(data);
            posts.push(data);

            if (window.postRingBuffer.isFull()) {
              const batch = window.postRingBuffer.flush();
              chrome.runtime.sendMessage({ action: 'SAVE_BATCH', posts: batch });
            }
          }
        } catch (error) {
          console.error('Error extracting post:', error);
        }
      });

      resolve({ newCount: posts.length });
    });
  };
}

// =====================================================
// SINGLE EXTRACT
// =====================================================

async function extractPosts() {
  showStatus('Extracting posts from page...', 'info');
  showProgress(true);

  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });

    // Inject the definition 
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: defineExtractor
    });

    // Call the injected function
    const results = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => window.extractAndSavePosts()
    });

    showProgress(false);

    if (results && results[0] && results[0].result) {
      const result = results[0].result;
      console.log('Extraction result:', result);

      const stats = await refreshStats();

      showStatus(`✅ Extracted ${result.newCount} new posts! (${result.duplicateCount || 0} duplicates) Total: ${stats.totalPosts}`, 'success');
    } else {
      showStatus('❌ No posts found. Make sure you\'re on the saved posts page.', 'error');
    }
  } catch (error) {
    showProgress(false);
    console.error('Extraction error:', error);
    showStatus('❌ Error: ' + error.message, 'error');
  }
}

// =====================================================
// VISIBLE EXTRACT & SCROLL LOOP (NEW)
// =====================================================

// =====================================================
// SHARED SCROLL LOOP (REUSABLE)
// =====================================================

async function runScrollLoop(btnId, startText, stopText, injectorFn, loopFnName) {
  const btn = document.getElementById(btnId);
  const isLooping = btn.dataset.looping === 'true';
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });

  if (!tab) {
    showStatus('❌ No active tab found', 'error');
    return;
  }

  if (isLooping) {
    // STOPPING
    btn.dataset.looping = 'false';
    btn.innerHTML = startText; // Restore original text (with icon if needed)
    btn.classList.remove('button-danger');
    btn.classList.add('button-primary');
    showStatus('🛑 Stopping loop...', 'warning');

    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => {
        if (window.linkedInScrollState) window.linkedInScrollState.shouldStop = true;
        window.isLoopActive = false;
        if (window.flushRingBuffer) window.flushRingBuffer(); // For standard extractor
      }
    });
    return;
  }

  // STARTING
  btn.dataset.looping = 'true';
  btn.innerHTML = stopText;
  btn.classList.remove('button-primary');
  btn.classList.add('button-danger');
  showStatus('🔄 Starting loop...', 'info');
  showProgress(true);

  // 1. Inject the specific extractor logic
  await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    func: injectorFn
  });

  // 2. Start Loop in page context
  // We pass the function name as a string to call it dynamically
  await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    args: [loopFnName],
    func: async (fnName) => {
      window.isLoopActive = true;
      const processor = window[fnName];

      if (typeof processor !== 'function') {
        console.error(`Processor function ${fnName} not found!`);
        return;
      }

      console.log(`Starting scroll loop with ${fnName}...`);

      while (window.isLoopActive) {
        // FIX: Check external stop flag
        if (window.linkedInScrollState && window.linkedInScrollState.shouldStop) {
          window.isLoopActive = false;
          break;
        }

        try {
          // Call the processing function (extract/save/remove)
          const result = await processor();

          if (result && result.newCount !== undefined) {
            console.log(`Loop: Processed ${result.newCount} items.`);
          }

          // Scroll
          window.scrollBy(0, window.innerHeight);

          // Enhanced Scroll: Check if scroll happened, if not try documentElement
          // This is often needed for single page apps where body or a div scrolls
          let scrollPos = window.scrollY || document.documentElement.scrollTop;
          if (scrollPos === 0 || (window.innerHeight + scrollPos) < document.body.scrollHeight) {
            // Try explicit document scroll if window.scrollBy didn't do it?
            // Actually, usually just calling both is safe.
            document.documentElement.scrollTop += window.innerHeight;
          }

          // Wait
          await new Promise(r => setTimeout(r, 2000));
        } catch (e) {
          console.error('Loop error:', e);
          // Don't break loop on single error, but log it
        }
      }
    }
  });
}

// =====================================================
// STANDARD EXTRACTION (JSON/CSV) LOOP
// =====================================================

async function extractAndScrollLoop() {
  // Inject Floating Controls FIRST
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab) {
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => {
        // Reuse existing injection logic if available
        if (window.LinkedInExtractor && window.LinkedInExtractor.injectUI) {
          window.LinkedInExtractor.injectUI();
        } else {
          // Manual Injection if not available (Standard)
          const existing = document.getElementById('linkedin-scroll-controls');
          if (existing) existing.remove();

          const controls = document.createElement('div');
          controls.id = 'linkedin-scroll-controls';
          controls.innerHTML = `
                <div style="position:fixed;bottom:20px;right:20px;z-index:999999;background:white;padding:15px;border:2px solid #c62828;border-radius:12px;box-shadow:0 4px 20px rgba(0,0,0,0.2);">
                  <div style="color:#c62828;font-weight:bold;margin-bottom:10px;">⚠️ Manual Loop Backup</div>
                  <button id="manualStopBtn" style="background:#c62828;color:white;border:none;padding:10px 20px;border-radius:6px;cursor:pointer;font-weight:bold;width:100%;">
                    ⏹️ FORCE STOP
                  </button>
                </div>
              `;
          document.body.appendChild(controls);

          document.getElementById('manualStopBtn').addEventListener('click', () => {
            window.linkedInScrollState.shouldStop = true;
            window.isLoopActive = false;
            controls.remove();
          });
        }
      }
    });
  }

  await runScrollLoop(
    'extractScrollBtn',
    '🔄 Extract Visible & Scroll',
    '🛑 Stop Extraction Loop',
    defineExtractor,
    'extractAndSavePosts'
  );
}

// =====================================================
// RAW HTML EXTRACTION & REMOVAL LOOP (NEW)
// =====================================================

function defineRawExtractor() {
  // --- USER PROVIDED LOGIC START ---

  // Initialize Global State
  if (!window.rawExtractorState) {
    window.rawExtractorState = {
      processedUrns: new Set(), // All URNs processed to avoid duplicates
      pendingRemovalQueue: [], // Array to maintain strict insertion order for removal
      // pendingRemovalUrns: new Set(), // Deprecated in favor of Queue
      batchSize: 100,
      isRemoving: false
    };
  }

  // Initialize IndexedDB
  window.initRawIndexedDB = async function () {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open('LinkedInSavedPosts', 1);

      request.onerror = () => reject(request.error);
      request.onsuccess = () => resolve(request.result);

      request.onupgradeneeded = (event) => {
        const db = event.target.result;

        if (!db.objectStoreNames.contains('posts')) {
          const objectStore = db.createObjectStore('posts', { keyPath: 'urn' });
          objectStore.createIndex('timestamp', 'timestamp', { unique: false });
        }
      };
    });
  };

  // Save <li> element content to IndexedDB
  window.saveToRawIndexedDB = async function (liElement, urn) {
    try {
      const db = await window.initRawIndexedDB();

      const postData = {
        urn: urn,
        htmlContent: liElement.outerHTML,
        innerHTML: liElement.innerHTML,
        textContent: liElement.textContent,
        timestamp: new Date().toISOString(),
        savedAt: Date.now()
      };

      const transaction = db.transaction(['posts'], 'readwrite');
      const objectStore = transaction.objectStore('posts');
      const request = objectStore.put(postData);

      return new Promise((resolve, reject) => {
        request.onsuccess = () => resolve(true);
        request.onerror = () => reject(request.error);
      });
    } catch (error) {
      console.error('IndexedDB operation failed:', error);
      throw error;
    }
  };

  // Batch Removal Function (Async with Scroll Sequence)
  window.performBatchRemoval = async function () {
    const state = window.rawExtractorState;
    if (state.isRemoving) return;

    state.isRemoving = true;

    // Copy the current batch
    const batch = [...state.pendingRemovalQueue];

    if (batch.length === 0) {
      state.isRemoving = false;
      return;
    }

    console.log(`🔄 Batch Limit Reached (${batch.length}). Scrolling UP 3 screens to trigger loader...`);

    // 1. Scroll Up 3 screens
    window.scrollBy(0, -window.innerHeight * 3);
    await new Promise(r => setTimeout(r, 2000));

    // 2. Remove elements (FIFO order maintained by array)
    console.log(`🗑️ Removing ${batch.length} posts...`);
    let removedCount = 0;
    batch.forEach(urn => {
      const targetDiv = document.querySelector(`[data-chameleon-result-urn="${urn}"]`);
      if (targetDiv) {
        const parentLi = targetDiv.closest('li');
        if (parentLi) {
          parentLi.remove();
          removedCount++;
        }
      }
    });
    console.log(`✅ Removed ${removedCount} elements.`);

    // Clear the processed queue items
    // We only clear the ones we processed to be safe, though likely empty.
    state.pendingRemovalQueue = [];

    // 3. Scroll DOWN 4 screens (as requested)
    console.log('⬇️ Scrolling DOWN 4 screens to continue...');
    window.scrollBy(0, window.innerHeight * 4);
    await new Promise(r => setTimeout(r, 2000));

    state.isRemoving = false;
  };

  // Main function to observe and handle element when it leaves viewport
  window.observeAndRemoveElement = function (urn) {
    if (window.rawExtractorState.processedUrns.has(urn)) return;

    const targetDiv = document.querySelector(`[data-chameleon-result-urn="${urn}"]`);
    if (!targetDiv) return;

    const parentLi = targetDiv.closest('li');
    if (!parentLi) return;

    window.rawExtractorState.processedUrns.add(urn);

    const observer = new IntersectionObserver(async (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) {
          if (entry.boundingClientRect.y < 0) {
            try {
              await window.saveToRawIndexedDB(parentLi, urn);
              // Add to Queue (Array)
              window.rawExtractorState.pendingRemovalQueue.push(urn);
            } catch (error) {
              console.error('Failed to save:', error);
            }
            observer.disconnect();
          }
        }
      }
    }, { threshold: 0, rootMargin: '0px' });

    observer.observe(targetDiv);
  };

  // --- LOOP PROCESSOR ---

  window.processVisiblePostsForRemoval = async function () {
    // If currently performing batch removal, skip processing
    if (window.rawExtractorState && window.rawExtractorState.isRemoving) {
      return { status: 'removing' };
    }

    // Check if we need to trigger batch removal
    if (window.rawExtractorState.pendingRemovalQueue.length >= window.rawExtractorState.batchSize) {
      await window.performBatchRemoval();
      return { status: 'batch_removed' };
    }

    // Normal processing
    const urnDivs = document.querySelectorAll('div[data-chameleon-result-urn]');
    let count = 0;
    urnDivs.forEach(div => {
      const urn = div.getAttribute('data-chameleon-result-urn');
      if (urn) {
        if (!window.rawExtractorState.processedUrns.has(urn)) {
          window.observeAndRemoveElement(urn);
          count++;
        }
      }
    });

    return { newCount: count, pending: window.rawExtractorState.pendingRemovalQueue.length };
  };
}

async function extractAndScrollSaveRemoveLoop() {
  await runScrollLoop(
    'extractScrollBtnSaveRemvHtml',
    '🔄 Extract Visible & Scroll & Remove HTML',
    '🛑 Stop Extraction Loop',
    defineRawExtractor,
    'processVisiblePostsForRemoval'
  );
}



// =====================================================
// SINGLE EXTRACT (INJECTED INTO PAGE) -> MOVED TO defineExtractor
// =====================================================

// =====================================================
// AUTO-SCROLL EXTRACTION WITH SOFT REFRESH
// =====================================================

async function autoScrollAndExtract() {
  if (isExtracting) {
    showStatus('Already extracting...', 'info');
    return;
  }

  isExtracting = true;
  showStatus('Auto-scrolling and extracting...', 'info');
  showProgress(true);

  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });

    // Set flag for auto-resume
    await postsDB.setMetadata('autoExtractActive', true);
    await postsDB.setMetadata('autoExtractTabId', tab.id);

    try {
      await postsDB.startNewSession();
      await postsDB.logInfo('Auto-scroll extraction started (Scroll Restoration Mode)', { tabId: tab.id, url: tab.url });
    } catch (logError) {
      console.warn('Logging failed (non-critical):', logError);
    }

    // Inject floating controls
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: injectFloatingControls
    });

    // Run extraction with soft refresh
    const results = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: autoScrollAndExtractWithSoftRefresh
    });

    isExtracting = false;
    showProgress(false);

    await postsDB.setMetadata('autoExtractActive', false);
    const stats = await refreshStats();

    if (results && results[0] && results[0].result) {
      const result = results[0].result;

      try {
        await postsDB.logExtraction('Extraction completed (Scroll Restoration)', {
          newPosts: result.newCount,
          totalPosts: result.total,
          refreshCount: result.refreshCount
        });
      } catch (logError) {
        console.warn('Logging failed (non-critical):', logError);
      }

      showStatus(`✅ Done! ${result.newCount} new posts. Total: ${stats.totalPosts} (${result.refreshCount} refreshes)`, 'success');
    } else {
      showStatus(`✅ Done! Total: ${stats.totalPosts} posts`, 'success');
    }
  } catch (error) {
    isExtracting = false;
    showProgress(false);

    const stats = await refreshStats();

    console.error('Auto-scroll error:', error);

    // Handle page crash
    if (error.message.includes('Frame with ID') ||
      error.message.includes('removed') ||
      error.message.includes('No frame') ||
      error.message.includes('target closed') ||
      error.message.includes('Receiving end does not exist')) {

      try {
        await postsDB.logCrash('Page crashed during extraction', {
          errorMessage: error.message,
          postCount: stats.totalPosts
        });
      } catch (logError) {
        console.warn('Crash logging failed (non-critical):', logError);
      }

      showStatus(`🔄 Page crashed. Reloading to continue... (${stats.totalPosts} saved)`, 'info');

      try {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (tab && tab.url.includes('linkedin.com/my-items/saved-posts')) {
          await postsDB.setMetadata('autoExtractActive', true);

          try {
            await postsDB.logReload('Auto-reload after crash', {
              postsSaved: stats.totalPosts
            });
          } catch (logError) {
            console.warn('Reload logging failed (non-critical):', logError);
          }

          chrome.tabs.reload(tab.id);
        }
      } catch (reloadError) {
        console.error('Could not auto-reload:', reloadError);
        showStatus(`⚠️ ${stats.totalPosts} posts saved. Please reload page manually.`, 'info');
      }
    } else {
      try {
        await postsDB.logError('Extraction error', error);
      } catch (logError) {
        console.warn('Error logging failed (non-critical):', logError);
      }
      showStatus('❌ Error: ' + error.message, 'error');
    }
  }
}

async function checkAutoResume() {
  try {
    const autoExtractActive = await postsDB.getMetadata('autoExtractActive');

    if (autoExtractActive) {
      const stats = await postsDB.getStats();
      console.log(`Auto-resume: Found ${stats.totalPosts} posts, continuing extraction...`);

      showStatus(`🔄 Resuming extraction... (${stats.totalPosts} posts saved)`, 'info');

      setTimeout(() => {
        autoScrollAndExtract();
      }, 2000);
    }
  } catch (error) {
    console.error('Auto-resume check failed:', error);
  }
}

checkAutoResume();

// =====================================================
// MEMORY MONITORING
// =====================================================

function getMemoryUsage() {
  if (performance.memory) {
    return {
      usedJSHeapSize: performance.memory.usedJSHeapSize,
      totalJSHeapSize: performance.memory.totalJSHeapSize,
      jsHeapSizeLimit: performance.memory.jsHeapSizeLimit,
      usedMB: (performance.memory.usedJSHeapSize / 1024 / 1024).toFixed(2),
      totalMB: (performance.memory.totalJSHeapSize / 1024 / 1024).toFixed(2),
      limitMB: (performance.memory.jsHeapSizeLimit / 1024 / 1024).toFixed(2)
    };
  }
  return null;
}

async function logMemoryUsage(context = 'periodic') {
  try {
    const memInfo = getMemoryUsage();
    if (memInfo) {
      await postsDB.logPerformance('Memory usage', memInfo.usedMB, {
        context: context,
        usedMB: memInfo.usedMB,
        totalMB: memInfo.totalMB,
        limitMB: memInfo.limitMB,
        percentUsed: ((memInfo.usedJSHeapSize / memInfo.totalJSHeapSize) * 100).toFixed(1)
      });
      console.log(`💾 Memory: ${memInfo.usedMB}MB used of ${memInfo.totalMB}MB (${context})`);
    }
  } catch (error) {
    console.warn('Could not log memory:', error);
  }
}

// =====================================================
// EXPORT FUNCTIONS
// =====================================================

// =====================================================
// EXPORT FUNCTIONS (CHUNKED FOR MEMORY EFFICIENCY)
// =====================================================

function extractUrlsFromText(text) {
  if (!text || typeof text !== 'string') return [];
  const urlPattern = /(?:https?:\/\/|www\.)[^\s<>"')\]]+/gi;
  const matches = text.match(urlPattern) || [];
  return [...new Set(matches.map(url => url.replace(/[.,;:!?]+$/, '')))];
}

async function exportToJSON() {
  const totalPosts = await postsDB.getPostsCount();

  if (totalPosts === 0) {
    showStatus('No posts to export', 'error');
    return;
  }

  showStatus(`Preparing JSON export for ${totalPosts} posts...`, 'info');
  showProgress(true);

  try {
    const CHUNK_SIZE = 500;
    const chunks = [];

    // Start JSON array
    chunks.push('[');

    let offset = 0;
    let firstBatch = true;

    while (offset < totalPosts) {
      const posts = await postsDB.getPostsPaginated(offset, CHUNK_SIZE);

      if (posts.length === 0) break;

      // Process batch
      const processedBatch = posts.map(post => {
        const cleanedText = cleanText(post.postText || post.text);
        let urls = post.urlsInPost;
        if (!urls || urls.length === 0) {
          urls = extractUrlsFromText(cleanedText);
        }

        // Clean URLs too
        urls = urls.map(u => cleanText(u)).filter(u => u);

        // Use cleanOneLine for single line fields
        const oneLine = window.cleanOneLine || cleanText;

        return {
          ...post,
          author: oneLine(post.author),
          authorTitle: oneLine(post.authorTitle),
          postText: cleanedText,
          urlsInPost: urls,
          timestamp: oneLine(post.timestamp),
          likes: oneLine(post.likes),
          comments: oneLine(post.comments),
          reposts: oneLine(post.reposts),
          hashtags: (post.hashtags || []).map(t => oneLine(t)).filter(t => t)
        };
      });

      let jsonChunk = JSON.stringify(processedBatch, null, 2);

      // Remove outer brackets [ ... ] to merge
      jsonChunk = jsonChunk.substring(1, jsonChunk.length - 1);

      if (!firstBatch && jsonChunk.trim().length > 0) {
        chunks.push(',\n' + jsonChunk);
      } else {
        // Add BOM for the first chunk
        chunks.push('\uFEFF' + jsonChunk);
        firstBatch = false;
      }

      offset += CHUNK_SIZE;
      showStatus(`Exporting... ${Math.min(offset, totalPosts)}/${totalPosts}`, 'info');
    }

    // End JSON array
    chunks.push(']');

    const blob = new Blob(chunks, { type: 'application/json' });
    const url = URL.createObjectURL(blob);

    // chrome.downloads might not be available or requires 'downloads' permission
    // Use anchor tag method which works reliably in popup
    const a = document.createElement('a');
    a.href = url;
    a.download = `linkedin_posts_${new Date().toISOString().split('T')[0]}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);

    showStatus('✅ Exported as JSON', 'success');
  } catch (error) {
    console.error('Export error:', error);
    showStatus('❌ Export failed: ' + error.message, 'error');
  } finally {
    showProgress(false);
  }
}

async function exportToCSV() {
  const totalPosts = await postsDB.getPostsCount();

  if (totalPosts === 0) {
    showStatus('No posts to export', 'error');
    return;
  }

  showStatus(`Preparing CSV export for ${totalPosts} posts...`, 'info');
  showProgress(true);

  try {
    const headers = ['Author', 'Title', 'Post Text', 'Post URL', 'Timestamp', 'URLs in Post', 'Hashtags'];
    // PREPEND BOM FOR EXCEL UTF-8 COMPATIBILITY
    const chunks = ['\uFEFF' + headers.join(',') + '\n'];

    const CHUNK_SIZE = 500;
    let offset = 0;

    while (offset < totalPosts) {
      const posts = await postsDB.getPostsPaginated(offset, CHUNK_SIZE);
      if (posts.length === 0) break;

      const rows = posts.map(post => {
        const cleanedText = cleanText(post.postText || post.text);
        let urls = post.urlsInPost;
        if (!urls || urls.length === 0) {
          urls = extractUrlsFromText(cleanedText);
        }
        urls = urls.map(u => cleanText(u)).filter(u => u);

        const oneLine = window.cleanOneLine || cleanText;

        return [
          oneLine(post.author),
          oneLine(post.authorTitle),
          (cleanedText || '').replace(/"/g, '""'),
          post.postUrl || '',
          oneLine(post.timestamp || post.extractedAt),
          urls.join('; '),
          (post.hashtags || []).map(t => oneLine(t)).filter(t => t).join('; ')
        ];
      });

      const chunkCsv = rows.map(row => row.map(cell => `"${cell}"`).join(',')).join('\n') + '\n';
      chunks.push(chunkCsv);

      offset += CHUNK_SIZE;
      showStatus(`Exporting... ${Math.min(offset, totalPosts)}/${totalPosts}`, 'info');
    }

    const blob = new Blob(chunks, { type: 'text/csv' });
    const url = URL.createObjectURL(blob);

    // Use anchor tag method
    const a = document.createElement('a');
    a.href = url;
    a.download = `linkedin_posts_${new Date().toISOString().split('T')[0]}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);

    showStatus('✅ Exported as CSV', 'success');
  } catch (error) {
    console.error('Export error:', error);
    showStatus('❌ Export failed: ' + error.message, 'error');
  } finally {
    showProgress(false);
  }
}

async function exportToMarkdown() {
  const totalPosts = await postsDB.getPostsCount();

  if (totalPosts === 0) {
    showStatus('No posts to export', 'error');
    return;
  }

  showStatus(`Preparing Markdown export for ${totalPosts} posts...`, 'info');
  showProgress(true);

  try {
    const CHUNK_SIZE = 500;
    const chunks = [`# LinkedIn Saved Posts Export\n\nExported: ${new Date().toLocaleString()}\nTotal Posts: ${totalPosts}\n\n---\n\n`];

    let offset = 0;
    let globalIndex = 0;

    while (offset < totalPosts) {
      const posts = await postsDB.getPostsPaginated(offset, CHUNK_SIZE);
      if (posts.length === 0) break;

      let chunkMd = '';
      posts.forEach((post) => {
        globalIndex++;
        const cleanedText = cleanText(post.postText || post.text);
        let urls = post.urlsInPost;
        if (!urls || urls.length === 0) {
          urls = extractUrlsFromText(cleanedText);
        }
        urls = urls.map(u => cleanText(u)).filter(u => u);

        chunkMd += `## Post ${globalIndex}\n\n`;

        if (post.author) chunkMd += `**Author:** ${cleanOneLine(post.author)}\n`;
        if (post.authorTitle) chunkMd += `**Title:** ${cleanOneLine(post.authorTitle)}\n`;
        if (post.postUrl) chunkMd += `**Post URL:** [View on LinkedIn](${post.postUrl})\n`;
        if (post.timestamp || post.extractedAt) chunkMd += `**Timestamp:** ${cleanOneLine(post.timestamp || post.extractedAt)}\n`;

        chunkMd += `\n**Content:**\n\n${cleanedText || 'No content'}\n\n`;

        if (urls.length > 0) {
          chunkMd += `**URLs in Post:**\n${urls.map(url => `- ${url}`).join('\n')}\n\n`;
        }

        if (post.hashtags && post.hashtags.length > 0) {
          chunkMd += `**Hashtags:** ${post.hashtags.map(t => cleanOneLine(t)).join(', ')}\n\n`;
        }

        chunkMd += `---\n\n`;
      });

      chunks.push(chunkMd);

      offset += CHUNK_SIZE;
      showStatus(`Exporting... ${Math.min(offset, totalPosts)}/${totalPosts}`, 'info');
    }

    const blob = new Blob(chunks, { type: 'text/markdown' });
    const url = URL.createObjectURL(blob);

    // Use anchor tag method
    const a = document.createElement('a');
    a.href = url;
    a.download = `linkedin_posts_${new Date().toISOString().split('T')[0]}.md`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);

    showStatus('✅ Exported as Markdown', 'success');
  } catch (error) {
    console.error('Export error:', error);
    showStatus('❌ Export failed: ' + error.message, 'error');
  } finally {
    showProgress(false);
  }
}

// =====================================================
// CLEAR DATA
// =====================================================

async function clearAllData() {
  if (!confirm('Are you sure you want to clear all extracted posts? This cannot be undone.')) {
    return;
  }

  try {
    await postsDB.clearAllPosts();
    // await chrome.storage.local.remove(['linkedinPosts', 'lastExtraction', 'autoExtractActive']); // REMOVED

    // extractedPosts = []; // REMOVED
    await refreshStats();

    showStatus('✅ All data cleared', 'success');
  } catch (error) {
    console.error('Error clearing data:', error);
    showStatus('❌ Error clearing data', 'error');
  }
}

// =====================================================
// LOGGING UI
// =====================================================

async function updateLogStats() {
  try {
    const stats = await postsDB.getLogStats(24);

    const errorCount = document.getElementById('errorCount');
    const crashCount = document.getElementById('crashCount');

    if (errorCount) errorCount.textContent = stats.errors || 0;
    if (crashCount) crashCount.textContent = stats.crashes || 0;
  } catch (error) {
    console.warn('Could not load log stats:', error);
  }
}

async function toggleLogsPanel() {
  const panel = document.getElementById('logsPanel');
  if (!panel) {
    console.log('Logs panel not available in this UI version');
    return;
  }

  const isVisible = panel.classList.contains('show');

  if (isVisible) {
    panel.classList.remove('show');
  } else {
    panel.classList.add('show');
    await displayLogs('all');
  }
}

async function displayLogs(filter = 'all') {
  const logsList = document.getElementById('logsList');
  if (!logsList) {
    console.log('Logs list not available in this UI version');
    return;
  }

  try {
    const logs = filter === 'all'
      ? await postsDB.getLogs({ limit: 100 })
      : await postsDB.getLogs({ type: filter, limit: 100 });

    if (logs.length === 0) {
      logsList.innerHTML = '<div class="log-item">No logs found</div>';
      return;
    }

    logsList.innerHTML = logs.map(log => `
      <div class="log-item log-${log.type}">
        <div class="log-header">
          <span class="log-type">${log.type.toUpperCase()}</span>
          <span class="log-time">${new Date(log.timestamp).toLocaleString()}</span>
        </div>
        <div class="log-message">${log.message}</div>
        ${log.data && Object.keys(log.data).length > 0 ? `
          <div class="log-data">${JSON.stringify(log.data, null, 2)}</div>
        ` : ''}
      </div>
    `).join('');
  } catch (error) {
    console.error('Error displaying logs:', error);
    logsList.innerHTML = '<div class="log-item">Error loading logs</div>';
  }
}

async function exportLogs() {
  const logs = await postsDB.getLogs({ limit: 1000 });
  const dataStr = JSON.stringify(logs, null, 2);
  const blob = new Blob([dataStr], { type: 'application/json' });
  const url = URL.createObjectURL(blob);

  await chrome.downloads.download({
    url: url,
    filename: `linkedin_exporter_logs_${new Date().toISOString().split('T')[0]}.json`,
    saveAs: true
  });

  showStatus('✅ Logs exported', 'success');
}

async function clearLogs() {
  if (!confirm('Clear all logs?')) return;

  await postsDB.clearAllLogs();
  await displayLogs('all');
  await updateLogStats();

  showStatus('✅ Logs cleared', 'success');
}

// =====================================================
// FLOATING CONTROLS (INJECTED INTO PAGE)
// =====================================================

function injectFloatingControls() {
  const existing = document.getElementById('linkedin-scroll-controls');
  if (existing) existing.remove();

  const controls = document.createElement('div');
  controls.id = 'linkedin-scroll-controls';
  controls.innerHTML = `
    <style>
      #linkedin-scroll-controls {
        position: fixed; bottom: 20px; right: 20px; z-index: 999999;
        font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Arial, sans-serif;
      }
      .scroll-control-box {
        background: white; border: 2px solid #0a66c2; border-radius: 12px;
        box-shadow: 0 4px 20px rgba(0,0,0,0.15); padding: 16px; min-width: 300px;
      }
      .scroll-status {
        font-size: 14px; font-weight: 600; margin-bottom: 12px; padding: 8px 12px;
        background: #e3f2fd; color: #1976d2; border-radius: 6px; text-align: center;
      }
      .scroll-stats { margin: 12px 0; font-size: 13px; }
      .scroll-stats div { display: flex; justify-content: space-between; margin: 6px 0; }
      .scroll-stats label { color: #666; }
      .scroll-stats span { font-weight: 600; color: #333; }
      .scroll-button {
        background: #0a66c2; color: white; border: none; padding: 10px 16px;
        border-radius: 6px; font-size: 13px; font-weight: 600; cursor: pointer;
        margin: 4px; transition: all 0.2s;
      }
      .scroll-button:hover { background: #004182; }
      .scroll-button.pause { background: #f57c00; }
      .scroll-button.pause:hover { background: #ef6c00; }
      .scroll-button.resume { background: #2e7d32; }
      .scroll-button.resume:hover { background: #1b5e20; }
      .scroll-button.stop { background: #c62828; }
      .scroll-button.stop:hover { background: #b71c1c; }
      .scroll-button:disabled { opacity: 0.5; cursor: not-allowed; }
      .scroll-progress { width: 100%; height: 4px; background: #e0e0e0;
        border-radius: 2px; margin: 8px 0; overflow: hidden; }
      .scroll-progress-bar { height: 100%; background: linear-gradient(90deg, #0a66c2, #2196f3);
        animation: pulse 2s ease-in-out infinite; }
      @keyframes pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.7; } }
      .refresh-indicator {
        background: #fff3e0; color: #f57c00; padding: 6px 12px;
        border-radius: 6px; font-size: 12px; margin-top: 8px; text-align: center;
        display: none;
      }
      .refresh-indicator.show { display: block; }
      .memory-indicator {
        background: #f3e5f5; color: #7b1fa2; padding: 6px 12px;
        border-radius: 6px; font-size: 11px; margin-top: 8px; text-align: center;
        font-family: monospace;
      }
    </style>
    <div class="scroll-control-box">
      <div class="scroll-status" id="scrollStatus">🔄 Scrolling...</div>
      <div class="scroll-stats">
        <div><label>Posts Extracted:</label> <span id="scrollPostCount">0</span></div>
        <div><label>New This Scroll:</label> <span id="scrollNewCount">0</span></div>
        <div><label>Scroll Attempts:</label> <span id="scrollAttempts">0</span></div>
        <div><label>Memory Refreshes:</label> <span id="scrollRefreshCount">0</span></div>
      </div>
      <div class="scroll-progress">
        <div class="scroll-progress-bar" id="scrollProgressBar"></div>
      </div>
      <div class="memory-indicator" id="memoryIndicator">
        💾 Memory: --MB
      </div>
      <div class="refresh-indicator" id="refreshIndicator">
        🔄 Optimizing memory...
      </div>
      <div style="display: flex; gap: 8px;">
        <button id="scrollPauseBtn" class="scroll-button pause">⏸️ Pause</button>
        <button id="scrollStopBtn" class="scroll-button stop">⏹️ Stop</button>
      </div>
    </div>
  `;

  document.body.appendChild(controls);

  window.linkedInScrollState = { isPaused: false, shouldStop: false };

  document.getElementById('scrollPauseBtn').addEventListener('click', function () {
    window.linkedInScrollState.isPaused = !window.linkedInScrollState.isPaused;

    if (window.linkedInScrollState.isPaused) {
      this.textContent = '▶️ Resume';
      this.classList.replace('pause', 'resume');
      document.getElementById('scrollStatus').textContent = '⏸️ Paused';
      document.getElementById('scrollStatus').style.background = '#fff3e0';
      document.getElementById('scrollStatus').style.color = '#f57c00';
    } else {
      this.textContent = '⏸️ Pause';
      this.classList.replace('resume', 'pause');
      document.getElementById('scrollStatus').textContent = '🔄 Resuming...';
      document.getElementById('scrollStatus').style.background = '#e3f2fd';
      document.getElementById('scrollStatus').style.color = '#1976d2';
    }
  });

  /* --- CHANGED: Use executeScript to stop the loop in the TAB context --- */
  document.getElementById('scrollStopBtn').addEventListener('click', async function () {
    const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tabs[0]) {
      await chrome.scripting.executeScript({
        target: { tabId: tabs[0].id },
        func: () => {
          // Set flag in the Page/Tab context
          if (window.linkedInScrollState) window.linkedInScrollState.shouldStop = true;
          window.isLoopActive = false; // Legacy flag safety
        }
      });
    }

    // Update Popup UI immediately
    document.getElementById('scrollStatus').textContent = '⏹️ Stopping...';
    document.getElementById('scrollStatus').style.background = '#ffebee';
    document.getElementById('scrollStatus').style.color = '#c62828';
    document.getElementById('scrollPauseBtn').disabled = true;
    this.disabled = true;
  });

  // Listener for updates FROM the content script/injected loop
  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message.action === 'UPDATE_STATUS') {
      const el = id => document.getElementById(id);
      if (el('scrollStatus')) el('scrollStatus').textContent = message.status;
      if (el('scrollPostCount')) el('scrollPostCount').textContent = message.total;
      if (el('scrollAttempts')) el('scrollAttempts').textContent = message.attempts;
      if (el('scrollNewCount')) el('scrollNewCount').textContent = message.newInThisScroll || 0;
      if (el('scrollProgressBar')) el('scrollProgressBar').style.width = '100%';
    }
  });
}

// =====================================================
// SINGLE EXTRACT (INJECTED INTO PAGE)
// =====================================================

// function extractAndSavePosts() { ... } // REMOVED - Logic moved to defineExtractor

// =====================================================
// AUTO-SCROLL WITH SOFT REFRESH (INJECTED INTO PAGE)
// =====================================================

async function autoScrollAndExtractWithSoftRefresh() {
  console.log('🚀 Starting auto-scroll extraction (Batch Mode v3.0)...');

  // State
  let totalProcessed = 0;
  // --- RING BUFFER IMPLEMENTATION ---
  class RingBuffer {
    constructor(capacity) {
      this.buffer = new Array(capacity);
      this.capacity = capacity;
      this.count = 0;
      this.writePtr = 0;
    }

    add(item) {
      this.buffer[this.writePtr] = item;
      this.writePtr = (this.writePtr + 1) % this.capacity;
      if (this.count < this.capacity) {
        this.count++;
      }
    }

    isFull() {
      return this.count === this.capacity;
    }

    flush() {
      const items = [];
      for (let i = 0; i < this.capacity; i++) {
        if (this.buffer[i]) items.push(this.buffer[i]);
      }

      // Reset
      this.buffer = new Array(this.capacity);
      this.count = 0;
      this.writePtr = 0;

      return items;
    }
  }

  // State (already initialized above)
  const BATCH_SIZE = 10;
  const batchBuffer = new RingBuffer(BATCH_SIZE);
  const DOM_CLEANUP_THRESHOLD = 300; // Relaxed from 50

  // Helper to send updates to Popup
  function sendUpdateToPopup(status, total, attempts, newInThisScroll) {
    try {
      chrome.runtime.sendMessage({
        action: 'UPDATE_STATUS',
        status: status,
        total: total,
        attempts: attempts,
        newInThisScroll: newInThisScroll
      }).catch(err => {
        // Ignore "Extension context invalidated" errors if popup is closed
        // console.debug('Popup likely closed:', err.message);
      });
    } catch (e) {
      // Ignore
    }
  }

  // Send batch to background DB
  async function sendBatch(posts) {
    if (posts.length === 0) return { success: true, addedCount: 0 };
    return new Promise((resolve) => {
      chrome.runtime.sendMessage({ action: 'SAVE_BATCH', posts: posts }, (response) => {
        if (chrome.runtime.lastError) {
          console.error('Runtime error sending batch:', chrome.runtime.lastError);
          resolve({ success: false, error: chrome.runtime.lastError.message });
        } else {
          resolve(response || { success: false, error: 'No response' });
        }
      });
    });
  }

  // Extraction helper
  function extractPostFromElement(postElement) {
    const data = {
      extractedAt: new Date().toISOString(),
      author: '', authorTitle: '', authorUrl: '', postText: '', postUrl: '',
      timestamp: '', hashtags: []
    };

    const contentActorElement = postElement.querySelector('.entity-result__content-actor');
    if (contentActorElement) {
      const actorText = contentActorElement.textContent.trim();
      const parts = actorText.split(/[•·|]/);
      data.author = parts[0]?.trim() || '';
      data.authorTitle = parts.slice(1).join(' ').trim();
    }

    const contentSummary = postElement.querySelector('p.entity-result__content-summary');
    if (contentSummary) {
      const textParagraph = contentSummary.querySelector('span[aria-hidden="true"]');
      data.postText = textParagraph ?
        textParagraph.textContent.trim() : contentSummary.textContent.trim();
    }

    const postLink = postElement.querySelector('a[href*="/feed/update/"]') ||
      postElement.querySelector('a[href*="/posts/"]');
    if (postLink) data.postUrl = postLink.href.split('?')[0];

    const hashtagElements = postElement.querySelectorAll('a[href*="/feed/hashtag/"]');
    hashtagElements.forEach(tag => {
      const hashtag = tag.textContent.trim();
      if (hashtag && !data.hashtags.includes(hashtag)) data.hashtags.push(hashtag);
    });

    if (data.author) {
      data.author = data.author
        .replace(/Status is (offline|online|reachable|busy)/gi, '')
        .replace(/View.*profile/gi, '')
        .replace(/\s+/g, ' ')
        .trim();
    }

    return data;
  }

  // --- MAIN LOOP ---
  sendUpdateToPopup('🔄 Starting...', 0, 0, 0);

  // SMART RESUME: Load all existing keys to enable Fast Forward
  const existingKeys = new Set(await postsDB.getAllPostKeys());
  console.log(`Smart Resume: Loaded ${existingKeys.size} existing post keys.`);

  // Session temporary cache to avoid immediate duplicates in same scroll
  const sessionUrlCache = new Set();

  let noNewCount = 0;
  let sameHeightCount = 0;
  let lastHeight = 0;
  let scrollAttempts = 0; // Fixed: Defined variable
  let consecutiveFastScrolls = 0;
  let newInThisSession = 0;

  // Initialize Loop State
  window.linkedInScrollState = { isPaused: false, shouldStop: false };
  window.isLoopActive = true;

  while (true) {
    // 1. Check stop conditions
    if (window.linkedInScrollState?.shouldStop) {
      const remaining = batchBuffer.flush();
      if (remaining.length > 0) await sendBatch(remaining);

      sendUpdateToPopup('⏹️ Stopped', totalProcessed, scrollAttempts, newInThisSession);
      await new Promise(r => {
        chrome.runtime.sendMessage({ action: 'SET_METADATA', key: 'autoExtractActive', value: false }, r);
      });
      break;
    }

    // Check pause
    while (window.linkedInScrollState?.isPaused && !window.linkedInScrollState?.shouldStop) {
      await new Promise(r => setTimeout(r, 500));
    }

    // 2. Extract visible posts
    const postSelectors = ['li.reusable-search__result-container', '.entity-result', 'ul[role="list"] > li'];
    let postElements = [];
    for (const sel of postSelectors) {
      const els = document.querySelectorAll(sel);
      if (els.length > 0) {
        postElements = Array.from(els);
        break;
      }
    }

    let newInThisScroll = 0;
    let newInGlobalDB = 0;

    for (const el of postElements) {
      try {
        const data = extractPostFromElement(el);
        // Basic valid check
        if (data.postUrl || (data.author && data.postText)) {
          // Dedupe against local session cache (lightweight)
          if (data.postUrl && sessionUrlCache.has(data.postUrl)) continue;
          if (data.postUrl) sessionUrlCache.add(data.postUrl);

          // Check Global DB for Smart Resume
          const isGlobalDuplicate = data.postUrl && existingKeys.has(data.postUrl);
          if (!isGlobalDuplicate) {
            newInGlobalDB++;
            // Add new key to known set so we don't count it as new again if we see it
            if (data.postUrl) existingKeys.add(data.postUrl);
          }

          // Add to Ring Buffer
          batchBuffer.add(data);
          newInThisScroll++;
          totalProcessed++;
          newInThisSession++;

          // If full, flush immediately
          if (batchBuffer.isFull()) {
            const batchToSend = batchBuffer.flush();
            const res = await sendBatch(batchToSend);
            if (res.success) {
              console.log(`Saved batch of ${batchToSend.length} posts from Ring Buffer`);
            } else {
              console.warn('Failed to save batch', res.error);
            }
          }
        }
      } catch (e) {
        console.error('Extract error:', e);
      }
    }

    // 4. Update UI & Determine Speed
    scrollAttempts++;

    let statusMsg = `🔄 Scrolling... (${scrollAttempts})`;
    let scrollDelay = 3000; // Default slow speed

    if (newInGlobalDB === 0 && newInThisScroll > 0) {
      // We found posts, but they are ALL already in DB -> FAST FORWARD
      scrollDelay = 1000; // Increased from 500ms to be safer
      consecutiveFastScrolls++;
      statusMsg = `⏩ Fast Forwarding... (${consecutiveFastScrolls})`;
    } else if (newInThisScroll > 0) {
      // We found NEW posts -> Slow down to ensure capture
      scrollDelay = 3000;
      consecutiveFastScrolls = 0;
      statusMsg = `📸 Extracting... (${newInGlobalDB} new)`;
    } else {
      // No posts found at all (end of list or loading)
      scrollDelay = 2000;
    }

    sendUpdateToPopup(statusMsg, totalProcessed, scrollAttempts, newInThisSession);

    // 5. DOM Cleanup (Prevent Memory Leak) - RELAXED
    // Was 50/20, now 300/100 to prevent breaking scroll and "View More" button context
    const RELAXED_CLEANUP_THRESHOLD = 300;
    if (postElements.length > RELAXED_CLEANUP_THRESHOLD) {
      const toRemove = postElements.length - 100; // Keep last 100
      for (let i = 0; i < toRemove; i++) {
        if (postElements[i] && postElements[i].parentNode) {
          postElements[i].parentNode.removeChild(postElements[i]);
        }
      }
      console.log(`🧹 Cleaned up ${toRemove} DOM elements (Kept 100)`);
    }

    // 6. Scroll & Wait
    const currentHeight = document.body.scrollHeight;
    if (currentHeight === lastHeight) {
      sameHeightCount++;
    } else {
      sameHeightCount = 0;
      lastHeight = currentHeight;
    }

    if (newInThisScroll === 0) noNewCount++;
    else noNewCount = 0;

    // Termination check
    if (noNewCount >= 10 && sameHeightCount >= 10) {
      // Send any remainder
      const finalBatch = batchBuffer.flush();
      if (finalBatch.length > 0) await sendBatch(finalBatch);

      sendUpdateToPopup('✅ Complete!', totalProcessed, scrollAttempts, newInThisSession);
      await new Promise(r => {
        chrome.runtime.sendMessage({ action: 'SET_METADATA', key: 'autoExtractActive', value: false }, r);
      });
      break;
    }

    window.scrollTo(0, document.body.scrollHeight);

    // Click "show more" / "view more" / "see more" buttons
    const buttons = document.querySelectorAll('button');
    for (const btn of buttons) {
      const text = btn.innerText.toLowerCase();
      if (text.includes('show more') || text.includes('view more') || text.includes('see more')) {
        console.log('Clicking "More" button:', text);
        btn.click();
        await new Promise(r => setTimeout(r, 1000)); // Wait for content load
      }
    }

    await new Promise(r => setTimeout(r, scrollDelay));
  }

  // Final save
  const finalBatch = batchBuffer.flush();
  if (finalBatch.length > 0) await sendBatch(finalBatch);

  return { newCount: totalProcessed, total: totalProcessed };
}
