/**
 * LinkedIn Saved Posts Exporter - Popup Script
 * Version: 2.8.0 - SCROLL POSITION RESTORATION UPDATE
 * 
 * NEW: Stores scroll position before soft refresh and scrolls back to it after cleanup
 * This prevents re-scrolling through already-seen posts and significantly improves efficiency
 */

// let extractedPosts = []; // REMOVED for memory efficiency
let isExtracting = false;

const BACKEND_URL = 'http://localhost:3000';

// Fire-and-forget log to backend
function backendLog(type, message, data = {}) {
  try {
    fetch(`${BACKEND_URL}/logs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type, message, data, timestamp: new Date().toISOString() })
    }).catch(() => { }); // silently ignore if backend is offline
  } catch (e) { /* ignore */ }
}

// =====================================================
// INITIALIZATION
// =====================================================

async function initializePopup(retryCount = 0) {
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

    // Load log stats from backend (non-critical)
    updateLogStats();

    console.log(`Loaded stats: ${stats.totalPosts} posts in DB`);

  } catch (error) {
    console.error('Error initializing popup:', error);

    // Auto-fix for DOMException (Database corruption)
    if ((error.name === 'DOMException' || error.message.includes('DOMException')) && retryCount < 1) {
      console.warn('DOMException detected. Attempting auto-fix by resetting DB...');
      const status = document.getElementById('status');
      if (status) status.textContent = 'Fixing database corruption...';

      try {
        await new Promise((resolve, reject) => {
          const req = indexedDB.deleteDatabase('LinkedInPostsDB');
          req.onsuccess = () => resolve();
          req.onerror = (e) => reject(e);
          req.onblocked = () => resolve(); // Try anyway
        });
        console.log('Database deleted. Retrying initialization...');
        return initializePopup(retryCount + 1);
      } catch (e) {
        console.error('Auto-fix failed:', e);
      }
    }

    // Fallback error UI
    const status = document.getElementById('status');
    if (status) {
      const errName = error.name || 'Error';
      const errMsg = error.message || error.toString();
      status.innerHTML = `DATABASE ERROR: ${errName}: ${errMsg} <br> <button id="emergencyResetBtn" class="button button-small button-danger" style="margin-top:10px;">Reset Database</button>`;
      status.className = 'status error show';

      const btn = document.getElementById('emergencyResetBtn');
      if (btn) btn.addEventListener('click', resetDatabase);
    }
  }
}

async function resetDatabase() {
  if (!confirm('This will delete the local IndexedDB database to fix corruption. Your backend data will be safe. Continue?')) {
    return;
  }

  try {
    const DB_NAME = 'LinkedInPostsDB'; // Hardcoded matching db.js
    const req = indexedDB.deleteDatabase(DB_NAME);

    req.onsuccess = () => {
      alert('Database reset successfully. The extension will reload.');
      chrome.runtime.reload();
    };

    req.onerror = (e) => {
      alert('Failed to delete database: ' + e.target.error);
    };
  } catch (e) {
    alert('Error resetting database: ' + e.message);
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
  addListener('extractBtn2', extractWithNewApproach);
  addListener('exportJsonBtn', exportToJSON);
  addListener('exportCsvBtn', exportToCSV);
  addListener('exportMdBtn', exportToMarkdown);
  addListener('exportLogsBtn', exportLogs);
  addListener('clearLogsBtn', clearLogs);
  addListener('toggleLogsBtn', toggleLogsPanel);
  addListener('resetDbBtn', resetDatabase);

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
  const progressEl = document.getElementById('progress');
  if (progressEl) {
    progressEl.classList.toggle('show', Boolean(show));
  }
}

// displayLogs, exportLogs, clearLogs moved to LOGGING UI section below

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
      chrome.runtime.sendMessage({ action: 'SAVE_BATCH', posts: items, target: window.storageTarget || 'indexeddb' }, (response) => {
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
              chrome.runtime.sendMessage({ action: 'SAVE_BATCH', posts: batch, target: window.storageTarget || 'indexeddb' });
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

    // Set storage target to IndexedDB for manual extraction
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => { window.storageTarget = 'indexeddb'; }
    });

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
    // Set storage target to backend for scroll-based extraction
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => { window.storageTarget = 'backend'; }
    });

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

  // Save <li> element content to backend SQLite
  window.saveRawHtmlToBackend = async function (liElement, urn) {
    try {
      const postData = {
        urn: urn,
        htmlContent: liElement.outerHTML,
        innerHTML: liElement.innerHTML,
        textContent: liElement.textContent,
        timestamp: new Date().toISOString(),
        savedAt: Date.now()
      };

      const resp = await fetch('http://localhost:3000/raw-html-posts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(postData)
      });

      if (!resp.ok) {
        throw new Error(`Backend returned ${resp.status}`);
      }
      return true;
    } catch (error) {
      console.error('Backend save failed:', error);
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
              await window.saveRawHtmlToBackend(parentLi, urn);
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
// NEW EXTRACTION APPROACH (LOAD ALL -> EXPAND -> EXTRACT)
// =====================================================

async function extractWithNewApproach() {
  showStatus('🚀 Starting new extraction approach...', 'info');
  showProgress(true);

  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });

    if (!tab) {
      showStatus('❌ No active tab found', 'error');
      return;
    }

    // 0. Send immediate HEARTBEAT to confirm server connectivity
    console.log(`[Heartbeat] Connecting to backend at ${BACKEND_URL}...`);
    try {
      await fetch(`${BACKEND_URL}/posts`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          urn: 'urn:li:activity:heartbeat-' + Date.now(),
          postUrl: 'https://localhost/heartbeat',
          author: 'System Heartbeat',
          profileUrl: 'https://localhost/system',
          text: '✅ Connection Successful! This is a test post to confirm the extension can reach the backend server.',
          urls: [],
          hashtags: ['#heartbeat']
        })
      });
      showStatus('✅ Backend connected! Starting extraction...', 'success');
    } catch (e) {
      console.error('Backend connection failed:', e);
      showStatus('❌ Backend Not Reachable! Is server running on port 3000?', 'error');
      showProgress(false);
      return; // Stop if backend is down
    }

    // 1. Inject the reusable extractor script
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      files: ["linkedinSavedPostsExtractor.js"]
    });

    // 2. Execute the extraction with batch callback
    // We can't pass a function directly in 'args', so we define a wrapper in 'func'
    const injectionResults = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: async () => {
        console.log("[Popup Injection] Script wrapper execution started.");
        return new Promise((resolve) => {
          const handleBatch = async (posts) => {
            console.log(`[Batch] Sending ${posts.length} posts to backend...`);
            try {
              const response = await chrome.runtime.sendMessage({
                action: 'SAVE_BATCH',
                posts: posts,
                target: 'backend'
              });
              console.log("[Batch] Response:", response);
            } catch (e) {
              console.error("Failed to send batch:", e);
            }
          };

          if (window.extractLinkedInSavedPosts) {
            console.log("[Popup Injection] Calling extractLinkedInSavedPosts...");
            window.extractLinkedInSavedPosts({
              loadAll: true,
              autoDownload: false,
              batchSize: 1,
              chunkSize: 500,
              delayMs: 1000,
              onBatch: handleBatch,
              onProgress: (done, total) => {
                console.log(`Progress: ${done}/${total}`);
              }
            }).then(results => {
              console.log("[Popup Injection] Extraction finished. Count:", results.length);
              resolve({ success: true, count: results.length });
            }).catch(err => {
              console.error("[Popup Injection] Extraction failed:", err);
              resolve({ success: false, error: err.message });
            });
          } else {
            console.error("[Popup Injection] window.extractLinkedInSavedPosts NOT FOUND!");
            resolve({ success: false, error: "Function not found" });
          }
        });
      }
    });

    const result = injectionResults[0].result;
    showProgress(false);

    if (result && result.success) {
      showStatus(`✅ Extraction finished! Processed ${result.count} items. Check backend.`, 'success');
    } else {
      showStatus(`❌ Extraction failed: ${result ? result.error : 'Unknown error'}`, 'error');
    }

  } catch (error) {
    showProgress(false);
    console.error('New extraction error:', error);
    showStatus('❌ Error: ' + error.message, 'error');
  }
}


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
      backendLog('performance', 'Memory usage', {
        context: context,
        value: memInfo.usedMB,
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
// LOGGING UI (fetches from backend)
// =====================================================

async function updateLogStats() {
  try {
    const resp = await fetch(`${BACKEND_URL}/logs/stats?hours=24`);
    if (!resp.ok) throw new Error('Backend offline');
    const stats = await resp.json();

    const errorCount = document.getElementById('errorCount');
    const crashCount = document.getElementById('crashCount');

    if (errorCount) errorCount.textContent = stats.errors || 0;
    if (crashCount) crashCount.textContent = stats.crashes || 0;
  } catch (error) {
    // Backend offline — just show 0s
    const errorCount = document.getElementById('errorCount');
    const crashCount = document.getElementById('crashCount');
    if (errorCount) errorCount.textContent = 0;
    if (crashCount) crashCount.textContent = 0;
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
    const params = new URLSearchParams({ limit: '100' });
    if (filter !== 'all') params.set('type', filter);
    const resp = await fetch(`${BACKEND_URL}/logs?${params}`);
    if (!resp.ok) throw new Error('Backend offline');
    const logs = await resp.json();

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
        ${log.data && typeof log.data === 'object' && Object.keys(log.data).length > 0 ? `
          <div class="log-data">${JSON.stringify(log.data, null, 2)}</div>
        ` : ''}
      </div>
    `).join('');
  } catch (error) {
    console.error('Error displaying logs:', error);
    logsList.innerHTML = '<div class="log-item">Error loading logs (backend offline?)</div>';
  }
}

async function exportLogs() {
  try {
    const resp = await fetch(`${BACKEND_URL}/logs?limit=1000`);
    if (!resp.ok) throw new Error('Backend offline');
    const logs = await resp.json();
    const dataStr = JSON.stringify(logs, null, 2);
    const blob = new Blob([dataStr], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `linkedin_exporter_logs_${new Date().toISOString().split('T')[0]}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    showStatus('✅ Logs exported', 'success');
  } catch (e) {
    console.error('Export logs failed', e);
    showStatus('Failed to export logs (backend offline?)', 'error');
  }
}

async function clearLogs() {
  if (!confirm('Clear all logs?')) return;

  try {
    await fetch(`${BACKEND_URL}/logs`, { method: 'DELETE' });
    await displayLogs('all');
    await updateLogStats();
    showStatus('✅ Logs cleared', 'success');
  } catch (e) {
    console.error('Clear logs failed', e);
    showStatus('Failed to clear logs (backend offline?)', 'error');
  }
}
/* Removed: injectFloatingControls, autoScrollAndExtractWithSoftRefresh — buttons no longer in popup.html */


