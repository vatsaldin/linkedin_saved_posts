const express = require('express');
const cors = require('cors');
const sqlite3 = require('sqlite3').verbose();
const path = require('path');

const app = express();
const PORT = 3000;

// Enable CORS so your extension can talk to localhost
app.use(cors());
app.use(express.json({ limit: '10mb' }));

// Initialize SQLite Database
const dbPath = path.resolve(__dirname, 'linkedin_posts.db');
const db = new sqlite3.Database(dbPath, (err) => {
    if (err) {
        console.error('Could not connect to database', err);
    } else {
        console.log('Connected to SQLite database');
    }
});

// Create table if it doesn't exist
db.serialize(() => {
    db.run(`CREATE TABLE IF NOT EXISTS posts (
        id TEXT PRIMARY KEY,
        postUrl TEXT,
        author TEXT,
        text TEXT,
        timestamp TEXT,
        json TEXT
    )`);
});

let postCounter = 0;

// Helper to check if URL exists
const checkUrlExists = (url) => {
    return new Promise((resolve, reject) => {
        db.get("SELECT postUrl FROM posts WHERE postUrl = ?", [url], (err, row) => {
            if (err) reject(err);
            else resolve(!!row);
        });
    });
};

app.post('/posts', (req, res) => {
    const post = req.body;
    postCounter++;

    const id = post.id || post.postUrl; // Fallback to URL if ID is missing
    const postUrl = post.postUrl;
    const author = post.author || 'Unknown';
    const text = post.text || '';
    const timestamp = new Date().toISOString();
    const json = JSON.stringify(post);

    if (!id || !postUrl) {
        return res.status(400).json({ status: 'error', message: 'Missing ID or PostURL' });
    }

    const stmt = db.prepare("INSERT OR IGNORE INTO posts (id, postUrl, author, text, timestamp, json) VALUES (?, ?, ?, ?, ?, ?)");
    stmt.run(id, postUrl, author, text, timestamp, json, function (err) {
        if (err) {
            console.error("Error inserting post:", err);
            return res.status(500).json({ status: 'error', message: 'Database error' });
        }

        // Check if a row was actually inserted (changes > 0)
        // or if it was ignored (changes == 0) because it already existed
        const status = this.changes > 0 ? 'saved' : 'ignored_duplicate';

        console.log(`[SERVER] Post #${postCounter}: ${status} (${author})`);
        res.status(200).json({ status: 'success', action: status, received: postCounter });
    });
    stmt.finalize();
});

app.get('/posts/urls', (req, res) => {
    db.all("SELECT postUrl FROM posts", [], (err, rows) => {
        if (err) {
            console.error("Error fetching URLs:", err);
            res.status(500).json({ error: 'Database error' });
            return;
        }
        const urls = rows.map(row => row.postUrl);
        console.log(`[SERVER] Sending ${urls.length} known URLs to client`);
        res.status(200).json(urls);
    });
});

// GET all posts (for the viewer page)
app.get('/posts', (req, res) => {
    db.all("SELECT id, postUrl, author, text, timestamp FROM posts ORDER BY timestamp DESC", [], (err, rows) => {
        if (err) {
            console.error("Error fetching posts:", err);
            return res.status(500).json({ error: 'Database error' });
        }
        res.status(200).json(rows);
    });
});

// Serve the viewer page
app.get('/viewer', (req, res) => {
    res.sendFile(path.join(__dirname, 'viewer.html'));
});

// Redirect root to viewer
app.get('/', (req, res) => {
    res.redirect('/viewer');
});

app.listen(PORT, () => {
    console.log(`🚀 Storage Backend running at http://localhost:${PORT}`);
    console.log(`Using Database: ${dbPath}`);
});