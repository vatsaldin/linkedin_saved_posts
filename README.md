# LinkedIn Saved Posts Exporter - v2.2.0

## What's New in v2.2.0

Updated the extraction logic to use the `entity-result__content-actor` class for better author extraction from LinkedIn's saved posts page.

### Key Selectors Used

Based on LinkedIn's DOM structure:

- **Author Info**: `div.entity-result__content-actor` - Contains the original post author details
  - Full class: `entity-result__content-actor pt0 t-12 t-black--light`
  - Typically contains "Author Name • Title/Description" format
- **Container**: `div.linked-area.flex-1` - Contains all post content
- **Post Text**: `p.entity-result__content-summary` - The actual text paragraph
- **Parent context**: Each post is wrapped in a `<li>` element within `ul[role="list"]`

### JavaScript Extraction Pattern

```javascript
// Get author from content-actor element
const contentActorElement = postElement.querySelector('.entity-result__content-actor');
if (contentActorElement) {
  const actorText = contentActorElement.textContent.trim();
  // Parse "Author Name • Title" format
  const parts = actorText.split(/[•·|]/);
  const authorName = parts[0]?.trim();
  const authorTitle = parts.slice(1).join(' ').trim();
}

// Get all post content elements
const postElements = document.querySelectorAll('ul[role="list"] > li');

// Extract text from each post
const postTexts = Array.from(postElements).map(element => {
  const paragraph = element.querySelector('p.entity-result__content-summary');
  return paragraph ? paragraph.innerText : element.innerText;
});
```

## Installation

1. Open Chrome and go to `chrome://extensions/`
2. Enable "Developer mode" (toggle in top right)
3. Click "Load unpacked"
4. Select the folder containing these files
5. Navigate to LinkedIn saved posts page: https://www.linkedin.com/my-items/saved-posts/
6. Click the extension icon in your browser toolbar

## Usage

1. Go to your LinkedIn saved posts page
2. Click the extension icon
3. Click "Extract Visible Posts" to get posts currently visible
4. Or click "Auto-Scroll & Extract All" to automatically scroll and get all posts
5. Export in your preferred format (JSON, CSV, or Markdown)

## Files Included

- `manifest.json` - Extension configuration
- `popup.html` - Extension popup UI
- `popup.js` - Main extraction logic with updated selectors
- `content.js` - Content script with floating button (alternative interface)
- `README.md` - This file

## Troubleshooting

If you're getting 0 posts or empty author fields:

1. **Open DevTools Console** (F12) while on LinkedIn saved posts page
2. Click the extension and try extracting
3. Look for console messages that show:
   - "Found content actor text: ..."
   - "Found X posts using selector: ..."
   - "Total posts extracted: X"
   
If you see "Total posts extracted: 0":
- LinkedIn may have changed their HTML structure again
- Try scrolling down manually first, then extract
- Check that you're on the correct page (/my-items/saved-posts/)

## Manual Testing

You can test the selectors in your browser console:

```javascript
// Test if content-actor elements are found (for author info)
document.querySelectorAll('.entity-result__content-actor').length

// Get first author info
document.querySelector('.entity-result__content-actor')?.textContent.trim()

// Test if posts are found
document.querySelectorAll('ul[role="list"] > li').length

// Get first post text
document.querySelector('p.entity-result__content-summary')?.innerText
```

## Version History

- **v2.2.0** - Added extraction from `entity-result__content-actor` class for better author details
- **v2.1.0** - Updated to use recommended LinkedIn selectors (div.linked-area.flex-1, p.entity-result__content-summary)
- **v2.0.0** - Added async/await, better error handling, multiple extraction strategies
- **v1.0.0** - Initial release
