let extractedPosts = [];
let isExtracting = false;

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

// Create the floating export button
function createExportButton() {
      if (document.getElementById('linkedin-export-btn')) return;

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
      document.getElementById('autoScrollBtn').addEventListener('click', autoScrollAndExtract);
      document.getElementById('exportJsonBtn').addEventListener('click', () => exportData('json'));
      document.getElementById('exportCsvBtn').addEventListener('click', () => exportData('csv'));
      document.getElementById('exportMdBtn').addEventListener('click', () => exportData('md'));
      document.getElementById('clearBtn').addEventListener('click', clearData);

      // Load saved posts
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

      // FIXED: Use correct selector for LinkedIn posts
      const postLinks = document.querySelectorAll('a[href*="/feed/update"]');
      console.log(`Found ${postLinks.length} posts`);

      let newPostsCount = 0;

      postLinks.forEach(link => {
                // Find parent LI that contains the full post
                let postElement = link.closest('li');
                if (!postElement) return;

                const postData = extractPostData(postElement);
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
                const authorLink = postElement.querySelector('a[href*="/in/"]');
                if (authorLink) {
                              data.authorUrl = authorLink.href;
                              data.author = authorLink.textContent.trim();
                }

                // Extract post content and URL
                const contentLink = postElement.querySelector('a[href*="/feed/update"]');
                if (contentLink) {
                              data.postUrl = contentLink.href;
                              data.postText = contentLink.textContent.trim().substring(0, 300);
                }

                // Extract all visible text from the post
                const allText = postElement.textContent;
                if (allText) {
                              data.postText = allText.trim().substring(0, 500);
                }

                // Try to extract timestamp
                const timeElements = postElement.querySelectorAll('time');
                if (timeElements.length > 0) {
                              data.timestamp = timeElements[0].getAttribute('datetime') || timeElements[0].textContent;
                }

                // Extract hashtags
                const hashtagLinks = postElement.querySelectorAll('a[href*="/feed/hashtag/"]');
                hashtagLinks.forEach(tag => {
                              const hashtag = tag.textContent.trim();
                              if (hashtag && !data.hashtags.includes(hashtag)) {
                                                data.hashtags.push(hashtag);
                              }
                });

                // Extract all external links
                const allLinks = postElement.querySelectorAll('a[href]');
                allLinks.forEach(link => {
                              const href = link.href;
                              if (href && !href.includes('linkedin.com') && !data.imageUrls.includes(href)) {
                                                data.imageUrls.push(href);
                              }
                });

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
      const maxScrollAttempts = 20;
      let noNewPostsCount = 0;

      while (scrollAttempts < maxScrollAttempts && noNewPostsCount < 2) {
                const beforeCount = extractedPosts.length;

                extractPosts();

                window.scrollBy(0, window.innerHeight);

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
      showStatus(`Complete! Extracted ${newPosts} new posts. Total: ${extractedPosts.length}`, 'success');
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
      const headers = ['Author', 'Author URL', 'Post Text', 'Post URL', 'Timestamp', 'Hashtags', 'Extracted Date'];

      const escape = (str) => {
                if (!str) return '';
                return `"${String(str).replace(/"/g, '""')}"`;
      };

      const rows = posts.map(post => [
                escape(post.author),
                escape(post.authorUrl),
                escape(post.postText),
                escape(post.postUrl),
                escape(post.timestamp),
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
                if (post.author) md += `**Author:** ${post.author}\n\n`;
                if (post.timestamp) md += `**Posted:** ${post.timestamp}\n\n`;
                if (post.postUrl) md += `**Link:** [View on LinkedIn](${post.postUrl})\n\n`;
                md += `### Content\n\n${post.postText}\n\n`;
                if (post.hashtags.length > 0) md += `**Tags:** ${post.hashtags.join(' ')}\n\n`;
                md += `---\n\n`;
      });

      return md;
}

function clearData() {
      if (confirm(`Clear all ${extractedPosts.length} posts?`)) {
                extractedPosts = [];
                chrome.storage.local.set({ savedPosts: [] });
                updatePostCount();
                showStatus('All data cleared', 'success');
      }
}

// Initialize
function init() {
      if (window.location.href.includes('/my-items/saved-posts')) {
                injectStyles();
                createExportButton();
                console.log('LinkedIn Export Extension initialized');
      }
}

if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', init);
} else {
      init();
}

setTimeout(init, 1000);
