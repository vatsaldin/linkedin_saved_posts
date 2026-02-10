// Refactored for memory efficiency - using Background Service Worker
let sessionNewCount = 0;
let isExtracting = false;
let sessionSeenUrls = new Set();



// Inject styles inline
function injectStyles() {
  if (document.getElementById('linkedin-export-styles')) return;

  const style = document.createElement('style');
  style.id = 'linkedin-export-styles';
  style.textContent = `
    #linkedin-export-btn {
      position: fixed;
      top: 100px;
      right: 20px;
      z-index: 999999;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Arial, sans-serif;
    }

    /* FIX: Hide this button when popup extraction controls are visible */
    #linkedin-export-btn.hidden-during-extraction {
      display: none !important;
    }

    .export-btn-container {
      background: white;
      border-radius: 12px;
      box-shadow: 0 4px 20px rgba(0, 0, 0, 0.15);
      overflow: hidden;
    }
    
    .export-main-btn {
      background: linear-gradient(135deg, #0077b5 0%, #00a0dc 100%);
      color: white;
      border: none;
      padding: 14px 20px;
      font-size: 14px;
      font-weight: 600;
      cursor: pointer;
      display: flex;
      align-items: center;
      gap: 10px;
      width: 100%;
      transition: all 0.3s;
    }
    
    .export-main-btn:hover {
      background: linear-gradient(135deg, #006399 0%, #0077b5 100%);
      transform: translateY(-1px);
    }
    
    .export-menu {
      background: white;
      padding: 10px;
      min-width: 260px;
      max-width: 300px;
    }
    
    .menu-btn {
      width: 100%;
      padding: 12px 16px;
      margin-bottom: 6px;
      border: none;
      background: #f3f6f8;
      color: #333;
      font-size: 13px;
      font-weight: 500;
      cursor: pointer;
      border-radius: 8px;
      text-align: left;
      transition: all 0.2s;
    }
    
    .menu-btn:hover {
      background: #e8eef2;
      transform: translateX(2px);
    }
    
    .menu-btn.danger {
      background: #fee;
      color: #c00;
    }
    
    .menu-btn.danger:hover {
      background: #fdd;
    }
    
    .divider {
      height: 1px;
      background: #e0e0e0;
      margin: 8px 0;
    }
    
    .export-status {
      padding: 10px;
      margin-bottom: 10px;
      border-radius: 6px;
      font-size: 12px;
      text-align: center;
      font-weight: 500;
      display: none;
    }
    
    .export-status.info {
      background: #e3f2fd;
      color: #1976d2;
    }
    
    .export-status.success {
      background: #e8f5e9;
      color: #2e7d32;
    }
    
    .export-status.warning {
      background: #fff3e0;
      color: #f57c00;
    }
    
    .export-status.error {
      background: #ffebee;
      color: #c62828;
    }
    
    #postCount {
      background: #0077b5;
      color: white;
      padding: 2px 8px;
      border-radius: 10px;
      font-size: 11px;
      font-weight: 700;
    }
  `;
  document.head.appendChild(style);
}

// FIX: Check if popup extraction is running
function isPopupExtractionRunning() {
  // Check if the popup's floating controls exist
  return document.getElementById('linkedin-scroll-controls') !== null;
}

// Create the floating export button
function createExportButton() {
  // FIX: Don't create if already exists
  if (document.getElementById('linkedin-export-btn')) return;

  // FIX: Don't create if popup extraction is running
  if (isPopupExtractionRunning()) {
    console.log('Popup extraction running, not creating content.js export button');
    return;
  }

  const button = document.createElement('div');
  button.id = 'linkedin-export-btn';
  button.innerHTML = `
    <div class="export-btn-container">
      <button class="export-main-btn" id="exportMainBtn">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
          <polyline points="7 10 12 15 17 10"></polyline>
          <line x1="12" y1="15" x2="12" y2="3"></line>
        </svg>
        <span>Export Posts</span>
      </button>
      <div class="export-menu" id="exportMenu" style="display: none;">
        <div class="export-status" id="exportStatus"></div>
        <button class="menu-btn" id="extractBtn">
          📊 Extract Posts (<span id="postCount">0</span>)
        </button>
        <button class="menu-btn" id="autoScrollBtn">
          🔄 Auto-scroll & Extract All
        </button>
        <button class="menu-btn" id="extractScrollLoopBtn">
          🔄 Extract & Scroll Loop
        </button>
        <div class="divider"></div>
        <button class="menu-btn" id="exportJsonBtn">💾 Export as JSON</button>
        <button class="menu-btn" id="exportCsvBtn">📊 Export as CSV</button>
        <button class="menu-btn" id="exportMdBtn">📝 Export as Markdown</button>
        <div class="divider"></div>
        <button class="menu-btn danger" id="clearBtn">🗑️ Clear Data</button>
      </div>
    </div>
  `;

  document.body.appendChild(button);

  // Event listeners
  document.getElementById('exportMainBtn').addEventListener('click', toggleMenu);
  document.getElementById('extractBtn').addEventListener('click', extractPosts);
  document.getElementById('extractScrollLoopBtn').addEventListener('click', extractAndScrollLoop);
  document.getElementById('autoScrollBtn').addEventListener('click', autoScrollAndExtract);
  document.getElementById('exportJsonBtn').addEventListener('click', () => exportData('json'));
  document.getElementById('exportCsvBtn').addEventListener('click', () => exportData('csv'));
  document.getElementById('exportMdBtn').addEventListener('click', () => exportData('md'));
  document.getElementById('clearBtn').addEventListener('click', clearData);

  // Load saved posts - REMOVED (using DB in background)
  // We starts with 0 session count
  updatePostCount(0);
}

function toggleMenu() {
  const menu = document.getElementById('exportMenu');
  menu.style.display = menu.style.display === 'none' ? 'block' : 'none';
}

function showStatus(message, type = 'info') {
  const status = document.getElementById('exportStatus');
  if (status) {
    status.textContent = message;
    status.className = `export-status ${type}`;
    status.style.display = 'block';
    setTimeout(() => {
      status.style.display = 'none';
    }, 3000);
  }
}

function updatePostCount(count) {
  const countElement = document.getElementById('postCount');
  if (countElement) {
    countElement.textContent = count || sessionNewCount;
  }
}

function extractPosts() {
  showStatus('Extracting posts...', 'info');

  // Select the <li> elements first to get ALL posts
  let postElements = document.querySelectorAll('ul[role="list"] > li');
  let usedSelector = 'ul[role="list"] > li';
  console.log(`Found ${postElements.length} posts using selector: ${usedSelector}`);

  // Fallback selectors if primary doesn't work
  if (postElements.length === 0) {
    const fallbackSelectors = [
      'li.reusable-search__result-container',
      '.entity-result',
      'a[href*="/feed/update"]',
      '.entity-result__content-container',
      '[data-update-id]'
    ];

    for (const selector of fallbackSelectors) {
      postElements = document.querySelectorAll(selector);
      if (postElements.length > 0) {
        usedSelector = selector;
        console.log(`Found ${postElements.length} posts using fallback selector: ${selector}`);
        break;
      }
    }
  }

  let batch = [];

  postElements.forEach((element, index) => {
    // For link elements, get the parent LI
    let postElement = element;
    if (element.tagName === 'A') {
      postElement = element.closest('li');
    }
    if (!postElement) return;

    const postData = extractPostData(postElement);
    if (postData && postData.postUrl && !sessionSeenUrls.has(postData.postUrl)) {
      sessionSeenUrls.add(postData.postUrl);
      batch.push(postData);
    }
  });

  if (batch.length > 0) {
    chrome.runtime.sendMessage({ action: 'SAVE_BATCH', posts: batch }, (response) => {
      if (response && response.success) {
        sessionNewCount += response.addedCount;
        showStatus(`Saved ${response.addedCount} new posts! Session total: ${sessionNewCount}`, 'success');
        updatePostCount(response.total); // Update with total from DB
      } else {
        showStatus('Error saving posts to background', 'error');
        console.error(response?.error);
      }
    });
  } else {
    showStatus('No new posts found on screen', 'info');
  }
}

function extractPostData(postElement) {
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
      imageUrls: [],
      hashtags: [],
      mentions: []
    };

    // Extract author from entity-result__content-actor
    const contentActorElement = postElement.querySelector('.entity-result__content-actor');
    if (contentActorElement) {
      const actorText = contentActorElement.textContent.trim();
      console.log(`Found content actor text: ${actorText}`);

      // Parse the actor text - typically "Name • Title" or just text
      if (actorText) {
        const parts = actorText.split(/[•·|]/);
        if (parts.length >= 1) {
          data.author = parts[0].trim();
        }
        if (parts.length >= 2) {
          data.authorTitle = parts.slice(1).join(' ').trim();
        }
      }

      // Try to find author URL within the content actor
      const actorLink = contentActorElement.querySelector('a[href*="/in/"], a[href*="/company/"]');
      if (actorLink) {
        data.authorUrl = actorLink.href;
      }
    }

    // Get the content container - find div.linked-area.flex-1 inside
    let contentContainer = postElement;
    const linkedArea = postElement.querySelector('div.linked-area.flex-1');
    if (linkedArea) {
      contentContainer = linkedArea;
    }

    // Fallback author extraction if content-actor didn't work
    if (!data.author) {
      const titleTextContainer = postElement.querySelector('.entity-result__title-text');
      if (titleTextContainer) {
        const authorLink = titleTextContainer.querySelector('a');
        if (authorLink) {
          data.authorUrl = authorLink.href;
          const authorNameSpan = authorLink.querySelector('span[aria-hidden="true"]');
          if (authorNameSpan) {
            data.author = authorNameSpan.textContent.trim();
          } else {
            const firstSpan = authorLink.querySelector('span');
            if (firstSpan) {
              data.author = firstSpan.textContent.trim();
            }
          }
        }
      }
    }

    // If author still not found, try alternative selectors
    if (!data.author) {
      const authorSelectors = [
        'a.app-aware-link[href*="/in/"]',
        'a[href*="/company/"]',
        '.feed-shared-actor__name a',
        'a[href*="/in/"]'
      ];

      let authorLink = null;
      for (const selector of authorSelectors) {
        authorLink = postElement.querySelector(selector);
        if (authorLink) break;
      }

      if (authorLink) {
        data.authorUrl = authorLink.href;
        const authorNameEl = authorLink.querySelector('.entity-result__title-line span') ||
          authorLink.querySelector('.visually-hidden');
        if (authorNameEl) {
          data.author = authorNameEl.textContent.replace(/View.*profile/gi, '').trim();
        } else {
          data.author = authorLink.textContent.replace(/View.*profile/gi, '').trim();
        }
      }
    }

    // Extract author title if not already extracted
    if (!data.authorTitle) {
      const subtitleSelectors = [
        '.entity-result__primary-subtitle',
        '.entity-result__secondary-subtitle',
        '.feed-shared-actor__description'
      ];

      for (const selector of subtitleSelectors) {
        const subtitle = postElement.querySelector(selector);
        if (subtitle && subtitle.textContent.trim()) {
          data.authorTitle = subtitle.textContent.trim();
          break;
        }
      }
    }

    // Extract post text
    const paragraphElement = contentContainer.querySelector('p.entity-result__content-summary');
    if (paragraphElement) {
      data.postText = paragraphElement.innerText.trim();
    } else {
      const textElement = contentContainer.querySelector('.entity-result__summary') ||
        contentContainer.querySelector('[dir="ltr"]') ||
        contentContainer.querySelector('.break-words') ||
        contentContainer.querySelector('.update-components-text');
      if (textElement) {
        data.postText = textElement.innerText.trim();
      } else {
        const fullText = contentContainer.innerText.trim();
        data.postText = fullText.substring(0, 1000);
      }
    }

    // Extract post URL
    const postLinkSelectors = [
      'a[href*="/feed/update/"]',
      'a[href*="/posts/"]',
      '.entity-result__title-text a[href*="/feed/"]'
    ];

    for (const selector of postLinkSelectors) {
      const postLink = postElement.querySelector(selector);
      if (postLink && postLink.href) {
        data.postUrl = postLink.href.split('?')[0];
        break;
      }
    }

    // Extract timestamp
    const timeElement = postElement.querySelector('time');
    if (timeElement) {
      data.timestamp = timeElement.getAttribute('datetime') || timeElement.textContent.trim();
    }

    // Extract hashtags
    const hashtagLinks = postElement.querySelectorAll('a[href*="/feed/hashtag/"]');
    hashtagLinks.forEach(tag => {
      const hashtag = tag.textContent.trim();
      if (hashtag && !data.hashtags.includes(hashtag)) {
        data.hashtags.push(hashtag);
      }
    });

    // Extract images
    const images = postElement.querySelectorAll('img[src]:not([src*="static"]):not([src*="ghost"])');
    images.forEach(img => {
      if (img.src && !data.imageUrls.includes(img.src)) {
        data.imageUrls.push(img.src);
      }
    });

    // Extract engagement metrics
    const socialCounts = postElement.querySelector('.social-details-social-counts');
    if (socialCounts) {
      const likesEl = socialCounts.querySelector('.social-details-social-counts__reactions-count');
      if (likesEl) data.likes = likesEl.textContent.trim();

      const commentsEl = socialCounts.querySelector('.social-details-social-counts__item--comments');
      if (commentsEl) data.comments = commentsEl.textContent.trim();

      const repostsEl = socialCounts.querySelector('.social-details-social-counts__item--reposts');
      if (repostsEl) data.reposts = repostsEl.textContent.trim();
    }

    // Clean up author name
    if (data.author) {
      data.author = cleanText(data.author
        .replace(/Status is (offline|online|reachable|busy)/gi, '')
        .replace(/View.*profile/gi, '')
        .replace(/\s+/g, ' ')
      );
    }

    // Clean other fields
    if (data.authorTitle) data.authorTitle = cleanText(data.authorTitle);
    if (data.postText) data.postText = cleanText(data.postText);
    if (data.timestamp) data.timestamp = cleanText(data.timestamp);
    if (data.likes) data.likes = cleanText(data.likes);
    if (data.comments) data.comments = cleanText(data.comments);
    if (data.reposts) data.reposts = cleanText(data.reposts);

    // Clean hashtags
    if (data.hashtags && data.hashtags.length > 0) {
      data.hashtags = data.hashtags.map(t => cleanText(t)).filter(t => t);
    }

    return data;
  } catch (error) {
    console.error('Error extracting post:', error);
    return null;
  }
}

// isDuplicate removed - handled by background/DB


async function autoScrollAndExtract() {
  if (isExtracting) {
    showStatus('Already extracting...', 'warning');
    return;
  }

  isExtracting = true;
  showStatus('Auto-scrolling and extracting...', 'info');

  const initialCount = sessionNewCount;
  let scrollAttempts = 0;
  const maxScrollAttempts = 200;  // Increased limit
  let noNewPostsCount = 0;
  let sameHeightCount = 0;
  let lastHeight = document.body.scrollHeight;

  while (scrollAttempts < maxScrollAttempts && noNewPostsCount < 3) {
    const beforeCount = sessionNewCount;

    extractPosts();

    window.scrollTo(0, document.body.scrollHeight);
    await sleep(2000);

    scrollAttempts++;

    if (sessionNewCount === beforeCount) {
      noNewPostsCount++;
    } else {
      noNewPostsCount = 0;
    }

    showStatus(`Scrolling... Found ${sessionNewCount} new posts this session`, 'info');
  }

  isExtracting = false;
  showStatus(`Complete! Extracted ${sessionNewCount} new posts in this session.`, 'success');
}

// =====================================================
// EXTRACT & SCROLL LOOP (NEW)
// =====================================================

async function extractAndScrollLoop() {
  const btn = document.getElementById('extractScrollLoopBtn');

  if (isExtracting && window.isLoopActive) {
    // STOP
    window.isLoopActive = false;
    isExtracting = false;
    btn.textContent = '🔄 Extract & Scroll Loop';
    btn.classList.remove('danger');
    showStatus('🛑 Stopping loop...', 'warning');
    return;
  }

  if (isExtracting) {
    showStatus('Already extracting...', 'warning');
    return;
  }

  // START
  isExtracting = true;
  window.isLoopActive = true;
  btn.textContent = '🛑 Stop Loop';
  btn.classList.add('danger');

  showStatus('Starting extraction loop...', 'info');

  // Main Loop
  window.isLoopActive = true; // Ensure this is set BEFORE the loop check
  try {
    while (window.isLoopActive) {
      // 1. Extract
      extractPosts(); // Use existing local function

      // 2. Cleanup DOM (New) - RELAXED
      cleanupDOM();

      // 3. Scroll
      window.scrollBy(0, window.innerHeight);

      // 4. Click "Show More" / "View More" etc.
      const buttons = document.querySelectorAll('button');
      for (const btn of buttons) {
        const text = btn.innerText.toLowerCase();
        if (text.includes('show more') || text.includes('view more') || text.includes('see more')) {
          console.log('Clicking "More" button:', text);
          btn.click();
          await sleep(1000);
        }
      }

      // 5. Wait (Increased to 8s as requested)
      await sleep(8000);
    }
  } catch (e) {
    console.error(e);
    showStatus('Error: ' + e.message, 'error');
  } finally {
    isExtracting = false;
    window.isLoopActive = false;
    btn.textContent = '🔄 Extract & Scroll Loop';
    btn.classList.remove('danger');
  }
}

function cleanupDOM() {
  // Keep the last 100 elements (was 50), remove the rest to save memory
  // Relaxed to prevent breaking infinite scroll context
  const MAX_DOM_ELEMENTS = 300; // Increased from 50

  // Use the same primary selector as extractPosts
  let postElements = document.querySelectorAll('ul[role="list"] > li');

  // Fallback selectors if primary is empty (copying logic from extractPosts)
  if (postElements.length === 0) {
    const fallbackSelectors = [
      'li.reusable-search__result-container',
      '.entity-result',
      'a[href*="/feed/update"]',
      '.entity-result__content-container',
      '[data-update-id]'
    ];
    for (const selector of fallbackSelectors) {
      const found = document.querySelectorAll(selector);
      if (found.length > 0) {
        postElements = found;
        break;
      }
    }
  }

  if (postElements.length > MAX_DOM_ELEMENTS) {
    const removeCount = postElements.length - 100; // Keep 100
    // Remove from the beginning (top of the list, identifying oldest loaded posts)
    for (let i = 0; i < removeCount; i++) {
      if (postElements[i] && postElements[i].parentNode) {
        postElements[i].remove();
      }
    }
    console.log(`Cleaned up DOM: Removed ${removeCount} old posts (Kept 100).`);
  }
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function exportData(format) {
  showStatus('Please use the extension icon (popup) to export data from the database.', 'info');
}

function convertToCSV(posts) {
  const headers = ['Author', 'Author Title', 'Author URL', 'Post Text', 'Post URL', 'Timestamp', 'Likes', 'Comments', 'Reposts', 'Hashtags', 'Extracted Date'];

  const escape = (str) => {
    if (!str) return '';
    return `"${String(str).replace(/"/g, '""')}"`;
  };

  const rows = posts.map(post => [
    escape(post.author),
    escape(post.authorTitle),
    escape(post.authorUrl),
    escape(post.postText),
    escape(post.postUrl),
    escape(post.timestamp),
    escape(post.likes),
    escape(post.comments),
    escape(post.reposts),
    escape(post.hashtags.join(', ')),
    escape(new Date(post.extractedAt).toLocaleString())
  ].join(','));

  return [headers.join(','), ...rows].join('\n');
}

function convertToMarkdown(posts) {
  let md = `# LinkedIn Saved Posts Export\n\n`;
  md += `**Exported:** ${new Date().toLocaleString()}\n`;
  md += `**Total Posts:** ${posts.length}\n\n`;
  md += `---\n\n`;

  posts.forEach((post, index) => {
    md += `## Post ${index + 1}\n\n`;
    if (post.author) md += `**Author:** [${post.author}](${post.authorUrl})\n\n`;
    if (post.authorTitle) md += `**Title:** ${post.authorTitle}\n\n`;
    if (post.timestamp) md += `**Posted:** ${post.timestamp}\n\n`;
    if (post.postUrl) md += `**Link:** [View on LinkedIn](${post.postUrl})\n\n`;
    md += `### Content\n\n${post.postText}\n\n`;
    if (post.hashtags.length > 0) md += `**Tags:** ${post.hashtags.join(' ')}\n\n`;
    if (post.likes || post.comments || post.reposts) {
      md += `**Engagement:** `;
      if (post.likes) md += `👍 ${post.likes} `;
      if (post.comments) md += `💬 ${post.comments} `;
      if (post.reposts) md += `🔄 ${post.reposts}`;
      md += `\n\n`;
    }
    md += `---\n\n`;
  });

  return md;
}

function clearData() {
  showStatus('Please use the extension icon (popup) to clear data.', 'info');
}

// FIX: Watch for popup extraction controls appearing/disappearing
function setupExtractionWatcher() {
  // Check periodically if popup extraction is running
  setInterval(() => {
    const exportBtn = document.getElementById('linkedin-export-btn');
    const popupControls = document.getElementById('linkedin-scroll-controls');

    if (exportBtn) {
      if (popupControls) {
        // Hide our button when popup controls are visible
        exportBtn.classList.add('hidden-during-extraction');
      } else {
        // Show our button when popup controls are gone
        exportBtn.classList.remove('hidden-during-extraction');
      }
    }
  }, 1000);
}

// Initialize
function init() {
  if (window.location.href.includes('/my-items/saved-posts')) {
    // Always inject styles and create button
    injectStyles();
    createExportButton();
    setupExtractionWatcher();
    console.log('LinkedIn Export Extension (content.js) initialized v2.8.1');

    // Hide if popup extraction is running
    chrome.storage.local.get(['autoExtractActive'], (result) => {
      if (result.autoExtractActive) {
        const exportBtn = document.getElementById('linkedin-export-btn');
        if (exportBtn) {
          exportBtn.style.display = 'none';
        }
      }
    });
  }
}

// FIX: Don't initialize immediately if popup extraction might be running
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  // Small delay to let popup.js cleanup run first if needed
  setTimeout(init, 500);
}

// Reinitialize after URL changes (SPA navigation)
let lastUrl = location.href;
new MutationObserver(() => {
  const url = location.href;
  if (url !== lastUrl) {
    lastUrl = url;
    setTimeout(init, 1000);
  }
}).observe(document, { subtree: true, childList: true });
