(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const statPosts = $('statPosts');
  const statScrolls = $('statScrolls');
  const statNew = $('statNew');
  const statDuplicates = $('statDuplicates');
  const btnStart = $('btnStart');
  const btnStop = $('btnStop');
  const btnExport = $('btnExport');
  const btnRefresh = $('btnRefresh');
  const btnClear = $('btnClear');
  const progressBar = $('progressBar');
  const progressFill = $('progressFill');
  const statusMessage = $('statusMessage');

  let activeTabId = null;

  function setStatus(msg, type) {
    statusMessage.textContent = msg;
    statusMessage.className = type || '';
  }

  function sleep(ms) {
    return new Promise(function (r) { setTimeout(r, ms); });
  }

  async function sendMessage(msg) {
    try {
      const response = await chrome.tabs.sendMessage(activeTabId, msg);
      return response;
    } catch (e) {
      return { error: 'Connection lost. Refresh the LinkedIn page and reopen popup.' };
    }
  }

  async function waitForContentScript() {
    var attempts = 0;
    while (attempts < 15) {
      try {
        var resp = await chrome.tabs.sendMessage(activeTabId, { action: 'ping' });
        if (resp && resp.status === 'alive') return true;
      } catch (e) { /* not ready */ }
      attempts++;
      await sleep(400);
    }
    return false;
  }

  function showRunningUI() {
    btnStart.classList.add('hidden');
    btnStop.classList.remove('hidden');
    progressBar.classList.remove('hidden');
    progressFill.classList.add('active');
    btnExport.disabled = true;
  }

  function showStoppedUI() {
    btnStart.classList.remove('hidden');
    btnStop.classList.add('hidden');
    progressFill.classList.remove('active');
    btnExport.disabled = false;
  }

  async function refreshStats() {
    var resp = await sendMessage({ action: 'getStats' });
    if (resp && !resp.error) {
      statPosts.textContent = resp.totalPosts || 0;
      statScrolls.textContent = resp.scrollCount || 0;
      if (resp.isRunning) {
        showRunningUI();
        setStatus('🔄 Capture in progress...');
      }
    } else if (resp && resp.error) {
      setStatus('❌ ' + resp.error, 'error');
    }
  }

  async function init() {
    var tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    var tab = tabs[0];
    activeTabId = tab.id;

    if (!tab.url || tab.url.indexOf('linkedin.com/my-items/saved-posts') === -1) {
      setStatus('⚠️ Navigate to LinkedIn Saved Posts page first.', 'error');
      btnStart.disabled = true;
      btnExport.disabled = true;
      return;
    }

    setStatus('Connecting...');
    var ready = await waitForContentScript();
    if (!ready) {
      setStatus('❌ Content script not loaded. Refresh LinkedIn page, then reopen popup.', 'error');
      btnStart.disabled = true;
      btnExport.disabled = true;
      return;
    }

    setStatus('✅ Connected.');
    refreshStats();
  }

  // ===== Start =====
  btnStart.addEventListener('click', async function () {
    var scrollDelay = parseInt($('scrollDelay').value) || 1500;
    var maxScrolls = parseInt($('maxScrolls').value) || 500;

    var resp = await sendMessage({
      action: 'start',
      scrollDelay: scrollDelay,
      maxScrolls: maxScrolls
    });

    if (resp && resp.error) {
      setStatus('❌ ' + resp.error, 'error');
      return;
    }

    showRunningUI();
    statNew.textContent = '0';
    statDuplicates.textContent = '0';
    progressFill.style.width = '5%';
    setStatus('🔄 Capture started...');
  });

  // ===== Stop =====
  btnStop.addEventListener('click', async function () {
    await sendMessage({ action: 'stop' });
    showStoppedUI();
    setStatus('⏹ Stopped.');
    refreshStats();
  });

  // ===== Export =====
  btnExport.addEventListener('click', async function () {
    btnExport.disabled = true;
    setStatus('📦 Generating HTML file...');

    var postsPerPage = parseInt($('postsPerPage').value) || 10;
    var resp = await sendMessage({ action: 'export', postsPerPage: postsPerPage });

    if (resp && resp.error) {
      setStatus('❌ Export failed: ' + resp.error, 'error');
      btnExport.disabled = false;
      return;
    }

    if (!resp || !resp.html || resp.postCount === 0) {
      setStatus('⚠️ No posts in database. Run capture first.', 'error');
      btnExport.disabled = false;
      return;
    }

    var blob = new Blob([resp.html], { type: 'text/html' });
    var url = URL.createObjectURL(blob);
    var filename = 'linkedin-saved-posts-' + new Date().toISOString().slice(0, 10) + '.html';

    chrome.downloads.download({
      url: url,
      filename: filename,
      saveAs: true
    }, function (downloadId) {
      if (chrome.runtime.lastError) {
        setStatus('❌ Download error: ' + chrome.runtime.lastError.message, 'error');
      } else {
        setStatus('✅ Exported ' + resp.postCount + ' posts!', 'success');
      }
      btnExport.disabled = false;
    });
  });

  // ===== Refresh =====
  btnRefresh.addEventListener('click', function () {
    refreshStats();
    setStatus('🔄 Refreshed.');
  });

  // ===== Clear =====
  btnClear.addEventListener('click', async function () {
    var confirmed = confirm('Delete ALL saved posts from the local database? This cannot be undone.');
    if (!confirmed) return;

    var resp = await sendMessage({ action: 'clearDB' });
    if (resp && resp.error) {
      setStatus('❌ ' + resp.error, 'error');
      return;
    }

    statPosts.textContent = '0';
    statScrolls.textContent = '0';
    statNew.textContent = '0';
    statDuplicates.textContent = '0';
    progressFill.style.width = '0%';
    setStatus('🗑 Database cleared.', 'success');
  });

  // ===== Listen for progress from content script =====
  chrome.runtime.onMessage.addListener(function (message) {
    if (message.type === 'progress') {
      statPosts.textContent = message.totalInDB || 0;
      statScrolls.textContent = message.scrollCount || 0;
      statNew.textContent = message.postsAdded || 0;
      statDuplicates.textContent = message.duplicatesSkipped || 0;
      setStatus('🔄 ' + (message.message || 'Scrolling...'));
      var maxScrolls = parseInt($('maxScrolls').value) || 500;
      var pct = Math.min(95, Math.round((message.scrollCount / maxScrolls) * 100));
      progressFill.style.width = pct + '%';
    }

    if (message.type === 'complete') {
      statPosts.textContent = message.totalPosts || 0;
      statScrolls.textContent = message.scrollCount || 0;
      statNew.textContent = message.newPosts || 0;
      statDuplicates.textContent = message.duplicates || 0;
      progressFill.style.width = '100%';
      setStatus('✅ Done! ' + message.totalPosts + ' posts captured.', 'success');
      showStoppedUI();
    }

    if (message.type === 'error') {
      setStatus('❌ ' + message.error, 'error');
      showStoppedUI();
    }
  });

  // ===== Init =====
  init();
})();