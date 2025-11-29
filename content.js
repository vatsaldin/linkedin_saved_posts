let extractedPosts = [];
let isExtracting = false;

// Inject styles inline instead of using external CSS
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

    .export-main-btn svg {
      flex-shrink: 0;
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
      display: flex;
      align-items: center;
      gap: 8px;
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

// Create the floating export button
function createExportButton() {
  if (document.getElementById('linkedin-export-btn')) return;

  console.log('Creating export button...');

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
        <span>Export Saved Posts</span>
      </button>
      <div class="export-menu" id="exportMenu" style="display: none;">
        <div class="export-status" id="exportStatus"></div>
        <button class="menu-btn" id="extractBtn">
          📊 Extract Posts (<span id="postCount">0</span>)
        </button>
        <button class="menu-btn" id="autoScrollBtn">
          🔄 Auto-scroll & Extract All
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
  console.log('Export button created and added to page');

  // Event listeners
  document.getElementById('exportMainBtn').addEventListener('click', toggleMenu);
  document.getElementById('extractBtn').addEventListener('click', extractPosts);
  document.getElementById('autoScrollBtn').addEventListener('click', autoScrollAndExtract);
  document.getElementById('exportJsonBtn').addEventListener('click', () => exportData('json'));
  document.getElementById('exportCsvBtn').addEventListener('click', () => exportData('csv'));
  document.getElementById('exportMdBtn').addEventListener('click', () => exportData('md'));
  document.getElementById('clearBtn').addEventListener('click', clearData);

  // Load saved posts count
  chrome.storage.local.get(['savedPosts'], (result) => {
    if (result.savedPosts) {
      extractedPosts = result.savedPosts;
      updatePostCount();
    }
  });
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

function updatePostCount() {
  const countElement = document.getElementById('postCount');
  if (countElement) {
    countElement.textContent = extractedPosts.length;
  }
}

function extractPosts() {
  showStatus('Extracting posts...', 'info');
  
  const posts = document.querySelectorAll('.feed-shared-update-v2');
  console.log(`Found ${posts.length} posts on page`);
  
  let newPostsCount = 0;
  
  posts.forEach(post => {
    const postData = extractPostData(post);
    if (postData && !isDuplicate(postData)) {
      extractedPosts.push(postData);
      newPostsCount++;
    }
  });
  
  // Save to storage
  chrome.storage.local.set({ savedPosts: extractedPosts });
  updatePostCount();
  
  showStatus(`Extracted ${newPostsCount} new posts! Total: ${extractedPosts.length}`, 'success');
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

    // Extract author info
    const authorLink = postElement.querySelector('.feed-shared-actor__container-link');
    if (authorLink) {
      data.authorUrl = authorLink.href;
    }

    const authorName = postElement.querySelector('.feed-shared-actor__name');
    if (authorName) {
      data.author = authorName.textContent.trim();
    }

    const authorTitle = postElement.querySelector('.feed-shared-actor__description');
    if (authorTitle) {
      data.authorTitle = authorTitle.textContent.trim();
    }

    // Extract timestamp
    const timeElement = postElement.querySelector('.feed-shared-actor__sub-description time');
    if (timeElement) {
      data.timestamp = timeElement.getAttribute('datetime') || timeElement.textContent.trim();
    }

    // Extract post text
    const postTextElement = postElement.querySelector('.feed-shared-inline-show-more-text') ||
                           postElement.querySelector('.feed-shared-text') ||
                           postElement.querySelector('.break-words');
    if (postTextElement) {
      const visibleSpan = postTextElement.querySelector('span[dir="ltr"]');
      data.postText = (visibleSpan || postTextElement).textContent.trim();
    }

    // Extract hashtags
    const hashtagElements = postElement.querySelectorAll('a[href*="/feed/hashtag/"]');
    hashtagElements.forEach(tag => {
      const hashtag = tag.textContent.trim();
      if (hashtag && !data.hashtags.includes(hashtag)) {
        data.hashtags.push(hashtag);
      }
    });

    // Extract mentions
    const mentionElements = postElement.querySelectorAll('a[href*="/in/"]');
    mentionElements.forEach(mention => {
      const mentionText = mention.textContent.trim();
      if (mentionText && mentionText.startsWith('@')) {
        data.mentions.push(mentionText);
      }
    });

    // Extract images
    const images = postElement.querySelectorAll('img.feed-shared-image__image');
    images.forEach(img => {
      if (img.src && !img.src.includes('static')) {
        data.imageUrls.push(img.src);
      }
    });

    // Extract engagement metrics
    const socialCountsElement = postElement.querySelector('.social-details-social-counts');
    if (socialCountsElement) {
      const likesElement = socialCountsElement.querySelector('.social-details-social-counts__reactions-count');
      if (likesElement) {
        data.likes = likesElement.textContent.trim();
      }

      const commentsElement = socialCountsElement.querySelector('.social-details-social-counts__item--comments');
      if (commentsElement) {
        data.comments = commentsElement.textContent.trim();
      }

      const repostsElement = socialCountsElement.querySelector('.social-details-social-counts__item--reposts');
      if (repostsElement) {
        data.reposts = repostsElement.textContent.trim();
      }
    }

    // Try to get post URL
    const postLink = postElement.querySelector('a[href*="/posts/"]') || 
                    postElement.querySelector('a[href*="/activity-"]');
    if (postLink) {
      data.postUrl = postLink.href.split('?')[0];
    }

    return data;
  } catch (error) {
    console.error('Error extracting post:', error);
    return null;
  }
}

function isDuplicate(newPost) {
  return extractedPosts.some(post => 
    post.postUrl === newPost.postUrl || 
    (post.author === newPost.author && post.postText === newPost.postText)
  );
}

async function autoScrollAndExtract() {
  if (isExtracting) {
    showStatus('Already extracting...', 'warning');
    return;
  }

  isExtracting = true;
  showStatus('Auto-scrolling and extracting...', 'info');
  
  const initialCount = extractedPosts.length;
  let scrollAttempts = 0;
  const maxScrollAttempts = 50;
  let noNewPostsCount = 0;

  while (scrollAttempts < maxScrollAttempts && noNewPostsCount < 3) {
    const beforeCount = extractedPosts.length;
    
    extractPosts();
    
    window.scrollTo(0, document.body.scrollHeight);
    
    await sleep(2000);
    
    scrollAttempts++;
    
    if (extractedPosts.length === beforeCount) {
      noNewPostsCount++;
    } else {
      noNewPostsCount = 0;
    }
    
    showStatus(`Scrolling... Found ${extractedPosts.length} posts`, 'info');
  }

  isExtracting = false;
  const newPosts = extractedPosts.length - initialCount;
  showStatus(`Completed! Extracted ${newPosts} new posts. Total: ${extractedPosts.length}`, 'success');
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function exportData(format) {
  if (extractedPosts.length === 0) {
    showStatus('No posts to export', 'warning');
    return;
  }

  let content, mimeType, filename;
  const timestamp = new Date().toISOString().split('T')[0];

  switch(format) {
    case 'json':
      content = JSON.stringify(extractedPosts, null, 2);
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

  showStatus(`Exported ${extractedPosts.length} posts as ${format.toUpperCase()}`, 'success');
}

function convertToCSV(posts) {
  const headers = ['Author', 'Author Title', 'Author URL', 'Post Text', 'Post URL', 'Timestamp', 'Likes', 'Comments', 'Reposts', 'Hashtags', 'Image URLs', 'Extracted Date'];
  
  const escape = (str) => {
    if (str === null || str === undefined) return '';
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
    escape(post.imageUrls.join(', ')),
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
    md += `**Author:** [${post.author}](${post.authorUrl})\n\n`;
    if (post.authorTitle) md += `**Title:** ${post.authorTitle}\n\n`;
    if (post.timestamp) md += `**Posted:** ${post.timestamp}\n\n`;
    if (post.postUrl) md += `**Link:** ${post.postUrl}\n\n`;
    
    md += `### Content\n\n`;
    md += `${post.postText}\n\n`;
    
    if (post.hashtags.length > 0) {
      md += `**Hashtags:** ${post.hashtags.join(' ')}\n\n`;
    }
    
    if (post.likes || post.comments || post.reposts) {
      md += `**Engagement:** `;
      if (post.likes) md += `👍 ${post.likes} `;
      if (post.comments) md += `💬 ${post.comments} `;
      if (post.reposts) md += `🔄 ${post.reposts}`;
      md += `\n\n`;
    }
    
    if (post.imageUrls.length > 0) {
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

function clearData() {
  if (confirm(`Are you sure you want to clear all ${extractedPosts.length} saved posts?`)) {
    extractedPosts = [];
    chrome.storage.local.set({ savedPosts: [] });
    updatePostCount();
    showStatus('All data cleared', 'success');
  }
}

// Initialize
function init() {
  console.log('LinkedIn Saved Posts Exporter: Initializing...');
  console.log('Current URL:', window.location.href);
  
  if (window.location.href.includes('/my-items/saved-posts')) {
    console.log('On saved posts page, injecting styles and button...');
    injectStyles();
    createExportButton();
  } else {
    console.log('Not on saved posts page');
  }
}

// Run on page load
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}

// Also run after a short delay to handle dynamic content
setTimeout(init, 2000);