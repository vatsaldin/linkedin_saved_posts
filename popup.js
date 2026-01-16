/**
 * LinkedIn Saved Posts Exporter - Popup Script
 * Version: 2.6.0
 * 
 * FIXES APPLIED:
 * 1. Network error handling with try-catch in main loop
 * 2. Storage timeout protection with retry logic
 * 3. LinkedIn rate limiting detection
 * 4. Dynamic DOM wait (replaces fixed 2s)
 * 5. Improved stop condition logic (OR instead of AND)
 * 
 * IMPORTANT: Uses chrome.storage.local for data sharing between popup and content script.
 * IndexedDB cannot be shared between extension popup (chrome-extension:// origin) and 
 * content scripts (linkedin.com origin).
 */

let extractedPosts = [];
let isExtracting = false;

// Initialize and load data on popup open
async function initializePopup() {
  try {
    // Initialize extension's IndexedDB for local caching
    await postsDB.init();
    
    // Sync from chrome.storage (where content script saves data)
    await syncFromChromeStorage();
    
    // Load posts from extension's IndexedDB
    extractedPosts = await postsDB.getAllPosts();
    const stats = await postsDB.getStats();
    
    updateStats();
    
    if (stats.lastExtraction) {
      document.getElementById('lastExtraction').textContent = 
        new Date(stats.lastExtraction).toLocaleString();
    }
    
    // Load log statistics (non-blocking - don't let failures stop initialization)
    try {
      await updateLogStats();
    } catch (logError) {
      console.warn('Log stats loading failed (non-critical):', logError);
    }
    
    console.log(`Loaded ${extractedPosts.length} posts from cache`);
    
  } catch (error) {
    console.error('Error initializing popup:', error);
    fallbackToChromeStorage();
  }
}

// Sync posts from chrome.storage (content script saves here)
async function syncFromChromeStorage() {
  return new Promise((resolve) => {
    chrome.storage.local.get(['linkedinPosts', 'lastExtraction'], async (result) => {
      if (result.linkedinPosts && result.linkedinPosts.length > 0) {
        console.log(`Found ${result.linkedinPosts.length} posts in chrome.storage`);
        
        // Add to extension's IndexedDB
        const dbResult = await postsDB.addPosts(result.linkedinPosts);
        console.log('Synced to IndexedDB:', dbResult);
        
        if (result.lastExtraction) {
          await postsDB.setMetadata('lastExtraction', result.lastExtraction);
        }
      }
      resolve();
    });
  });
}

// Fallback to chrome.storage if IndexedDB fails
function fallbackToChromeStorage() {
  chrome.storage.local.get(['linkedinPosts', 'lastExtraction'], (result) => {
    extractedPosts = result.linkedinPosts || [];
    updateStats();
    
    if (result.lastExtraction) {
      document.getElementById('lastExtraction').textContent = 
        new Date(result.lastExtraction).toLocaleString();
    }
  });
}

// Check if on correct page
chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
  const tab = tabs[0];
  if (!tab.url.includes('linkedin.com/my-items/saved-posts')) {
    document.getElementById('warning').classList.add('show');
    disableButtons();
  }
});

// Event listeners
document.getElementById('extractBtn').addEventListener('click', extractPosts);
document.getElementById('autoScrollBtn').addEventListener('click', autoScrollAndExtract);
document.getElementById('exportJsonBtn').addEventListener('click', () => exportData('json'));
document.getElementById('exportCsvBtn').addEventListener('click', () => exportData('csv'));
document.getElementById('exportMdBtn').addEventListener('click', () => exportData('md'));
document.getElementById('clearBtn').addEventListener('click', clearData);
document.getElementById('viewLogsBtn').addEventListener('click', toggleLogsPanel);
document.getElementById('exportLogsBtn').addEventListener('click', exportLogs);
document.getElementById('clearLogsBtn').addEventListener('click', clearLogs);

// Tab filtering for logs
document.querySelectorAll('.tab').forEach(tab => {
  tab.addEventListener('click', (e) => {
    document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
    e.target.classList.add('active');
    loadLogs(e.target.dataset.filter);
  });
});

// Initialize on load
initializePopup();

function disableButtons() {
  document.querySelectorAll('.button').forEach(btn => {
    if (btn.id !== 'clearBtn' && btn.id !== 'exportJsonBtn' && 
        btn.id !== 'exportCsvBtn' && btn.id !== 'exportMdBtn') {
      btn.disabled = true;
    }
  });
}

function showStatus(message, type) {
  const status = document.getElementById('status');
  status.textContent = message;
  status.className = `status ${type} show`;
}

function showProgress(show) {
  const progress = document.getElementById('progress');
  progress.classList.toggle('show', show);
}

function updateStats() {
  document.getElementById('postCount').textContent = extractedPosts.length;
}

// Refresh stats from chrome.storage and IndexedDB
async function refreshStats() {
  try {
    await syncFromChromeStorage();
    extractedPosts = await postsDB.getAllPosts();
    const stats = await postsDB.getStats();
    
    document.getElementById('postCount').textContent = stats.totalPosts;
    
    if (stats.lastExtraction) {
      document.getElementById('lastExtraction').textContent = 
        new Date(stats.lastExtraction).toLocaleString();
    }
    
    console.log(`Stats refreshed: ${stats.totalPosts} posts`);
  } catch (error) {
    console.error('Error refreshing stats:', error);
  }
}

async function extractPosts() {
  showStatus('Extracting posts from page...', 'info');
  showProgress(true);
  
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    
    const results = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: extractAndSavePosts
    });
    
    showProgress(false);
    
    if (results && results[0] && results[0].result) {
      const result = results[0].result;
      console.log('Extraction result:', result);
      
      // Sync and refresh stats
      await refreshStats();
      
      showStatus(`✅ Extracted ${result.newCount} new posts! (${result.duplicateCount} duplicates) Total: ${extractedPosts.length}`, 'success');
    } else {
      showStatus('❌ No posts found. Make sure you\'re on the saved posts page.', 'error');
    }
  } catch (error) {
    showProgress(false);
    console.error('Extraction error:', error);
    showStatus('❌ Error: ' + error.message, 'error');
  }
}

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
    
    // Set flag that we're in auto-extract mode (for auto-resume after reload)
    // Do this FIRST before any potentially failing operations
    await chrome.storage.local.set({ 
      autoExtractActive: true,
      autoExtractTabId: tab.id 
    });
    
    // Try to log (non-blocking - don't let logging failures stop extraction)
    try {
      await postsDB.startNewSession();
      await postsDB.logInfo('Auto-scroll extraction started', { tabId: tab.id, url: tab.url });
    } catch (logError) {
      console.warn('Logging failed (non-critical):', logError);
    }
    
    // Inject floating controls first
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: injectFloatingControls
    });
    
    // Run auto-scroll extraction
    const results = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: autoScrollAndExtractAll
    });
    
    isExtracting = false;
    showProgress(false);
    
    // Clear auto-extract flag on successful completion
    await chrome.storage.local.set({ autoExtractActive: false });
    
    // Sync and refresh stats
    await refreshStats();
    
    if (results && results[0] && results[0].result) {
      const result = results[0].result;
      
      // Log extraction result (non-blocking)
      try {
        await postsDB.logExtraction('Extraction completed', {
          newPosts: result.newCount,
          totalPosts: result.total
        });
      } catch (logError) {
        console.warn('Logging failed (non-critical):', logError);
      }
      
      showStatus(`✅ Done! ${result.newCount} new posts. Total: ${extractedPosts.length}`, 'success');
    } else {
      showStatus(`✅ Done! Total: ${extractedPosts.length} posts`, 'success');
    }
  } catch (error) {
    isExtracting = false;
    showProgress(false);
    
    // Always try to sync - data may have been saved before crash
    await refreshStats();
    
    console.error('Auto-scroll error:', error);
    
    // Handle page crash - trigger auto-reload
    if (error.message.includes('Frame with ID') || 
        error.message.includes('removed') ||
        error.message.includes('No frame') ||
        error.message.includes('target closed') ||
        error.message.includes('Receiving end does not exist')) {
      
      // Log the crash (non-blocking)
      try {
        await postsDB.logCrash('Page crashed during extraction', {
          errorMessage: error.message,
          postCount: extractedPosts.length
        });
      } catch (logError) {
        console.warn('Crash logging failed (non-critical):', logError);
      }
      
      showStatus(`🔄 Page crashed. Reloading to continue... (${extractedPosts.length} saved)`, 'info');
      
      // Auto-reload the tab
      try {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (tab && tab.url.includes('linkedin.com/my-items/saved-posts')) {
          // Keep auto-extract flag active for resume
          await chrome.storage.local.set({ autoExtractActive: true });
          
          // Log the auto-reload (non-blocking)
          try {
            await postsDB.logReload('Auto-reload after crash', {
              postsSaved: extractedPosts.length
            });
          } catch (logError) {
            console.warn('Reload logging failed (non-critical):', logError);
          }
          
          chrome.tabs.reload(tab.id);
        }
      } catch (reloadError) {
        try {
          await postsDB.logError('Failed to auto-reload', reloadError);
        } catch (logError) {
          console.warn('Error logging failed (non-critical):', logError);
        }
        console.error('Could not auto-reload:', reloadError);
        showStatus(`⚠️ ${extractedPosts.length} posts saved. Please reload page manually.`, 'info');
      }
    } else {
      // Log other errors (non-blocking)
      try {
        await postsDB.logError('Extraction error', error);
      } catch (logError) {
        console.warn('Error logging failed (non-critical):', logError);
      }
      showStatus('❌ Error: ' + error.message, 'error');
    }
  }
}

// Check if we should auto-resume extraction after page load
async function checkAutoResume() {
  try {
    const result = await chrome.storage.local.get(['autoExtractActive', 'linkedinPosts']);
    
    if (result.autoExtractActive) {
      const postCount = (result.linkedinPosts || []).length;
      console.log(`Auto-resume: Found ${postCount} posts, continuing extraction...`);
      
      // Small delay to let page fully load
      showStatus(`🔄 Resuming extraction... (${postCount} posts saved)`, 'info');
      
      setTimeout(() => {
        autoScrollAndExtract();
      }, 2000);
    }
  } catch (error) {
    console.error('Auto-resume check failed:', error);
  }
}

// Call auto-resume check on popup load
checkAutoResume();

// =====================================================
// URL EXTRACTION FUNCTIONS
// =====================================================

function extractUrlsFromText(text) {
  if (!text || typeof text !== 'string') return [];
  const urlPattern = /(?:https?:\/\/|www\.)[^\s<>"')\]]+/gi;
  const matches = text.match(urlPattern) || [];
  return [...new Set(matches.map(url => url.replace(/[.,;:!?)}\]]+$/, '')))];
}

function enrichPostsWithUrls(posts) {
  return posts.map(post => ({
    ...post,
    extractedUrls: extractUrlsFromText(post.postText)
  }));
}

// =====================================================
// EXPORT FUNCTIONS
// =====================================================

function exportData(format) {
  if (extractedPosts.length === 0) {
    showStatus('⚠️ No posts to export', 'error');
    return;
  }

  let content, mimeType, filename;
  const timestamp = new Date().toISOString().split('T')[0];

  switch(format) {
    case 'json':
      const enrichedPostsJson = enrichPostsWithUrls(extractedPosts);
      content = JSON.stringify(enrichedPostsJson, null, 2);
      mimeType = 'application/json';
      filename = `linkedin_saved_posts_${timestamp}.json`;
      break;
    
    case 'csv':
      content = convertToCSV(extractedPosts);
      mimeType = 'text/csv';
      filename = `linkedin_saved_posts_${timestamp}.csv`;
      break;
    
    case 'md':
      content = convertToMarkdown(extractedPosts);
      mimeType = 'text/markdown';
      filename = `linkedin_saved_posts_${timestamp}.md`;
      break;
  }

  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);

  showStatus(`✅ Exported ${extractedPosts.length} posts as ${format.toUpperCase()}`, 'success');
}

function convertToCSV(posts) {
  const enrichedPosts = enrichPostsWithUrls(posts);
  
  const headers = ['Author', 'Author Title', 'Author URL', 'Post Text', 'Post URL', 'Timestamp', 'Likes', 'Comments', 'Reposts', 'Hashtags', 'Image URLs', 'Extracted URLs', 'Extracted Date'];
  
  const escape = (str) => {
    if (str === null || str === undefined) return '';
    return `"${String(str).replace(/"/g, '""')}"`;
  };

  const rows = enrichedPosts.map(post => [
    escape(post.author),
    escape(post.authorTitle),
    escape(post.authorUrl),
    escape(post.postText),
    escape(post.postUrl),
    escape(post.timestamp),
    escape(post.likes),
    escape(post.comments),
    escape(post.reposts),
    escape(post.hashtags ? post.hashtags.join(', ') : ''),
    escape(post.imageUrls ? post.imageUrls.join(', ') : ''),
    escape(post.extractedUrls ? post.extractedUrls.join(', ') : ''),
    escape(new Date(post.extractedAt).toLocaleString())
  ].join(','));

  return [headers.join(','), ...rows].join('\n');
}

function convertToMarkdown(posts) {
  const enrichedPosts = enrichPostsWithUrls(posts);
  
  let md = `# LinkedIn Saved Posts Export\n\n`;
  md += `**Exported:** ${new Date().toLocaleString()}\n`;
  md += `**Total Posts:** ${posts.length}\n\n`;
  md += `---\n\n`;

  enrichedPosts.forEach((post, index) => {
    md += `## Post ${index + 1}\n\n`;
    md += `**Author:** [${post.author || 'Unknown'}](${post.authorUrl || '#'})\n\n`;
    if (post.authorTitle) md += `**Title:** ${post.authorTitle}\n\n`;
    if (post.timestamp) md += `**Posted:** ${post.timestamp}\n\n`;
    if (post.postUrl) md += `**Link:** ${post.postUrl}\n\n`;
    
    md += `### Content\n\n`;
    md += `${post.postText || 'No content'}\n\n`;
    
    if (post.hashtags && post.hashtags.length > 0) {
      md += `**Hashtags:** ${post.hashtags.join(' ')}\n\n`;
    }
    
    if (post.extractedUrls && post.extractedUrls.length > 0) {
      md += `**Extracted URLs:**\n`;
      post.extractedUrls.forEach(url => {
        md += `- ${url}\n`;
      });
      md += `\n`;
    }
    
    if (post.likes || post.comments || post.reposts) {
      md += `**Engagement:** `;
      if (post.likes) md += `👍 ${post.likes} `;
      if (post.comments) md += `💬 ${post.comments} `;
      if (post.reposts) md += `🔄 ${post.reposts}`;
      md += `\n\n`;
    }
    
    if (post.imageUrls && post.imageUrls.length > 0) {
      md += `**Images:**\n`;
      post.imageUrls.forEach(url => {
        md += `- ![Image](${url})\n`;
      });
      md += `\n`;
    }
    
    md += `---\n\n`;
  });

  return md;
}

async function clearData() {
  const count = extractedPosts.length;
  if (confirm(`Are you sure you want to clear all ${count} saved posts?`)) {
    try {
      await postsDB.clearAllPosts();
      chrome.storage.local.set({ linkedinPosts: [], lastExtraction: null });
      
      extractedPosts = [];
      updateStats();
      document.getElementById('lastExtraction').textContent = 'Never';
      showStatus('✅ All data cleared', 'success');
    } catch (error) {
      console.error('Error clearing data:', error);
      showStatus('❌ Error clearing data: ' + error.message, 'error');
    }
  }
}

// =====================================================
// FLOATING CONTROLS - INJECTED INTO LINKEDIN PAGE
// =====================================================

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
      <div id="scrollStatus" class="scroll-status">🔄 Starting...</div>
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

// =====================================================
// EXTRACT AND SAVE TO CHROME.STORAGE (SINGLE EXTRACT)
// =====================================================

function extractAndSavePosts() {
  return new Promise((resolve) => {
    // Get existing posts from chrome.storage
    chrome.storage.local.get(['linkedinPosts'], (result) => {
      const existingPosts = result.linkedinPosts || [];
      const existingKeys = new Set(existingPosts.map(p => 
        `${p.postUrl || ''}|${p.author || ''}|${(p.postText || '').substring(0, 100)}`
      ));
      
      // Extract posts from page
      const posts = [];
      const postSelectors = [
        'li.reusable-search__result-container', 
        '.entity-result', 
        'ul[role="list"] > li'
      ];
      
      let postElements = [];
      for (const selector of postSelectors) {
        postElements = document.querySelectorAll(selector);
        if (postElements.length > 0) {
          console.log(`Found ${postElements.length} posts using: ${selector}`);
          break;
        }
      }

      postElements.forEach((postElement) => {
        try {
          const data = {
            extractedAt: new Date().toISOString(),
            author: '',
            authorTitle: '',
            authorUrl: '',
            postText: '',
            postUrl: '',
            timestamp: '',
            likes: '',
            comments: '',
            reposts: '',
            hashtags: [],
            imageUrls: [],
            mediaType: 'text'
          };

          // Author info from content-actor
          const contentActorElement = postElement.querySelector('.entity-result__content-actor');
          if (contentActorElement) {
            const actorText = contentActorElement.textContent.trim();
            const parts = actorText.split(/[•·|]/);
            data.author = parts[0]?.trim() || '';
            data.authorTitle = parts.slice(1).join(' ').trim();
          }

          // Fallback author extraction
          if (!data.author) {
            const authorElement = postElement.querySelector('.entity-result__title-text a, .update-components-actor__name');
            if (authorElement) {
              data.author = authorElement.textContent.trim();
              data.authorUrl = authorElement.href?.split('?')[0];
            }
          }

          // Author URL
          const authorLink = postElement.querySelector('a[href*="/in/"]');
          if (authorLink && !data.authorUrl) {
            data.authorUrl = authorLink.href.split('?')[0];
          }

          // Post text
          const contentSummary = postElement.querySelector('.entity-result__content-summary, .update-components-text, p.entity-result__content-summary');
          if (contentSummary) {
            const textParagraph = contentSummary.querySelector('p, span');
            data.postText = textParagraph ? textParagraph.textContent.trim() : contentSummary.textContent.trim();
          }

          // Post URL
          const postLink = postElement.querySelector('a[href*="/feed/update/"]') || 
                          postElement.querySelector('a[href*="/posts/"]');
          if (postLink) data.postUrl = postLink.href.split('?')[0];

          // Hashtags
          const hashtagElements = postElement.querySelectorAll('a[href*="/feed/hashtag/"]');
          hashtagElements.forEach(tag => {
            const hashtag = tag.textContent.trim();
            if (hashtag && !data.hashtags.includes(hashtag)) data.hashtags.push(hashtag);
          });

          // Clean author name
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
      
      // Filter duplicates
      const newPosts = posts.filter(post => {
        const key = `${post.postUrl || ''}|${post.author || ''}|${(post.postText || '').substring(0, 100)}`;
        return !existingKeys.has(key);
      });
      
      // Merge and save to chrome.storage
      const allPosts = [...existingPosts, ...newPosts];
      
      chrome.storage.local.set({ 
        linkedinPosts: allPosts,
        lastExtraction: new Date().toISOString()
      }, () => {
        console.log(`Saved ${allPosts.length} posts (${newPosts.length} new)`);
        resolve({
          newCount: newPosts.length,
          duplicateCount: posts.length - newPosts.length,
          total: allPosts.length
        });
      });
    });
  });
}

// =====================================================
// AUTO-SCROLL AND SAVE TO CHROME.STORAGE (WITH ALL FIXES)
// =====================================================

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
    
    // STOP if: page height hasn't changed for many scrolls
    if (sameHeightCount >= maxSameHeight) {
      return { shouldStop: true, reason: `Page height unchanged for ${sameHeightCount} scrolls` };
    }
    
    // STOP if: no new posts found for many scrolls
    if (noNewCount >= maxNoNew) {
      return { shouldStop: true, reason: `No new posts for ${noNewCount} scrolls` };
    }
    
    // STOP if: LinkedIn's "end of results" indicator is visible
    const endIndicator = document.querySelector('.search-results__no-results, .artdeco-empty-state__headline');
    if (endIndicator && endIndicator.offsetParent !== null) {
      const text = endIndicator.textContent.toLowerCase();
      if (text.includes('no more') || text.includes('end of') || text.includes("that's all")) {
        return { shouldStop: true, reason: 'LinkedIn end-of-results indicator found' };
      }
    }
    
    // STOP if: hit maximum scroll attempts
    if (scrollAttempts >= maxScrollAttempts) {
      return { shouldStop: true, reason: `Reached maximum ${maxScrollAttempts} scroll attempts` };
    }
    
    // STOP if: DOM has been empty for multiple consecutive checks
    if (consecutiveEmptyDOMs >= 5) {
      return { shouldStop: true, reason: 'DOM appears empty for multiple checks' };
    }
    
    // COMBINED condition: stop if EITHER height OR posts are stuck (FIX: was AND before)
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
  
  console.log('Starting auto-scroll extraction...');
  console.log(`Starting with ${allPosts.length} existing posts`);
  updateUI('🔄 Starting...', allPosts.length, 0, 0);
  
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
        status.textContent = `✅ Saved ${totalNew} new posts!`;
        status.style.background = '#e8f5e9';
        status.style.color = '#2e7d32';
      }
      setTimeout(() => ctrl.remove(), 5000);
    }
  }, 500);
  
  console.log(`Complete. Total: ${allPosts.length}, New: ${totalNew}`);
  
  return {
    newCount: totalNew,
    total: allPosts.length,
    scrollAttempts: scrollAttempts
  };
}

// =====================================================
// LOG PANEL FUNCTIONS
// =====================================================

async function toggleLogsPanel() {
  const panel = document.getElementById('logsPanel');
  const isVisible = panel.style.display === 'block';
  
  if (isVisible) {
    panel.style.display = 'none';
  } else {
    panel.style.display = 'block';
    await loadLogs('all');
  }
}

async function loadLogs(filter = 'all') {
  try {
    const logs = await postsDB.getLogs(100, filter === 'all' ? null : filter);
    const container = document.getElementById('logsContainer');
    
    if (!logs || logs.length === 0) {
      container.innerHTML = '<div class="no-logs">No logs found</div>';
      return;
    }
    
    container.innerHTML = logs.map(log => `
      <div class="log-entry ${log.type}">
        <span class="log-time">${new Date(log.timestamp).toLocaleString()}</span>
        <span class="log-type">${log.type}</span>
        <div class="log-message">${log.message}</div>
        ${log.data ? `<div class="log-data">${JSON.stringify(log.data)}</div>` : ''}
      </div>
    `).join('');
  } catch (error) {
    console.error('Error loading logs:', error);
  }
}

async function updateLogStats() {
  try {
    const stats = await postsDB.getLogStats();
    // Update UI with log stats if needed
  } catch (error) {
    console.warn('Could not load log stats:', error);
  }
}

async function exportLogs() {
  try {
    const logs = await postsDB.getLogs(1000);
    const content = JSON.stringify(logs, null, 2);
    const blob = new Blob([content], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `linkedin_extraction_logs_${new Date().toISOString().split('T')[0]}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showStatus('✅ Logs exported', 'success');
  } catch (error) {
    console.error('Error exporting logs:', error);
    showStatus('❌ Error exporting logs', 'error');
  }
}

async function clearLogs() {
  if (confirm('Clear all extraction logs?')) {
    try {
      await postsDB.clearLogs();
      await loadLogs('all');
      showStatus('✅ Logs cleared', 'success');
    } catch (error) {
      console.error('Error clearing logs:', error);
      showStatus('❌ Error clearing logs', 'error');
    }
  }
}
