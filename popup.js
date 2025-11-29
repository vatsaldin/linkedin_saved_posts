let extractedPosts = [];
let isExtracting = false;

// Load saved data on popup open
chrome.storage.local.get(['savedPosts', 'lastExtraction'], (result) => {
  extractedPosts = result.savedPosts || [];
  updateStats();
  
  if (result.lastExtraction) {
    document.getElementById('lastExtraction').textContent = 
      new Date(result.lastExtraction).toLocaleString();
  }
});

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

async function extractPosts() {
  showStatus('Extracting posts from page...', 'info');
  showProgress(true);
  
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  
  chrome.scripting.executeScript({
    target: { tabId: tab.id },
    function: extractPostsFromPage
  }, (results) => {
    showProgress(false);
    
    if (results && results[0] && results[0].result) {
      const newPosts = results[0].result;
      let addedCount = 0;
      
      newPosts.forEach(post => {
        if (!isDuplicate(post)) {
          extractedPosts.push(post);
          addedCount++;
        }
      });
      
      chrome.storage.local.set({ 
        savedPosts: extractedPosts,
        lastExtraction: new Date().toISOString()
      });
      
      updateStats();
      document.getElementById('lastExtraction').textContent = new Date().toLocaleString();
      
      showStatus(`✅ Extracted ${addedCount} new posts! Total: ${extractedPosts.length}`, 'success');
    } else {
      showStatus('❌ No posts found. Make sure you\'re on the saved posts page.', 'error');
    }
  });
}

async function autoScrollAndExtract() {
  if (isExtracting) {
    showStatus('Already extracting...', 'info');
    return;
  }
  
  isExtracting = true;
  showStatus('Auto-scrolling and extracting all posts...', 'info');
  showProgress(true);
  
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  
  chrome.scripting.executeScript({
    target: { tabId: tab.id },
    function: autoScrollAndExtractAll
  }, (results) => {
    isExtracting = false;
    showProgress(false);
    
    if (results && results[0] && results[0].result) {
      const newPosts = results[0].result;
      let addedCount = 0;
      
      newPosts.forEach(post => {
        if (!isDuplicate(post)) {
          extractedPosts.push(post);
          addedCount++;
        }
      });
      
      chrome.storage.local.set({ 
        savedPosts: extractedPosts,
        lastExtraction: new Date().toISOString()
      });
      
      updateStats();
      document.getElementById('lastExtraction').textContent = new Date().toLocaleString();
      
      showStatus(`✅ Completed! Extracted ${addedCount} new posts. Total: ${extractedPosts.length}`, 'success');
    }
  });
}

function isDuplicate(newPost) {
  return extractedPosts.some(post => 
    post.postUrl === newPost.postUrl || 
    (post.author === newPost.author && post.postText === newPost.postText)
  );
}

function exportData(format) {
  if (extractedPosts.length === 0) {
    showStatus('⚠️ No posts to export', 'error');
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

  showStatus(`✅ Exported ${extractedPosts.length} posts as ${format.toUpperCase()}`, 'success');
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
    chrome.storage.local.set({ savedPosts: [], lastExtraction: null });
    updateStats();
    document.getElementById('lastExtraction').textContent = 'Never';
    showStatus('✅ All data cleared', 'success');
  }
}

// Functions to inject into page
function extractPostsFromPage() {
  const posts = [];
  const postElements = document.querySelectorAll('.feed-shared-update-v2');
  
  postElements.forEach(postElement => {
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
        hashtags: []
      };

      const authorLink = postElement.querySelector('.feed-shared-actor__container-link');
      if (authorLink) data.authorUrl = authorLink.href;

      const authorName = postElement.querySelector('.feed-shared-actor__name');
      if (authorName) data.author = authorName.textContent.trim();

      const authorTitle = postElement.querySelector('.feed-shared-actor__description');
      if (authorTitle) data.authorTitle = authorTitle.textContent.trim();

      const timeElement = postElement.querySelector('.feed-shared-actor__sub-description time');
      if (timeElement) data.timestamp = timeElement.getAttribute('datetime') || timeElement.textContent.trim();

      const postTextElement = postElement.querySelector('.feed-shared-inline-show-more-text') ||
                             postElement.querySelector('.feed-shared-text') ||
                             postElement.querySelector('.break-words');
      if (postTextElement) {
        const visibleSpan = postTextElement.querySelector('span[dir="ltr"]');
        data.postText = (visibleSpan || postTextElement).textContent.trim();
      }

      const hashtagElements = postElement.querySelectorAll('a[href*="/feed/hashtag/"]');
      hashtagElements.forEach(tag => {
        const hashtag = tag.textContent.trim();
        if (hashtag && !data.hashtags.includes(hashtag)) {
          data.hashtags.push(hashtag);
        }
      });

      const images = postElement.querySelectorAll('img.feed-shared-image__image');
      images.forEach(img => {
        if (img.src && !img.src.includes('static')) {
          data.imageUrls.push(img.src);
        }
      });

      const socialCountsElement = postElement.querySelector('.social-details-social-counts');
      if (socialCountsElement) {
        const likesElement = socialCountsElement.querySelector('.social-details-social-counts__reactions-count');
        if (likesElement) data.likes = likesElement.textContent.trim();

        const commentsElement = socialCountsElement.querySelector('.social-details-social-counts__item--comments');
        if (commentsElement) data.comments = commentsElement.textContent.trim();

        const repostsElement = socialCountsElement.querySelector('.social-details-social-counts__item--reposts');
        if (repostsElement) data.reposts = repostsElement.textContent.trim();
      }

      const postLink = postElement.querySelector('a[href*="/posts/"]') || 
                      postElement.querySelector('a[href*="/activity-"]');
      if (postLink) data.postUrl = postLink.href.split('?')[0];

      if (data.author || data.postText) {
        posts.push(data);
      }
    } catch (error) {
      console.error('Error extracting post:', error);
    }
  });
  
  return posts;
}

async function autoScrollAndExtractAll() {
  const allPosts = [];
  let lastHeight = 0;
  let noChangeCount = 0;
  
  for (let i = 0; i < 30; i++) {
    const posts = extractPostsFromPage();
    posts.forEach(post => {
      if (!allPosts.some(p => p.postUrl === post.postUrl || 
          (p.author === post.author && p.postText === post.postText))) {
        allPosts.push(post);
      }
    });
    
    window.scrollTo(0, document.body.scrollHeight);
    await new Promise(resolve => setTimeout(resolve, 2000));
    
    const currentHeight = document.body.scrollHeight;
    if (currentHeight === lastHeight) {
      noChangeCount++;
      if (noChangeCount >= 3) break;
    } else {
      noChangeCount = 0;
    }
    lastHeight = currentHeight;
  }
  
  return allPosts;
}