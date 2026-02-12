/**
 * =========================================================================
 * LinkedIn Saved Posts Extractor
 * =========================================================================
 *
 * PURPOSE:
 *   Extracts the full text content and all URLs from every saved post on
 *   the LinkedIn "Saved Posts" page (linkedin.com/my-items/saved-posts/).
 *
 * DESIGNED FOR:
 *   Use as a Chrome Extension content script, injected into the LinkedIn
 *   page and triggered from a popup/button. Works for any number of posts
 *   (tested up to 1500+; designed for 8000+).
 *
 * HOW IT WORKS (4 phases):
 *
 *   Phase 1 - LOAD ALL PAGES  (optional, when loadAll: true)
 *     LinkedIn paginates saved posts in batches of ~10. This phase clicks
 *     the "Show more results" button repeatedly until all posts are loaded
 *     into the DOM. The button is scrolled into view each time.
 *
 *   Phase 2 - EXPAND "...SEE MORE" BUTTONS
 *     Many posts are truncated with a "...see more" button. This phase
 *     clicks every such button to reveal the full post text. Crucially,
 *     it does NOT use scrollIntoView - because scrolling during expansion
 *     triggers LinkedIn infinite-scroll loader, which adds MORE posts,
 *     creating an ever-growing cycle. Instead, it calls .click() directly.
 *     After each batch, it re-queries the DOM for new buttons (up to 20
 *     passes) to catch any that appeared dynamically.
 *
 *   Phase 3 - EXTRACT DATA
 *     Walks every <li> in the post list and extracts:
 *       - author       : the poster display name
 *       - profileUrl   : their LinkedIn /in/ profile URL (clean, no query params)
 *       - text         : the full expanded post body text
 *       - urls         : deduplicated array of all URLs found in the text
 *                        (via regex) plus any shared-article / link-card hrefs
 *     Processing is batched (default 50) with yieldThread() calls so the
 *     browser tab stays responsive even with thousands of posts.
 *
 *   Phase 4 - DOWNLOAD (optional, when autoDownload: true)
 *     Creates a Blob from the JSON results and triggers a file download
 *     named "linkedin_saved_posts_YYYY-MM-DD.json".
 *
 * IMPORTANT NOTES:
 *
 *   - Regex uses \x22 (double quote) and \x27 (single quote) hex escapes
 *     instead of literal quote characters. This prevents a common
 *     SyntaxError when code is copy-pasted from chat UIs that silently
 *     convert straight quotes into curly/smart quotes.
 *
 *   - Posts from LinkedIn Pages or company accounts may show author as
 *     "Unknown" because they lack a personal /in/ profile link.
 *
 *   - The function is exposed on window.extractLinkedInSavedPosts so it
 *     can be called from a Chrome extension popup via chrome.scripting or
 *     from the browser console.
 *
 * USAGE (from Chrome extension popup.js):
 *
 *   // Step 1: Inject this script into the active LinkedIn tab
 *   chrome.scripting.executeScript({
 *     target: { tabId: activeTabId },
 *     files: ["linkedinSavedPostsExtractor.js"]
 *   }, () => {
 *     // Step 2: Call the exposed function
 *     chrome.scripting.executeScript({
 *       target: { tabId: activeTabId },
 *       func: (opts) => extractLinkedInSavedPosts(opts),
 *       args: [{ loadAll: true, autoDownload: true }]
 *     }, (results) => {
 *       console.log("Extracted:", results[0].result);
 *     });
 *   });
 *
 * USAGE (from browser console):
 *
 *   // Current page only:
 *   extractLinkedInSavedPosts()
 *
 *   // Load all pages first:
 *   extractLinkedInSavedPosts({ loadAll: true })
 *
 *   // Load all + auto-download JSON file:
 *   extractLinkedInSavedPosts({ loadAll: true, autoDownload: true })
 *
 *   // With progress callback:
 *   extractLinkedInSavedPosts({
 *     loadAll: true,
 *     onProgress: (done, total) => console.log(done + "/" + total)
 *   })
 *
 * OPTIONS:
 *   loadAll      {boolean}  Load all paginated results first (default: false)
 *   batchSize    {number}   Posts to process before yielding to browser (default: 50)
 *   delayMs      {number}   Milliseconds to wait after clicks (default: 700)
 *   autoDownload {boolean}  Download results as JSON file (default: false)
 *   onProgress   {function} Callback(processedCount, totalCount) during extraction
 *   onBatch      {function} Callback(batchArray) called when batchSize is reached
 *
 * =========================================================================
 */
(function () {
  "use strict";

  // -- URL regex ----------------------------------------------------------
  // Uses \x22 (double-quote) and \x27 (single-quote) hex escapes instead
  // of literal " and ' characters. This prevents SyntaxError when code is
  // copy-pasted from chat UIs that convert straight quotes to curly quotes.
  var URL_RE = new RegExp("https?://[^\\s,)}\\]>\\x22\\x27]+", "g");

  // -- Helper: async sleep ------------------------------------------------
  function sleep(ms) {
    return new Promise(function (r) {
      setTimeout(r, ms);
    });
  }

  // -- Helper: yield control to browser event loop ------------------------
  // Prevents the tab from freezing during long-running operations.
  function yieldThread() {
    return new Promise(function (r) {
      setTimeout(r, 0);
    });
  }

  // Robustly find the list container or items
  function getPostItems() {
    // Strategy 1: Get standard container items
    var list = getPostList();
    if (list) {
      var items = list.querySelectorAll(':scope > li');
      if (items.length > 0) return Array.from(items);
    }

    // Strategy 2: Global containers (Prioritize LI over inner DIV)
    var globalContainers = document.querySelectorAll('.reusable-search__result-container');
    if (globalContainers.length > 0) return Array.from(globalContainers);

    // Strategy 3: Global inner entities (Fallback)
    console.warn("[Extractor] Standard list/containers not found. Using internal entity fallback.");
    var globalEntities = document.querySelectorAll('.entity-result');
    return Array.from(globalEntities);
  }

  // Helper: get the saved-posts <ul> (legacy support)
  function getPostList() {
    var candidates = document.querySelectorAll("main ul");
    if (candidates[1]) return candidates[1];
    var item = document.querySelector(".entity-result, .reusable-search__result-container");
    if (item) return item.closest("ul");
    return candidates[0] || null;
  }

  // -- Helper: find the "Show more results" pagination button -------------
  function findShowMoreBtn() {
    var btns = document.querySelectorAll("button");
    for (var i = 0; i < btns.length; i++) {
      if (btns[i].textContent.trim() === "Show more results") return btns[i];
    }
    return null;
  }

  // -- State Control ------------------------------------------------------
  window.lieState = {
    paused: false,
    stopped: false
  };

  async function checkState() {
    if (window.lieState.stopped) throw new Error("Extraction stopped by user");

    if (window.lieState.paused) {
      console.log("[Extractor] Paused...");
      while (window.lieState.paused) {
        if (window.lieState.stopped) throw new Error("Extraction stopped by user");
        await sleep(500);
      }
      console.log("[Extractor] Resumed...");
    }
  }

  function createControlUI() {
    if (document.getElementById('lie-control-panel')) return;

    const div = document.createElement('div');
    div.id = 'lie-control-panel';
    div.style.cssText = `
      position: fixed;
      top: 20px;
      right: 20px;
      padding: 15px;
      background: white;
      border: 1px solid #ccc;
      box-shadow: 0 4px 12px rgba(0,0,0,0.15);
      z-index: 9999;
      border-radius: 8px;
      font-family: -apple-system, sans-serif;
      min-width: 220px;
    `;

    div.innerHTML = `
      <h3 style="margin:0 0 10px 0; font-size:16px; font-weight:600; color:#333;">Extractor Controls</h3>
      <div style="display:flex; gap:10px;">
        <button id="lie-btn-pause" style="flex:1; padding:8px; background:#f59e0b; color:white; border:none; border-radius:4px; cursor:pointer; font-weight:600;">Pause</button>
        <button id="lie-btn-resume" style="flex:1; padding:8px; background:#10b981; color:white; border:none; border-radius:4px; cursor:pointer; display:none; font-weight:600;">Resume</button>
        <button id="lie-btn-stop" style="flex:1; padding:8px; background:#ef4444; color:white; border:none; border-radius:4px; cursor:pointer; font-weight:600;">Stop</button>
      </div>
      <div id="lie-status" style="margin-top:10px; font-size:12px; color:#666;">Running...</div>
    `;

    document.body.appendChild(div);

    const btnPause = document.getElementById('lie-btn-pause');
    const btnResume = document.getElementById('lie-btn-resume');
    const btnStop = document.getElementById('lie-btn-stop');
    const status = document.getElementById('lie-status');

    btnPause.onclick = () => {
      window.lieState.paused = true;
      btnPause.style.display = 'none';
      btnResume.style.display = 'block';
      status.textContent = 'Paused';
      status.style.color = '#f59e0b';
    };

    btnResume.onclick = () => {
      window.lieState.paused = false;
      btnResume.style.display = 'none';
      btnPause.style.display = 'block';
      status.textContent = 'Running...';
      status.style.color = '#10b981';
    };

    btnStop.onclick = () => {
      window.lieState.stopped = true;
      status.textContent = 'Stopping...';
      status.style.color = '#ef4444';
      div.style.opacity = '0.5';
      btnPause.disabled = true;
      btnResume.disabled = true;
      btnStop.disabled = true;
    };
  }
  // -- Parse a single <li> post element into a data object ----------------
  function parseLi(li) {
    // Author name and profile URL:
    // Each post <li> has two <a> links whose href contains "/in/".
    //   [0] = avatar image wrapper (text reads "Status is offline/online")
    //   [1] = author name link    (text reads "Name  View Name's profile")
    // We pick the second and strip the "View...profile" suffix.
    var inAnchors = [];
    var allAnchors = li.querySelectorAll("a");
    for (var i = 0; i < allAnchors.length; i++) {
      if (allAnchors[i].href && allAnchors[i].href.indexOf("/in/") !== -1) {
        inAnchors.push(allAnchors[i]);
      }
    }
    var authorAnchor = inAnchors.length >= 2 ? inAnchors[1] : inAnchors[0];

    var author = "Unknown";
    if (authorAnchor) {
      author = authorAnchor.textContent
        .replace(/View\s.+(?:'s|s)\s*profile/i, "")
        .trim();
    }
    var profileUrl = authorAnchor ? authorAnchor.href.split("?")[0] : "";

    // Post body text: lives in a <p class="relative ..."> element.
    // After clicking "see more" the truncation class is removed and
    // full text becomes available via .textContent.
    var textEl = li.querySelector("p.relative");
    var rawText = textEl ? textEl.textContent.trim() : "";

    // URLs embedded as plain text in the post body
    var urlsFromText = rawText.match(URL_RE) || [];

    // URLs from shared article / link-card anchors (non-profile links)
    var linkAnchors = [];
    for (var j = 0; j < allAnchors.length; j++) {
      var href = allAnchors[j].href || "";
      if (
        href.indexOf("/in/") === -1 &&
        href.indexOf("miniProfile") === -1 &&
        href.indexOf("http") === 0
      ) {
        linkAnchors.push(href);
      }
    }

    // Deduplicate all URLs
    var seen = {};
    var allUrls = [];
    var combined = urlsFromText.concat(linkAnchors);
    for (var k = 0; k < combined.length; k++) {
      if (!seen[combined[k]]) {
        seen[combined[k]] = true;
        allUrls.push(combined[k]);
      }
    }

    // Hashtag Extraction
    // Matches #word where word is alphanumeric or underscore
    var HASHTAG_RE = /#[\w\u0590-\u05ff]+/g;
    var hashtags = rawText.match(HASHTAG_RE) || [];
    // Deduplicate hashtags
    var uniqueHashtags = [...new Set(hashtags)];

    // URL and URN Extraction
    // URL and URN Extraction
    var urn = li.getAttribute("data-chameleon-result-urn") || li.getAttribute("data-urn") || "";
    var postUrl = "";
    if (urn) {
      postUrl = "https://www.linkedin.com/feed/update/" + urn;
    } else {
      // Fallback: try to find a link to the update
      var updateLink = li.querySelector('a[href*="/feed/update/"]');
      if (updateLink) {
        postUrl = updateLink.href.split('?')[0];
        // Attempt to extract URN from the URL
        // Format: .../feed/update/urn:li:activity:12345/
        var match = postUrl.match(/(urn:li:(?:activity|share|ugcPost):[0-9]+)/);
        if (match) {
          urn = match[1];
        }
      }
    }

    return {
      author: author,
      profileUrl: profileUrl,
      text: rawText,
      urls: allUrls,
      hashtags: uniqueHashtags,
      urn: urn,
      postUrl: postUrl // Critical for backend ID
    };
  }
  // ======================================================================
  // MAIN FUNCTION - CHUNKED EXTRACTION
  // ======================================================================
  async function extractLinkedInSavedPosts(opts) {
    opts = opts || {};
    // If loadAll is false, we behave like the old "current page only" mode (chunkSize = Infinity)
    var loadAll = opts.loadAll !== undefined ? opts.loadAll : false;
    var batchSize = opts.batchSize || 50; // For yielding results to caller
    var delayMs = opts.delayMs || 1000;
    var autoDownload = opts.autoDownload !== undefined ? opts.autoDownload : false;
    var onProgress = opts.onProgress || null;
    var onBatch = opts.onBatch || null;

    // NEW: Chunk size for memory management (default 200, or Infinity if not loading all)
    var chunkSize = opts.chunkSize || (loadAll ? 200 : Infinity);

    var postList = getPostList();
    var itemSelector = ":scope > li";

    if (!postList) {
      console.warn("[LinkedIn Extractor] Standard list not found. Using document.body fallback.");
      postList = document.body;
      itemSelector = ".entity-result, .reusable-search__result-container";
    }

    // Reset state and show UI
    window.lieState.paused = false;
    window.lieState.stopped = false;
    createControlUI();

    var totalExtracted = 0;
    var masterResults = [];
    var hasMorePosts = true;
    var chunkIndex = 0;

    console.log("[Extractor] Starting... Mode: " + (loadAll ? 'Load All' : 'Current Page') + ", ChunkSize: " + chunkSize);
    console.log("[Extractor] Found list container with " + postList.querySelectorAll(itemSelector).length + " items.");

    try {


      // ==================================================================
      // PHASE 0: PREVIEW (Send first post immediately)
      // ==================================================================
      // We extract the first item NOW so the user sees immediate results 
      // even if the "Load All" phase takes a long time or hangs.
      console.log("[Extractor] Phase 0: Previewing first post...");
      var previewItems = postList.querySelectorAll(itemSelector);
      if (previewItems.length > 0) {
        try {
          var firstItem = parseLi(previewItems[0]);
          if (firstItem && onBatch) {
            console.log("[Extractor] Sending preview post: " + (firstItem.author || "Unknown"));
            await onBatch([firstItem]);
          }
        } catch (err) {
          console.warn("[Extractor] Preview failed:", err);
        }
      }

      // ==================================================================
      // OUTER LOOP: Process in Chunks

      // ==================================================================
      while (hasMorePosts) {
        chunkIndex++;
        await checkState();

        // --- PHASE 1: Load up to chunkSize posts ---
        if (loadAll) {
          console.log("[Chunk " + chunkIndex + "] Phase 1: Loading posts (target: " + chunkSize + ")...");
          var showMore;
          var consecutiveNoNew = 0;

          while (true) {
            await checkState();

            var currentCount = postList.querySelectorAll(itemSelector).length;

            // Stop loading if we reached chunk size
            if (currentCount >= chunkSize) {
              console.log("[Chunk " + chunkIndex + "] Reached chunk target: " + currentCount + " posts.");
              break;
            }

            showMore = findShowMoreBtn();
            if (!showMore) {
              console.log("[Chunk " + chunkIndex + "] No 'Show more' button found. End of list?");
              // Double check if we are really at the end or just need a scroll
              window.scrollTo(0, document.body.scrollHeight);
              await sleep(2000);
              showMore = findShowMoreBtn();
              if (!showMore) {
                hasMorePosts = false; // No more buttons meant we loaded everything remaining
                break;
              }
            }

            // Click "Show more"
            try {
              console.log("[Chunk " + chunkIndex + "] Found 'Show more' button. Clicking...");
              showMore.scrollIntoView({ behavior: "smooth", block: "center" });
              await sleep(delayMs);
              showMore.click();
              await sleep(delayMs * 2);
            } catch (err) {
              console.error("[Chunk " + chunkIndex + "] Error clicking 'Show more':", err);
              // If we can't click, we should probably stop trying to load more
              hasMorePosts = false;
              break;
            }

            // Check progress
            var newCount = postList.querySelectorAll(itemSelector).length;
            console.log(`[Chunk ${chunkIndex}] Loaded check: ${currentCount} -> ${newCount} items.`);

            if (newCount === currentCount) {
              consecutiveNoNew++;
              if (consecutiveNoNew > 3) {
                console.warn("[Chunk " + chunkIndex + "] No new posts loaded after 3 clicks. Stopping load.");
                hasMorePosts = false;
                break;
              }
            } else {
              consecutiveNoNew = 0;
            }
            await yieldThread();
          }
        } else {
          // If not loadAll, we just process what is currently there and stop.
          hasMorePosts = false;
        }

        // --- PHASE 2: Expand "...see more" buttons ---
        // Only for the posts currently in the DOM
        console.log("[Chunk " + chunkIndex + "] Phase 2: Expanding see-more buttons...");
        var expanded = 0;
        var maxPasses = 5; // Reduced passes for chunks as there are fewer items

        for (var pass = 0; pass < maxPasses; pass++) {
          await checkState();
          var btns = postList.querySelectorAll('button[aria-label*="See more"]');
          if (btns.length === 0) break;

          for (var s = 0; s < btns.length; s++) {
            await checkState();
            try {
              btns[s].click();
              expanded++;
            } catch (e) { /* ignore click errors */ }

            if ((s + 1) % 20 === 0) await yieldThread();
          }
          await sleep(500);
        }
        console.log("[Chunk " + chunkIndex + "] Expanded " + expanded + " buttons.");


        // --- PHASE 3: Extract Data ---
        var postItems = postList.querySelectorAll(itemSelector);
        var chunkTotal = postItems.length;
        var chunkResults = [];
        console.log("[Chunk " + chunkIndex + "] Phase 3: Extracting " + chunkTotal + " posts...");

        var batchBuffer = [];
        for (var p = 0; p < chunkTotal; p++) {
          await checkState();

          var currentElement = postItems[p];
          if (totalExtracted + p < 5) {
            console.log(`[Extractor Debug] Processing Item #${totalExtracted + p + 1}:`, currentElement);
          }

          var item = parseLi(currentElement);

          if (totalExtracted + p < 5) {
            console.log(`[Extractor Debug] Parsed Data #${totalExtracted + p + 1}:`, item);
          }

          chunkResults.push(item);
          masterResults.push(item);
          batchBuffer.push(item);

          // Yield regular batches to backend/UI
          // SPECIAL CASE: Send the very first post immediately for instant feedback
          if (totalExtracted === 0 && p === 0 && batchBuffer.length > 0) {
            if (onBatch) await onBatch(batchBuffer);
            batchBuffer = [];
            if (onProgress) onProgress(1, "Unknown");
          }
          // Normal batch processing
          else if (batchBuffer.length >= batchSize) {
            if (onBatch) await onBatch(batchBuffer);
            batchBuffer = [];
            if (onProgress) onProgress(totalExtracted + p + 1, "Unknown");
            await yieldThread();
          }
        }

        // Flush remaining in this chunk
        if (batchBuffer.length > 0 && onBatch) {
          await onBatch(batchBuffer);
          batchBuffer = [];
        }

        totalExtracted += chunkTotal;
        if (onProgress) onProgress(totalExtracted, "Unknown");
        console.log("[Chunk " + chunkIndex + "] Extracted " + chunkTotal + " posts.");


        // --- PHASE 4: Cleanup (Memory Management) ---
        if (loadAll) {
          console.log("[Chunk " + chunkIndex + "] Phase 4: Cleaning up DOM...");
          // Remove the processed LIs to free memory.
          // CRITICAL: Be careful not to remove the UL or the "Show more" button container 
          // if it's inside (usually button is usually outside or at end of list).

          // Convert NodeList to Array to avoid live collection issues during remove
          var itemsToRemove = Array.from(postItems);
          for (var i = 0; i < itemsToRemove.length; i++) {
            itemsToRemove[i].remove();
          }
          console.log("[Chunk " + chunkIndex + "] Removed " + itemsToRemove.length + " posts from DOM.");

          // Scroll slightly up to reset scroll position context if needed, 
          // though 'Show more' ensures we are at bottom.
          window.scrollTo(0, document.body.scrollHeight);
          await sleep(8000);
        }

        await yieldThread();
      }

      // ==================================================================
      // PHASE 5: Optional Download (of everything collected)
      // ==================================================================
      console.log("[Done] Fully extracted " + masterResults.length + " posts.");

      if (autoDownload) {
        var jsonStr = JSON.stringify(masterResults, null, 2);
        var blob = new Blob([jsonStr], { type: "application/json" });
        var blobUrl = URL.createObjectURL(blob);
        var anchor = document.createElement("a");
        anchor.href = blobUrl;
        anchor.download = "linkedin_saved_posts_" + new Date().toISOString().slice(0, 10) + ".json";
        document.body.appendChild(anchor);
        anchor.click();
        document.body.removeChild(anchor);
        URL.revokeObjectURL(blobUrl);
        console.log("[Download] JSON file saved.");
      }

      return masterResults;

    } catch (e) {
      // Gracefully handle "stopped by user" — return partial results
      if (e.message && e.message.includes('stopped by user')) {
        console.log("[Extractor] Stopped by user. Returning " + masterResults.length + " partial results.");
        return masterResults;
      }
      // Re-throw unexpected errors
      throw e;
    }
  }

  // -- Expose globally for Chrome extension or console access -------------
  window.extractLinkedInSavedPosts = extractLinkedInSavedPosts;

  console.log("[LinkedIn Extractor] Ready. Call extractLinkedInSavedPosts()");
})();