/**
 * LinkedIn Saved Posts Exporter - Background Service Worker
 * Version: 2.6.0
 * 
 * FIXES APPLIED:
 * 1. Network error handling with try-catch in main loop
 * 2. Storage timeout protection with retry logic
 * 3. LinkedIn rate limiting detection
 * 4. Dynamic DOM wait (replaces fixed 2s)
 * 5. Improved stop condition logic (OR instead of AND)
 * 
 * Handles auto-resume of extraction after page reload
 */

// Listen for tab updates (page load complete)
chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  // Only act when page is fully loaded
  if (changeInfo.status !== 'complete') return;
  
  // Only act on LinkedIn saved posts page
  if (!tab.url || !tab.url.includes('linkedin.com/my-items/saved-posts')) return;
  
  try {
    // Check if auto-extract was active
    const result = await chrome.storage.local.get(['autoExtractActive']);
    
    if (result.autoExtractActive) {
      console.log('Auto-resume: Page reloaded, resuming extraction...');
      
      // Wait for page to fully render
      await new Promise(r => setTimeout(r, 3000));
      
      // Inject floating controls
      await chrome.scripting.executeScript({
        target: { tabId: tabId },
        func: injectFloatingControls
      });
      
      // Run the extraction
      await chrome.scripting.executeScript({
        target: { tabId: tabId },
        func: autoScrollAndExtractAll
      });
    }
  } catch (error) {
    console.error('Auto-resume error:', error);
    // If error, clear the flag to prevent infinite loop
    chrome.storage.local.set({ autoExtractActive: false });
  }
});

// Floating controls UI - injected into LinkedIn page
function injectFloatingControls() {
  const existing = document.getElementById('linkedin-scroll-controls');
  if (existing) existing.remove();
  
  const controls = document.createElement('div');
  controls.id = 'linkedin-scroll-controls';
  controls.innerHTML = `
    <style>
      #linkedin-scroll-controls {
        position: fixed;
        bottom: 20px;
        right: 20px;
        z-index: 999999;
        font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Arial, sans-serif;
      }
      .scroll-controls-container {
        background: white;
        border-radius: 12px;
        box-shadow: 0 4px 20px rgba(0, 0, 0, 0.2);
        padding: 15px;
        min-width: 220px;
      }
      .scroll-status {
        background: #e3f2fd;
        color: #1976d2;
        padding: 10px;
        border-radius: 8px;
        margin-bottom: 12px;
        font-size: 13px;
        text-align: center;
        font-weight: 500;
      }
      .scroll-stats {
        display: flex;
        justify-content: space-between;
        margin-bottom: 12px;
        padding: 8px;
        background: #f5f5f5;
        border-radius: 6px;
      }
      .scroll-stat { text-align: center; }
      .scroll-stat-value { font-size: 18px; font-weight: 700; color: #0077b5; }
      .scroll-stat-label { color: #666; font-size: 10px; }
      .scroll-buttons { display: flex; gap: 8px; }
      .scroll-btn {
        flex: 1;
        padding: 10px;
        border: none;
        border-radius: 6px;
        cursor: pointer;
        font-weight: 600;
        font-size: 12px;
        transition: all 0.2s;
      }
      .scroll-btn.pause {
        background: #fff3e0;
        color: #f57c00;
      }
      .scroll-btn.pause:hover { background: #ffe0b2; }
      .scroll-btn.resume {
        background: #e8f5e9;
        color: #388e3c;
      }
      .scroll-btn.resume:hover { background: #c8e6c9; }
      .scroll-btn.stop {
        background: #ffebee;
        color: #c62828;
      }
      .scroll-btn.stop:hover { background: #ffcdd2; }
      .scroll-btn:disabled {
        opacity: 0.5;
        cursor: not-allowed;
      }
      .scroll-progress {
        height: 4px;
        background: #e0e0e0;
        border-radius: 2px;
        margin-top: 12px;
        overflow: hidden;
      }
      .scroll-progress-bar {
        height: 100%;
        background: linear-gradient(90deg, #0077b5, #00a0dc);
        border-radius: 2px;
        animation: progress 1s ease-in-out infinite;
      }
      @keyframes progress {
        0% { width: 0%; }
        50% { width: 100%; }
        100% { width: 0%; }
      }
    </style>
    <div class="scroll-controls-container">
      <div id="scrollStatus" class="scroll-status">🔄 Resuming...</div>
      <div class="scroll-stats">
        <div class="scroll-stat">
          <div id="scrollPostCount" class="scroll-stat-value">0</div>
          <div class="scroll-stat-label">Total Posts</div>
        </div>
        <div class="scroll-stat">
          <div id="scrollNewCount" class="scroll-stat-value">0</div>
          <div class="scroll-stat-label">New This Scroll</div>
        </div>
        <div class="scroll-stat">
          <div id="scrollAttempts" class="scroll-stat-value">0</div>
          <div class="scroll-stat-label">Scrolls</div>
        </div>
      </div>
      <div class="scroll-buttons">
        <button id="scrollPauseBtn" class="scroll-btn pause">⏸️ Pause</button>
        <button id="scrollStopBtn" class="scroll-btn stop">⏹️ Stop</button>
      </div>
      <div class="scroll-progress">
        <div id="scrollProgressBar" class="scroll-progress-bar"></div>
      </div>
    </div>
  `;
  
  document.body.appendChild(controls);
  
  // Initialize state
  window.linkedInScrollState = { isPaused: false, shouldStop: false };
  
  // Add event listeners
  document.getElementById('scrollPauseBtn').addEventListener('click', function() {
    const state = window.linkedInScrollState;
    state.isPaused = !state.isPaused;
    
    if (state.isPaused) {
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
  
  document.getElementById('scrollStopBtn').addEventListener('click', function() {
    window.linkedInScrollState.shouldStop = true;
    document.getElementById('scrollStatus').textContent = '⏹️ Stopping...';
    document.getElementById('scrollStatus').style.background = '#ffebee';
    document.getElementById('scrollStatus').style.color = '#c62828';
    document.getElementById('scrollPauseBtn').disabled = true;
    this.disabled = true;
    // Clear auto-extract flag
    chrome.storage.local.set({ autoExtractActive: false });
  });
  
  // Show current post count
  chrome.storage.local.get(['linkedinPosts'], (result) => {
    const count = (result.linkedinPosts || []).length;
    document.getElementById('scrollPostCount').textContent = count;
  });
}

// Main extraction function - injected into LinkedIn page (WITH ALL FIXES)
async function autoScrollAndExtractAll() {
  // =========================================================
  // FIX #2: IMPROVED saveToChromeStorage WITH TIMEOUT & RETRY
  // =========================================================
  async function saveToChromeStorage(postsToSave, maxRetries = 3, timeoutMs = 5000) {
    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      try {
        const savePromise = new Promise((res, rej) => {
          const timer = setTimeout(() => {
            rej(new Error(`Storage timeout after ${timeoutMs}ms`));
          }, timeoutMs);
          
          chrome.storage.local.set({ 
            linkedinPosts: postsToSave,
            lastExtraction: new Date().toISOString()
          }, () => {
            clearTimeout(timer);
            if (chrome.runtime.lastError) {
              rej(new Error(chrome.runtime.lastError.message));
            } else {
              res(true);
            }
          });
        });
        
        await savePromise;
        console.log(`✅ Saved ${postsToSave.length} posts (attempt ${attempt})`);
        return true;
        
      } catch (error) {
        console.warn(`⚠️ Storage save attempt ${attempt}/${maxRetries} failed:`, error.message);
        
        if (attempt < maxRetries) {
          const backoff = 500 * Math.pow(2, attempt - 1);
          console.log(`Retrying in ${backoff}ms...`);
          await new Promise(r => setTimeout(r, backoff));
        }
      }
    }
    
    console.error('❌ Failed to save after all retries');
    return false;
  }

  // =========================================================
  // FIX #4: SMART WAIT FOR DOM CHANGES
  // =========================================================
  async function waitForDOMUpdate(previousPostCount, previousHeight, postSelectors, maxWaitMs = 10000) {
    const startTime = Date.now();
    const pollInterval = 200;
    let stableCount = 0;
    const requiredStableChecks = 3;
    
    let lastHeight = previousHeight;
    let lastPostCount = previousPostCount;
    
    while (Date.now() - startTime < maxWaitMs) {
      await new Promise(r => setTimeout(r, pollInterval));
      
      const currentHeight = document.body.scrollHeight;
      let currentPostCount = 0;
      for (const sel of postSelectors) {
        const elements = document.querySelectorAll(sel);
        if (elements.length > 0) {
          currentPostCount = elements.length;
          break;
        }
      }
      
      const heightChanged = currentHeight > previousHeight;
      const postsChanged = currentPostCount > previousPostCount;
      
      if (heightChanged || postsChanged) {
        stableCount = 0;
        lastHeight = currentHeight;
        lastPostCount = currentPostCount;
      } else if (currentHeight === lastHeight && currentPostCount === lastPostCount) {
        stableCount++;
        
        if (stableCount >= requiredStableChecks) {
          console.log(`DOM stable after ${Date.now() - startTime}ms`);
          return { newHeight: currentHeight, newPostCount: currentPostCount };
        }
      }
    }
    
    console.log(`DOM wait timeout after ${maxWaitMs}ms`);
    return { newHeight: document.body.scrollHeight, newPostCount: lastPostCount };
  }

  // =========================================================
  // FIX #3: RATE LIMITING DETECTION
  // =========================================================
  function detectRateLimiting() {
    const errorMessages = document.querySelectorAll(
      '.error-container, .rate-limit-message, [data-error="429"], .artdeco-empty-state'
    );
    
    for (const el of errorMessages) {
      const text = el.textContent.toLowerCase();
      if (text.includes('too many requests') || 
          text.includes('rate limit') ||
          text.includes('slow down') ||
          text.includes('try again later')) {
        return { isRateLimited: true, message: el.textContent.trim() };
      }
    }
    
    const genericErrors = document.querySelectorAll('.artdeco-inline-feedback--error');
    for (const el of genericErrors) {
      const text = el.textContent.toLowerCase();
      if (text.includes('something went wrong') || text.includes('error')) {
        return { isRateLimited: true, message: 'LinkedIn error detected - possible rate limiting' };
      }
    }
    
    const feedContainer = document.querySelector('.scaffold-layout__main');
    if (feedContainer) {
      const listItems = feedContainer.querySelectorAll('ul[role="list"] > li');
      const emptyState = feedContainer.querySelector('.artdeco-empty-state');
      if (listItems.length === 0 && emptyState) {
        return { isRateLimited: true, message: 'Feed empty - possible rate limiting' };
      }
    }
    
    return { isRateLimited: false };
  }

  async function handleRateLimiting(currentBackoff, updateUIFn) {
    const maxBackoff = 60000;
    const waitTime = Math.min(currentBackoff, maxBackoff);
    
    console.warn(`⚠️ Rate limited! Waiting ${waitTime / 1000}s before continuing...`);
    
    if (updateUIFn) {
      updateUIFn(`⏳ Rate limited - waiting ${Math.round(waitTime / 1000)}s...`, 0, 0, 0);
    }
    
    await new Promise(r => setTimeout(r, waitTime));
    return Math.min(currentBackoff * 2, maxBackoff);
  }

  // =========================================================
  // FIX #5: IMPROVED STOP CONDITION LOGIC
  // =========================================================
  function shouldStopExtraction(state) {
    const {
      sameHeightCount,
      noNewCount,
      scrollAttempts,
      maxSameHeight = 20,
      maxNoNew = 15,
      maxScrollAttempts = 500,
      consecutiveEmptyDOMs = 0
    } = state;
    
    if (window.linkedInScrollState?.shouldStop) {
      return { shouldStop: true, reason: 'User requested stop' };
    }
    
    if (sameHeightCount >= maxSameHeight) {
      return { shouldStop: true, reason: `Page height unchanged for ${sameHeightCount} scrolls` };
    }
    
    if (noNewCount >= maxNoNew) {
      return { shouldStop: true, reason: `No new posts for ${noNewCount} scrolls` };
    }
    
    const endIndicator = document.querySelector('.search-results__no-results, .artdeco-empty-state__headline');
    if (endIndicator && endIndicator.offsetParent !== null) {
      const text = endIndicator.textContent.toLowerCase();
      if (text.includes('no more') || text.includes('end of') || text.includes("that's all")) {
        return { shouldStop: true, reason: 'LinkedIn end-of-results indicator found' };
      }
    }
    
    if (scrollAttempts >= maxScrollAttempts) {
      return { shouldStop: true, reason: `Reached maximum ${maxScrollAttempts} scroll attempts` };
    }
    
    if (consecutiveEmptyDOMs >= 5) {
      return { shouldStop: true, reason: 'DOM appears empty for multiple checks' };
    }
    
    // FIX: Changed from AND to OR logic
    if (sameHeightCount >= 10 || noNewCount >= 8) {
      const loadingSpinner = document.querySelector('.artdeco-spinner, .loading-indicator, [aria-busy="true"]');
      if (!loadingSpinner) {
        return { 
          shouldStop: true, 
          reason: `Content appears stuck (height unchanged: ${sameHeightCount}, no new posts: ${noNewCount})` 
        };
      }
    }
    
    return { shouldStop: false };
  }

  // =========================================================
  // LOAD EXISTING POSTS WITH TIMEOUT PROTECTION
  // =========================================================
  let existingPosts = [];
  try {
    existingPosts = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Storage read timeout')), 5000);
      chrome.storage.local.get(['linkedinPosts'], (result) => {
        clearTimeout(timer);
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
        } else {
          resolve(result.linkedinPosts || []);
        }
      });
    });
  } catch (error) {
    console.error('Failed to load existing posts:', error);
  }
  
  const seenKeys = new Set(existingPosts.map(p => 
    `${p.postUrl || ''}|${p.author || ''}|${(p.postText || '').substring(0, 100)}`
  ));
  const allPosts = [...existingPosts];
  
  // State tracking
  let totalNew = 0;
  let scrollAttempts = 0;
  let noNewCount = 0;
  let sameHeightCount = 0;
  let lastHeight = document.body.scrollHeight;
  let consecutiveErrors = 0;
  let rateLimitBackoff = 5000;
  let consecutiveEmptyDOMs = 0;
  
  const maxConsecutiveErrors = 5;
  const postSelectors = [
    'li.reusable-search__result-container', 
    '.entity-result', 
    'ul[role="list"] > li'
  ];
  
  function updateUI(status, total, newThisScroll, attempts) {
    try {
      const el = id => document.getElementById(id);
      if (el('scrollStatus')) el('scrollStatus').textContent = status;
      if (el('scrollPostCount')) el('scrollPostCount').textContent = total;
      if (el('scrollNewCount')) el('scrollNewCount').textContent = newThisScroll;
      if (el('scrollAttempts')) el('scrollAttempts').textContent = attempts;
      if (el('scrollProgressBar')) el('scrollProgressBar').style.width = '100%';
    } catch (e) {
      // UI update failed - non-critical
    }
  }
  
  async function waitWhilePaused() {
    while (window.linkedInScrollState?.isPaused && !window.linkedInScrollState?.shouldStop) {
      await new Promise(r => setTimeout(r, 300));
    }
  }
  
  function extractPostFromElement(postElement) {
    const data = {
      extractedAt: new Date().toISOString(),
      author: '', authorTitle: '', authorUrl: '', postText: '', postUrl: '',
      timestamp: '', hashtags: [], mediaType: 'text'
    };

    const contentActorElement = postElement.querySelector('.entity-result__content-actor');
    if (contentActorElement) {
      const actorText = contentActorElement.textContent.trim();
      const parts = actorText.split(/[•·|]/);
      data.author = parts[0]?.trim() || '';
      data.authorTitle = parts.slice(1).join(' ').trim();
    }

    if (!data.author) {
      const authorElement = postElement.querySelector('.entity-result__title-text a, .update-components-actor__name');
      if (authorElement) {
        data.author = authorElement.textContent.trim();
        data.authorUrl = authorElement.href?.split('?')[0];
      }
    }

    const authorLink = postElement.querySelector('a[href*="/in/"]');
    if (authorLink && !data.authorUrl) {
      data.authorUrl = authorLink.href.split('?')[0];
    }

    const contentSummary = postElement.querySelector('.entity-result__content-summary, .update-components-text');
    if (contentSummary) {
      const textParagraph = contentSummary.querySelector('p, span');
      data.postText = textParagraph ? textParagraph.textContent.trim() : contentSummary.textContent.trim();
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
  
  console.log('Starting/resuming auto-scroll extraction...');
  console.log(`Starting with ${allPosts.length} existing posts`);
  updateUI('🔄 Resuming...', allPosts.length, 0, 0);
  
  // =========================================================
  // FIX #1: MAIN EXTRACTION LOOP WITH TRY-CATCH
  // =========================================================
  while (true) {
    try {
      // Check stop conditions FIRST (FIX #5)
      const stopCheck = shouldStopExtraction({
        sameHeightCount,
        noNewCount,
        scrollAttempts,
        consecutiveEmptyDOMs
      });
      
      if (stopCheck.shouldStop) {
        console.log(`Stopping: ${stopCheck.reason}`);
        updateUI(`✅ Complete! ${stopCheck.reason}`, allPosts.length, 0, scrollAttempts);
        await chrome.storage.local.set({ autoExtractActive: false });
        break;
      }
      
      if (window.linkedInScrollState?.shouldStop) {
        updateUI(`⏹️ Stopped by user`, allPosts.length, 0, scrollAttempts);
        await chrome.storage.local.set({ autoExtractActive: false });
        break;
      }
      
      await waitWhilePaused();
      scrollAttempts++;
      
      // FIX #3: Check for rate limiting
      const rateLimitCheck = detectRateLimiting();
      if (rateLimitCheck.isRateLimited) {
        console.warn('Rate limit detected:', rateLimitCheck.message);
        rateLimitBackoff = await handleRateLimiting(rateLimitBackoff, updateUI);
        continue;
      } else {
        rateLimitBackoff = 5000;
      }
      
      // Find post elements
      let postElements = [];
      for (const sel of postSelectors) {
        postElements = document.querySelectorAll(sel);
        if (postElements.length > 0) break;
      }
      
      // Track empty DOM
      if (postElements.length === 0) {
        consecutiveEmptyDOMs++;
        console.warn(`No posts found in DOM (empty count: ${consecutiveEmptyDOMs})`);
      } else {
        consecutiveEmptyDOMs = 0;
      }
      
      // Extract posts from current view
      let newThisRound = 0;
      postElements.forEach((postElement) => {
        try {
          const data = extractPostFromElement(postElement);
          
          if (data.author || data.postText) {
            const key = `${data.postUrl || ''}|${data.author || ''}|${(data.postText || '').substring(0, 100)}`;
            if (!seenKeys.has(key)) {
              seenKeys.add(key);
              allPosts.push(data);
              newThisRound++;
              totalNew++;
            }
          }
        } catch (postError) {
          console.error('Error extracting individual post:', postError);
        }
      });
      
      // FIX #2: Save with retry logic
      const saveSuccess = await saveToChromeStorage(allPosts);
      if (!saveSuccess) {
        console.warn('Save failed - will retry on next scroll');
      }
      
      console.log(`Scroll ${scrollAttempts}: +${newThisRound} new, total ${allPosts.length}, height: ${document.body.scrollHeight}`);
      updateUI(`🔄 Scrolling... (${scrollAttempts})`, allPosts.length, newThisRound, scrollAttempts);
      
      // Track no new posts
      if (newThisRound === 0) {
        noNewCount++;
      } else {
        noNewCount = 0;
      }
      
      // Track same height
      const currentHeight = document.body.scrollHeight;
      if (currentHeight === lastHeight) {
        sameHeightCount++;
      } else {
        sameHeightCount = 0;
        lastHeight = currentHeight;
      }
      
      // Store pre-scroll state for smart wait
      const preScrollPostCount = postElements.length;
      const preScrollHeight = document.body.scrollHeight;
      
      // SCROLL DOWN
      window.scrollTo(0, document.body.scrollHeight);
      
      const main = document.querySelector('main');
      if (main) main.scrollTop = main.scrollHeight;
      
      const scaffoldMain = document.querySelector('.scaffold-layout__main');
      if (scaffoldMain) scaffoldMain.scrollTop = scaffoldMain.scrollHeight;
      
      // Click "Show more" buttons
      const buttons = document.querySelectorAll('button');
      for (const btn of buttons) {
        try {
          const text = btn.textContent.toLowerCase();
          if ((text.includes('show more') || text.includes('load more')) && !btn.disabled && btn.offsetParent !== null) {
            btn.click();
            console.log('Clicked load more button');
            await new Promise(r => setTimeout(r, 500));
            break;
          }
        } catch (e) {
          // Button click failed - continue
        }
      }
      
      // FIX #4: Smart wait for DOM changes
      await waitForDOMUpdate(preScrollPostCount, preScrollHeight, postSelectors);
      
      // Brief pause every 20 scrolls to prevent rate limiting
      if (scrollAttempts % 20 === 0) {
        updateUI(`🔄 Brief pause... (${scrollAttempts})`, allPosts.length, 0, scrollAttempts);
        await new Promise(r => setTimeout(r, 3000));
      }
      
      // Reset error counter on successful iteration
      consecutiveErrors = 0;
      
    } catch (error) {
      // =========================================================
      // FIX #1: ERROR HANDLING FOR NETWORK FAILURES
      // =========================================================
      consecutiveErrors++;
      console.error(`Error in extraction loop (${consecutiveErrors}/${maxConsecutiveErrors}):`, error);
      
      const errorMessage = error.message?.toLowerCase() || '';
      
      if (errorMessage.includes('failed to fetch') || 
          errorMessage.includes('network') ||
          errorMessage.includes('timeout')) {
        console.warn('Network error detected - waiting before retry...');
        updateUI(`⚠️ Network error - retrying (${consecutiveErrors}/${maxConsecutiveErrors})...`, 
                 allPosts.length, 0, scrollAttempts);
        
        await new Promise(r => setTimeout(r, 2000 * consecutiveErrors));
      }
      
      if (errorMessage.includes('frame') || 
          errorMessage.includes('removed') ||
          errorMessage.includes('target closed')) {
        console.error('Page context lost - cannot recover');
        await saveToChromeStorage(allPosts);
        throw error;
      }
      
      if (consecutiveErrors >= maxConsecutiveErrors) {
        console.error(`Too many consecutive errors (${consecutiveErrors}). Stopping extraction.`);
        updateUI(`❌ Stopped due to errors. ${allPosts.length} posts saved.`, 
                 allPosts.length, 0, scrollAttempts);
        
        await saveToChromeStorage(allPosts);
        await chrome.storage.local.set({ autoExtractActive: false });
        break;
      }
      
      await new Promise(r => setTimeout(r, 1000));
    }
  }
  
  // Final save
  await saveToChromeStorage(allPosts);
  
  // Show completion UI
  setTimeout(() => {
    const ctrl = document.getElementById('linkedin-scroll-controls');
    if (ctrl) {
      const status = ctrl.querySelector('.scroll-status');
      if (status) {
        status.textContent = `✅ Done! ${allPosts.length} posts saved`;
        status.style.background = '#e8f5e9';
        status.style.color = '#2e7d32';
      }
    }
  }, 500);
  
  console.log(`Complete. Total: ${allPosts.length}, New: ${totalNew}`);
  
  return {
    newCount: totalNew,
    total: allPosts.length,
    scrollAttempts: scrollAttempts
  };
}

console.log('LinkedIn Saved Posts Exporter background service worker loaded (v2.6.0)');
