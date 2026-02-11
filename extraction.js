/**
 * LinkedIn Saved Posts Exporter - Extraction Module
 * Version: 2.9.5
 * 
 * SHARED extraction logic used by both popup.js and background.js
 * This file is injected into the LinkedIn page and handles all extraction
 */

// =====================================================
// CLEANUP FUNCTION - Remove existing UI elements
// =====================================================
function cleanupAllFloatingControls() {
  console.log('Cleaning up all floating controls...');

  const controlIds = [
    'linkedin-scroll-controls',
    'linkedin-export-btn'
  ];

  let removedCount = 0;

  controlIds.forEach(id => {
    const existing = document.getElementById(id);
    if (existing) {
      console.log('Removing: ' + id);
      existing.remove();
      removedCount++;
    }
  });

  // Also remove any orphaned elements
  document.querySelectorAll('[id*="linkedin-scroll"], [id*="linkedin-export"], [id*="scroll-controls"]').forEach(el => {
    el.remove();
    removedCount++;
  });

  console.log('Cleanup complete. Removed ' + removedCount + ' elements.');
  return removedCount;
}

// =====================================================
// FLOATING CONTROLS UI
// =====================================================
function injectFloatingControls() {
  // Always clean up first to prevent duplicates
  const existingControls = document.getElementById('linkedin-scroll-controls');
  if (existingControls) {
    console.log('Removing existing scroll controls');
    existingControls.remove();
  }

  // Hide the content.js export button during extraction
  const exportBtn = document.getElementById('linkedin-export-btn');
  if (exportBtn) {
    exportBtn.style.display = 'none';
  }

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
        box-shadow: 0 4px 20px rgba(0,0,0,0.15); padding: 16px; min-width: 280px;
      }
      .scroll-status {
        font-size: 14px; font-weight: 600; margin-bottom: 12px; padding: 8px 12px;
        background: #e3f2fd; color: #1976d2; border-radius: 6px; text-align: center;
      }
      .scroll-stats { display: flex; justify-content: space-between; margin: 12px 0; }
      .scroll-stats .stat { text-align: center; flex: 1; }
      .scroll-stats .stat-value { font-size: 20px; font-weight: 700; color: #0a66c2; }
      .scroll-stats .stat-label { font-size: 10px; color: #666; }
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
        animation: pulse 2s ease-in-out infinite; width: 100%; }
      @keyframes pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.7; } }
      .memory-indicator {
        background: #f3e5f5; color: #7b1fa2; padding: 6px 12px;
        border-radius: 6px; font-size: 11px; margin-top: 8px; text-align: center;
        font-family: monospace;
      }
      .refresh-indicator {
        background: #fff3e0; color: #f57c00; padding: 6px 12px;
        border-radius: 6px; font-size: 12px; margin-top: 8px; text-align: center;
        display: none;
      }
      .refresh-indicator.show { display: block; }
    </style>
    <div class="scroll-control-box">
      <div class="scroll-status" id="scrollStatus">🔄 Starting...</div>
      <div class="scroll-stats">
        <div class="stat">
          <div class="stat-value" id="scrollPostCount">0</div>
          <div class="stat-label">Total Posts</div>
        </div>
        <div class="stat">
          <div class="stat-value" id="scrollNewCount">0</div>
          <div class="stat-label">New This Scroll</div>
        </div>
        <div class="stat">
          <div class="stat-value" id="scrollAttempts">0</div>
          <div class="stat-label">Scrolls</div>
        </div>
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
      <div style="display: flex; gap: 8px; margin-top: 12px;">
        <button id="scrollPauseBtn" class="scroll-button pause">⏸️ Pause</button>
        <button id="scrollStopBtn" class="scroll-button stop">⏹️ Stop</button>
      </div>
    </div>
  `;

  document.body.appendChild(controls);

  // Initialize scroll state
  window.linkedInScrollState = { isPaused: false, shouldStop: false };

  // Pause/Resume button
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

  // Stop button
  document.getElementById('scrollStopBtn').addEventListener('click', function () {
    window.linkedInScrollState.shouldStop = true;
    document.getElementById('scrollStatus').textContent = '⏹️ Stopping...';
    document.getElementById('scrollStatus').style.background = '#ffebee';
    document.getElementById('scrollStatus').style.color = '#c62828';
    document.getElementById('scrollPauseBtn').disabled = true;
    this.disabled = true;

    chrome.storage.local.set({
      autoExtractActive: false,
      userStopped: true,
      hardRefreshCount: 0
    });

    // Remove UI after a short delay
    setTimeout(() => {
      const controls = document.getElementById('linkedin-scroll-controls');
      if (controls) controls.remove();
      const exportBtn = document.getElementById('linkedin-export-btn');
      if (exportBtn) exportBtn.style.display = '';
    }, 1000);
  });

  // Show current post count from storage
  chrome.storage.local.get(['linkedinPosts'], (result) => {
    const count = (result.linkedinPosts || []).length;
    document.getElementById('scrollPostCount').textContent = count;
  });

  console.log('Floating controls injected');
}

// =====================================================
// MAIN EXTRACTION FUNCTION
// =====================================================
function extractPostFromElement(postElement) {
  const data = {
    extractedAt: new Date().toISOString(),
    author: '', authorTitle: '', authorUrl: '', postText: '', postUrl: '',
    timestamp: '', hashtags: [], mediaType: 'text'
  };

  // 1. Author Extraction (Robust)
  const contentActorElement = postElement.querySelector('.entity-result__content-actor');
  if (contentActorElement) {
    const actorText = contentActorElement.textContent.trim();
    const parts = actorText.split(/[•·|]/);
    data.author = parts[0]?.trim() || '';
    data.authorTitle = parts.slice(1).join(' ').trim();

    const actorLink = contentActorElement.querySelector('a[href*="/in/"], a[href*="/company/"]');
    if (actorLink) data.authorUrl = actorLink.href.split('?')[0];
  }

  if (!data.author) {
    const authorSelectors = [
      '.entity-result__title-text a',
      '.update-components-actor__name',
      'a.app-aware-link[href*="/in/"]',
      'a[href*="/company/"]',
      '.feed-shared-actor__name a'
    ];

    for (const sel of authorSelectors) {
      const el = postElement.querySelector(sel);
      if (el) {
        data.author = el.textContent.trim();
        if (el.href) data.authorUrl = el.href.split('?')[0];
        break;
      }
    }
  }

  // 2. Text Extraction (Robust Fallback Chain)
  // Primary: Standard result summary
  let textEl = postElement.querySelector('p.entity-result__content-summary');

  // Fallback 1: Span inside summary
  if (textEl) {
    const span = textEl.querySelector('span[aria-hidden="true"]');
    if (span) textEl = span;
  }

  // Fallback 2: Other potential text containers
  if (!textEl) {
    const selectors = [
      '.entity-result__summary',
      '[dir="ltr"]',
      '.break-words',
      '.update-components-text'
    ];
    for (const sel of selectors) {
      textEl = postElement.querySelector(sel);
      if (textEl) break;
    }
  }

  if (textEl) {
    data.postText = textEl.textContent.trim();
  } else {
    // Ultimate Fallback: Grab text from container if nothing else works
    // This ensures we don't get empty posts for weird layouts
    const container = postElement.querySelector('.linked-area') || postElement;
    const fullText = container.textContent.trim();
    // Heuristic: If text is long enough, use it. If it's too short, might be garbage.
    if (fullText.length > 20) {
      data.postText = fullText.substring(0, 1000); // Limit length
    }
  }

  // Cleanup Text
  if (window.cleanText) {
    data.postText = window.cleanText(data.postText);
  }

  // 3. URL Extraction
  const postLink = postElement.querySelector('a[href*="/feed/update/"]') ||
    postElement.querySelector('a[href*="/posts/"]');
  if (postLink) data.postUrl = postLink.href.split('?')[0];

  // 3b. Timestamp Extraction
  const timeElement = postElement.querySelector('time');
  if (timeElement) {
    data.timestamp = timeElement.getAttribute('datetime') || timeElement.textContent.trim();
    if (window.cleanText) data.timestamp = window.cleanText(data.timestamp);
  }

  // 4. Hashtags
  const hashtagElements = postElement.querySelectorAll('a[href*="/feed/hashtag/"]');
  hashtagElements.forEach(tag => {
    const hashtag = tag.textContent.trim();
    if (hashtag && !data.hashtags.includes(hashtag)) data.hashtags.push(hashtag);
  });

  // 5. Engagement Metrics & Images (Added for modularization)
  data.likes = ''; data.comments = ''; data.reposts = ''; data.imageUrls = [];

  // Extract images
  const images = postElement.querySelectorAll('img[src]:not([src*="static"]):not([src*="ghost"])');
  images.forEach(img => {
    if (img.src && !data.imageUrls.includes(img.src)) {
      data.imageUrls.push(img.src);
    }
  });

  // Extract metrics
  const socialCounts = postElement.querySelector('.social-details-social-counts');
  if (socialCounts) {
    const likesEl = socialCounts.querySelector('.social-details-social-counts__reactions-count');
    if (likesEl) data.likes = likesEl.textContent.trim();

    const commentsEl = socialCounts.querySelector('.social-details-social-counts__item--comments');
    if (commentsEl) data.comments = commentsEl.textContent.trim();

    const repostsEl = socialCounts.querySelector('.social-details-social-counts__item--reposts');
    if (repostsEl) data.reposts = repostsEl.textContent.trim();
  }

  // Clean metrics
  if (window.cleanText) {
    if (data.likes) data.likes = window.cleanText(data.likes);
    if (data.comments) data.comments = window.cleanText(data.comments);
    if (data.reposts) data.reposts = window.cleanText(data.reposts);
  }

  // Final Cleanup
  if (data.author) {
    data.author = data.author
      .replace(/Status is (offline|online|reachable|busy)/gi, '')
      .replace(/View.*profile/gi, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  return data;
}

// =====================================================
// MAIN EXTRACTION FUNCTION
// =====================================================
async function runExtraction() {
  // Load existing posts and refresh state from storage
  const storageData = await new Promise((resolve) => {
    chrome.storage.local.get(['linkedinPosts', 'hardRefreshCount'], (result) => {
      resolve({
        posts: result.linkedinPosts || [],
        refreshCount: result.hardRefreshCount || 0
      });
    });
  });

  // seenKeys tracks ALL posts we've ever seen (for deduplication)
  const seenKeys = new Set(storageData.posts.map(p =>
    (p.postUrl || '') + '|' + (p.author || '') + '|' + (p.postText || '').substring(0, 100)
  ));

  // newPostsBuffer holds only NEW posts extracted in this session
  let newPostsBuffer = [];
  let totalPostsInStorage = storageData.posts.length;

  // Track if resuming after hard refresh
  const isResumingAfterRefresh = storageData.refreshCount > 0 && totalPostsInStorage > 0;
  let foundNewPostsAfterRefresh = false;
  let newPostsFoundAfterRefresh = 0;  // Count how many new posts found since refresh

  // SETTINGS
  const SAVE_EVERY = 50;
  const CLEANUP_EVERY = 400;
  const EMERGENCY_MEMORY_MB = 1500;
  const EMERGENCY_COOLDOWN_SCROLLS = 30;
  const MAX_SCROLLS_TO_FIND_NEW = 300;
  const maxNoNew = 8;
  const maxSameHeight = 8;
  // After refresh, require MORE evidence before stopping (because we're scrolling through duplicates)
  const maxNoNewAfterRefresh = 25;  // Need 25 scrolls with no new posts after refresh
  const minNewPostsBeforeNormalStop = 20;  // Need at least 20 new posts before normal stop applies

  // State tracking
  let totalNew = 0;
  let scrollAttempts = 0;
  let refreshCount = storageData.refreshCount;
  let lastSaveCount = 0;
  let lastCleanupCount = 0;
  let lastEmergencyScroll = -999;
  let noNewCount = 0;
  let sameHeightCount = 0;
  let lastHeight = 0;

  // =====================================================
  // HELPER FUNCTIONS
  // =====================================================

  function updateUI(status, total, newThisScroll, attempts, refreshes) {
    const el = id => document.getElementById(id);
    try {
      if (el('scrollStatus')) el('scrollStatus').textContent = status;
      if (el('scrollPostCount')) el('scrollPostCount').textContent = total;
      if (el('scrollNewCount')) el('scrollNewCount').textContent = newThisScroll;
      if (el('scrollAttempts')) el('scrollAttempts').textContent = attempts;
      if (el('scrollProgressBar')) el('scrollProgressBar').style.width = '100%';

      // Update memory indicator
      if (performance.memory && el('memoryIndicator')) {
        const memMB = (performance.memory.usedJSHeapSize / 1024 / 1024).toFixed(1);
        const totalMB = (performance.memory.totalJSHeapSize / 1024 / 1024).toFixed(1);
        el('memoryIndicator').textContent = '💾 Memory: ' + memMB + 'MB / ' + totalMB + 'MB';
      }
    } catch (e) {
      // UI update failed - non-critical
    }
  }

  async function waitWhilePaused() {
    while (window.linkedInScrollState?.isPaused && !window.linkedInScrollState?.shouldStop) {
      await new Promise(r => setTimeout(r, 300));
    }
  }

  async function saveNewPostsToStorage() {
    if (newPostsBuffer.length === 0) return;

    return new Promise((resolve) => {
      chrome.storage.local.get(['linkedinPosts'], (result) => {
        const existing = result.linkedinPosts || [];
        const merged = [...existing, ...newPostsBuffer];

        chrome.storage.local.set({
          linkedinPosts: merged,
          lastExtraction: new Date().toISOString()
        }, () => {
          console.log('💾 Appended ' + newPostsBuffer.length + ' posts. Total: ' + merged.length);
          totalPostsInStorage = merged.length;
          newPostsBuffer = [];
          resolve();
        });
      });
    });
  }

  async function performHardRefresh() {
    console.log('🔄 Starting HARD refresh to clear memory...');
    refreshCount++;

    const memBefore = performance.memory ?
      (performance.memory.usedJSHeapSize / 1024 / 1024).toFixed(2) : null;

    const indicator = document.getElementById('refreshIndicator');
    if (indicator) {
      indicator.classList.add('show');
      indicator.textContent = '🔄 Saving & reloading page...';
    }

    // Save all pending posts
    await saveNewPostsToStorage();

    // Set flags for auto-resume
    await new Promise(resolve => {
      chrome.storage.local.set({
        autoExtractActive: true,
        hardRefreshCount: refreshCount,
        lastMemoryBeforeRefresh: memBefore
      }, resolve);
    });

    console.log('💾 Data saved. Reloading page to clear memory...');
    console.log('📊 Memory before reload: ' + memBefore + 'MB');

    updateUI('🔄 Reloading page...', totalPostsInStorage, 0, scrollAttempts, refreshCount);

    await new Promise(r => setTimeout(r, 500));

    // HARD REFRESH
    window.location.reload();
  }



  function showCompletionUI(finalTotal, scrollAttempts, refreshCount, reason) {
    updateUI('✅ ' + reason, finalTotal, 0, scrollAttempts, refreshCount);
    chrome.storage.local.set({ autoExtractActive: false, hardRefreshCount: 0 });

    setTimeout(() => {
      const ctrl = document.getElementById('linkedin-scroll-controls');
      if (ctrl) {
        const status = ctrl.querySelector('.scroll-status');
        if (status) {
          status.textContent = '✅ Done! ' + finalTotal + ' posts';
          status.style.background = '#c8e6c9';
          status.style.color = '#2e7d32';
        }
      }
      const exportBtn = document.getElementById('linkedin-export-btn');
      if (exportBtn) exportBtn.style.display = '';
    }, 1000);
  }

  // =====================================================
  // MAIN EXTRACTION LOOP
  // =====================================================

  console.log('🚀 Starting auto-scroll extraction...');
  console.log('📊 Starting with ' + totalPostsInStorage + ' existing posts');

  if (isResumingAfterRefresh) {
    console.log('🔄 Resuming after hard refresh - will scroll through duplicates first');
  }

  updateUI('🔄 Starting...', totalPostsInStorage, 0, 0, refreshCount);

  while (true) {
    // Check for user stop
    if (window.linkedInScrollState?.shouldStop) {
      await saveNewPostsToStorage();
      const finalTotal = totalPostsInStorage + newPostsBuffer.length;
      updateUI('⏹️ Stopped', finalTotal, 0, scrollAttempts, refreshCount);
      chrome.storage.local.set({
        autoExtractActive: false,
        userStopped: true,
        hardRefreshCount: 0
      });
      break;
    }

    await waitWhilePaused();
    scrollAttempts++;

    // Find post elements
    const postSelectors = ['li.reusable-search__result-container', '.entity-result', 'ul[role="list"] > li'];
    let postElements = [];
    for (const sel of postSelectors) {
      postElements = document.querySelectorAll(sel);
      if (postElements.length > 0) break;
    }

    // Extract posts
    let newThisRound = 0;
    postElements.forEach((postElement) => {
      try {
        const data = extractPostFromElement(postElement);

        if (data.author || data.postText) {
          const key = (data.postUrl || '') + '|' + (data.author || '') + '|' + (data.postText || '').substring(0, 100);
          if (!seenKeys.has(key)) {
            seenKeys.add(key);
            newPostsBuffer.push(data);
            newThisRound++;
            totalNew++;
          }
        }
      } catch (error) {
        console.error('Error extracting post:', error);
      }
    });

    // Check for emergency memory refresh
    let needsEmergencyRefresh = false;
    if (performance.memory) {
      const currentMemoryMB = performance.memory.usedJSHeapSize / 1024 / 1024;
      const scrollsSinceLastEmergency = scrollAttempts - lastEmergencyScroll;

      if (currentMemoryMB > EMERGENCY_MEMORY_MB && scrollsSinceLastEmergency >= EMERGENCY_COOLDOWN_SCROLLS) {
        console.warn('⚠️ EMERGENCY: Memory at ' + currentMemoryMB.toFixed(1) + 'MB');
        needsEmergencyRefresh = true;
        lastEmergencyScroll = scrollAttempts;
      }
    }

    // Decide: emergency refresh, regular cleanup, or just save
    if (needsEmergencyRefresh) {
      updateUI('⚠️ Emergency refresh', totalPostsInStorage + newPostsBuffer.length, newThisRound, scrollAttempts, refreshCount);
      await performHardRefresh();
      return { newCount: totalNew, total: totalPostsInStorage, refreshCount: refreshCount };
    } else if (totalNew - lastCleanupCount >= CLEANUP_EVERY) {
      await performHardRefresh();
      return { newCount: totalNew, total: totalPostsInStorage, refreshCount: refreshCount };
    } else if (totalNew - lastSaveCount >= SAVE_EVERY) {
      await saveNewPostsToStorage();
      lastSaveCount = totalNew;
    }

    // Track page height changes
    const currentHeight = document.body.scrollHeight;
    if (currentHeight === lastHeight) {
      sameHeightCount++;
    } else {
      sameHeightCount = 0;
      lastHeight = currentHeight;
    }

    const currentTotal = totalPostsInStorage + newPostsBuffer.length;
    console.log('Scroll ' + scrollAttempts + ': +' + newThisRound + ' new, total ' + currentTotal);

    // Track new posts found
    if (newThisRound > 0) {
      foundNewPostsAfterRefresh = true;
      newPostsFoundAfterRefresh += newThisRound;
      noNewCount = 0;
    } else {
      noNewCount++;
    }

    // Update UI with appropriate status
    if (isResumingAfterRefresh && !foundNewPostsAfterRefresh) {
      updateUI('🔄 Scrolling past duplicates... (' + scrollAttempts + ')', currentTotal, newThisRound, scrollAttempts, refreshCount);
    } else if (isResumingAfterRefresh && newPostsFoundAfterRefresh < minNewPostsBeforeNormalStop) {
      updateUI('🔄 Finding new posts... (' + newPostsFoundAfterRefresh + ' found)', currentTotal, newThisRound, scrollAttempts, refreshCount);
    } else {
      updateUI('🔄 Scrolling... (' + scrollAttempts + ')', currentTotal, newThisRound, scrollAttempts, refreshCount);
    }

    // STOP CONDITION LOGIC
    let shouldStop = false;
    let stopReason = '';

    if (isResumingAfterRefresh && !foundNewPostsAfterRefresh) {
      // Phase 1: Still scrolling through initial duplicates - only stop if hit max limit
      if (scrollAttempts >= MAX_SCROLLS_TO_FIND_NEW) {
        shouldStop = true;
        stopReason = 'Reached end (no new posts after ' + scrollAttempts + ' scrolls)';
      }
    } else if (isResumingAfterRefresh && newPostsFoundAfterRefresh < minNewPostsBeforeNormalStop) {
      // Phase 2: Found some new posts but not enough - use relaxed stop condition
      if (noNewCount >= maxNoNewAfterRefresh && sameHeightCount >= maxSameHeight) {
        shouldStop = true;
        stopReason = 'Complete (found ' + newPostsFoundAfterRefresh + ' new after refresh)';
      }
    } else {
      // Phase 3: Normal operation - BOTH conditions must be true
      if (noNewCount >= maxNoNew && sameHeightCount >= maxSameHeight) {
        shouldStop = true;
        stopReason = 'Complete';
      }
    }

    if (shouldStop) {
      await saveNewPostsToStorage();
      showCompletionUI(totalPostsInStorage, scrollAttempts, refreshCount, stopReason);
      break;
    }

    // Scroll down
    window.scrollTo(0, document.body.scrollHeight);

    const main = document.querySelector('main');
    if (main) main.scrollTop = main.scrollHeight;

    const scaffoldMain = document.querySelector('.scaffold-layout__main');
    if (scaffoldMain) scaffoldMain.scrollTop = scaffoldMain.scrollHeight;

    // Click "show more" buttons
    const buttons = document.querySelectorAll('button');
    for (const btn of buttons) {
      const text = btn.textContent.toLowerCase();
      if (text.includes('show more') || text.includes('see more')) {
        try { btn.click(); } catch (e) { }
      }
    }

    await new Promise(r => setTimeout(r, 2000));
  }

  // Final save
  await saveNewPostsToStorage();

  // Show export button
  const exportBtn = document.getElementById('linkedin-export-btn');
  if (exportBtn) exportBtn.style.display = '';

  return {
    newCount: totalNew,
    total: totalPostsInStorage,
    refreshCount: refreshCount
  };
}

// =====================================================
// SINGLE EXTRACTION (visible posts only)
// =====================================================
function extractVisiblePosts() {
  return new Promise((resolve) => {
    chrome.storage.local.get(['linkedinPosts'], (result) => {
      const existingPosts = result.linkedinPosts || [];
      const existingKeys = new Set(existingPosts.map(p =>
        (p.postUrl || '') + '|' + (p.author || '') + '|' + (p.postText || '').substring(0, 100)
      ));

      const posts = [];
      const postSelectors = [
        'li.reusable-search__result-container',
        '.entity-result',
        'ul[role="list"] > li'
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
            author: '', authorTitle: '', postText: '', postUrl: '', hashtags: []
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

          if (data.author) {
            data.author = data.author
              .replace(/Status is (offline|online|reachable|busy)/gi, '')
              .replace(/View.*profile/gi, '')
              .replace(/\s+/g, ' ')
              .trim();
          }

          if (data.author || data.postText) {
            posts.push(data);
          }
        } catch (error) {
          console.error('Error extracting post:', error);
        }
      });

      const newPosts = posts.filter(post => {
        const key = (post.postUrl || '') + '|' + (post.author || '') + '|' + (post.postText || '').substring(0, 100);
        return !existingKeys.has(key);
      });

      const allPosts = [...existingPosts, ...newPosts];

      chrome.storage.local.set({
        linkedinPosts: allPosts,
        lastExtraction: new Date().toISOString()
      }, () => {
        console.log('Saved ' + allPosts.length + ' posts (' + newPosts.length + ' new)');
        resolve({
          newCount: newPosts.length,
          duplicateCount: posts.length - newPosts.length,
          total: allPosts.length
        });
      });
    });
  });
}

// Export functions for use by popup.js and background.js
if (typeof window !== 'undefined') {
  window.LinkedInExtractor = {
    cleanup: cleanupAllFloatingControls,
    injectUI: injectFloatingControls,
    run: runExtraction,
    extractVisible: extractVisiblePosts,
    extractPost: extractPostFromElement
  };
}
