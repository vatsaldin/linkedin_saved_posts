/**
 * LinkedIn Saved Posts Exporter - Background Service Worker
 * Version: 2.5.0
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
        flex: 1; padding: 10px; border: none; border-radius: 6px;
        font-size: 12px; font-weight: 600; cursor: pointer; transition: all 0.2s;
      }
      .scroll-btn:hover { transform: translateY(-1px); box-shadow: 0 2px 8px rgba(0,0,0,0.15); }
      .scroll-btn.pause { background: #ff9800; color: white; }
      .scroll-btn.resume { background: #4caf50; color: white; }
      .scroll-btn.stop { background: #f44336; color: white; }
      .scroll-btn:disabled { opacity: 0.5; cursor: not-allowed; }
      .scroll-progress { height: 4px; background: #e0e0e0; border-radius: 2px; margin-top: 12px; overflow: hidden; }
      .scroll-progress-bar { height: 100%; background: linear-gradient(90deg, #0077b5, #00a0dc); width: 0%; transition: width 0.3s; }
    </style>
    <div class="scroll-controls-container">
      <div class="scroll-status" id="scrollStatus">🔄 Auto-resuming...</div>
      <div class="scroll-stats">
        <div class="scroll-stat">
          <div class="scroll-stat-value" id="scrollPostCount">0</div>
          <div class="scroll-stat-label">Posts Found</div>
        </div>
        <div class="scroll-stat">
          <div class="scroll-stat-value" id="scrollNewCount">0</div>
          <div class="scroll-stat-label">New This Scroll</div>
        </div>
        <div class="scroll-stat">
          <div class="scroll-stat-value" id="scrollAttempts">0</div>
          <div class="scroll-stat-label">Scrolls</div>
        </div>
      </div>
      <div class="scroll-buttons">
        <button class="scroll-btn pause" id="scrollPauseBtn">⏸️ Pause</button>
        <button class="scroll-btn stop" id="scrollStopBtn">⏹️ Stop</button>
      </div>
      <div class="scroll-progress">
        <div class="scroll-progress-bar" id="scrollProgressBar"></div>
      </div>
    </div>
  `;
  
  document.body.appendChild(controls);
  
  window.linkedInScrollState = { isPaused: false, shouldStop: false };
  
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

// Main extraction function - injected into LinkedIn page
async function autoScrollAndExtractAll() {
  const existingPosts = await new Promise((resolve) => {
    chrome.storage.local.get(['linkedinPosts'], (result) => {
      resolve(result.linkedinPosts || []);
    });
  });
  
  const seenKeys = new Set(existingPosts.map(p => 
    `${p.postUrl || ''}|${p.author || ''}|${(p.postText || '').substring(0, 100)}`
  ));
  const allPosts = [...existingPosts];
  
  let totalNew = 0;
  let scrollAttempts = 0;
  let noNewCount = 0;
  let lastHeight = 0;
  const maxNoNew = 5;
  const reloadEvery = 75;
  
  function updateUI(status, total, newThisScroll, attempts) {
    const el = id => document.getElementById(id);
    if (el('scrollStatus')) el('scrollStatus').textContent = status;
    if (el('scrollPostCount')) el('scrollPostCount').textContent = total;
    if (el('scrollNewCount')) el('scrollNewCount').textContent = newThisScroll;
    if (el('scrollAttempts')) el('scrollAttempts').textContent = attempts;
    if (el('scrollProgressBar')) el('scrollProgressBar').style.width = '100%';
  }
  
  async function waitWhilePaused() {
    while (window.linkedInScrollState?.isPaused && !window.linkedInScrollState?.shouldStop) {
      await new Promise(r => setTimeout(r, 300));
    }
  }
  
  function saveToChromeStorage() {
    return new Promise((resolve) => {
      chrome.storage.local.set({ 
        linkedinPosts: allPosts,
        lastExtraction: new Date().toISOString()
      }, resolve);
    });
  }
  
  function extractPostFromElement(postElement) {
    const data = {
      extractedAt: new Date().toISOString(),
      author: '', authorTitle: '', authorUrl: '', postText: '', postUrl: '',
      timestamp: '', likes: '', comments: '', reposts: '', hashtags: [], imageUrls: []
    };

    const contentActorElement = postElement.querySelector('.entity-result__content-actor');
    if (contentActorElement) {
      const actorText = contentActorElement.textContent.trim();
      if (actorText) {
        const parts = actorText.split(/[•·|]/);
        if (parts.length >= 1) data.author = parts[0].trim();
        if (parts.length >= 2) data.authorTitle = parts.slice(1).join(' ').trim();
      }
      const actorLink = contentActorElement.querySelector('a[href*="/in/"], a[href*="/company/"]');
      if (actorLink) data.authorUrl = actorLink.href;
    }
    
    if (!data.author) {
      const titleTextContainer = postElement.querySelector('.entity-result__title-text');
      if (titleTextContainer) {
        const authorLink = titleTextContainer.querySelector('a');
        if (authorLink) {
          data.authorUrl = authorLink.href;
          const authorNameSpan = authorLink.querySelector('span[aria-hidden="true"]');
          if (authorNameSpan) data.author = authorNameSpan.textContent.trim();
        }
      }
    }

    if (!data.authorTitle) {
      const subtitleEl = postElement.querySelector('.entity-result__primary-subtitle');
      if (subtitleEl) data.authorTitle = subtitleEl.textContent.trim();
    }

    const contentSummary = postElement.querySelector('.entity-result__content-summary');
    if (contentSummary) {
      const textParagraph = contentSummary.querySelector('p');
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
  updateUI('🔄 Resuming...', allPosts.length, 0, 0);
  
  while (true) {
    if (window.linkedInScrollState?.shouldStop) {
      updateUI(`⏹️ Stopped`, allPosts.length, 0, scrollAttempts);
      chrome.storage.local.set({ autoExtractActive: false });
      break;
    }
    
    await waitWhilePaused();
    scrollAttempts++;
    
    // Proactive reload every N scrolls
    if (scrollAttempts > 0 && scrollAttempts % reloadEvery === 0) {
      await saveToChromeStorage();
      updateUI(`🔄 Reloading...`, allPosts.length, 0, scrollAttempts);
      // Keep flag active and reload
      window.location.reload();
      return;
    }
    
    const postSelectors = ['li.reusable-search__result-container', '.entity-result', 'ul[role="list"] > li'];
    let postElements = [];
    for (const sel of postSelectors) {
      postElements = document.querySelectorAll(sel);
      if (postElements.length > 0) break;
    }
    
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
      } catch (error) {
        console.error('Error:', error);
      }
    });
    
    await saveToChromeStorage();
    
    console.log(`Scroll ${scrollAttempts}: +${newThisRound} new, total ${allPosts.length}`);
    updateUI(`🔄 Scrolling... (${scrollAttempts})`, allPosts.length, newThisRound, scrollAttempts);
    
    if (newThisRound === 0) noNewCount++;
    else noNewCount = 0;
    
    if (noNewCount >= maxNoNew) {
      updateUI('✅ Complete!', allPosts.length, 0, scrollAttempts);
      chrome.storage.local.set({ autoExtractActive: false });
      
      // Show completion message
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
      break;
    }
    
    window.scrollTo(0, document.body.scrollHeight);
    const main = document.querySelector('main');
    if (main) main.scrollTop = main.scrollHeight;
    
    for (const btn of document.querySelectorAll('button')) {
      const text = btn.textContent.toLowerCase();
      if ((text.includes('show more') || text.includes('load more')) && !btn.disabled) {
        btn.click();
        break;
      }
    }
    
    await new Promise(r => setTimeout(r, 2000));
    
    if (scrollAttempts % 20 === 0) {
      updateUI(`🔄 Brief pause... (${scrollAttempts})`, allPosts.length, 0, scrollAttempts);
      await new Promise(r => setTimeout(r, 2000));
    }
    
    const currentHeight = document.body.scrollHeight;
    if (currentHeight === lastHeight) {
      window.scrollBy(0, -500);
      await new Promise(r => setTimeout(r, 500));
      window.scrollTo(0, document.body.scrollHeight);
      await new Promise(r => setTimeout(r, 1000));
    }
    lastHeight = currentHeight;
  }
}

console.log('LinkedIn Saved Posts Exporter background service worker loaded');
