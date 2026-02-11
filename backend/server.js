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

// Create tables if they don't exist
db.serialize(() => {
    db.run(`CREATE TABLE IF NOT EXISTS posts (
        id TEXT PRIMARY KEY,
        postUrl TEXT,
        author TEXT,
        text TEXT,
        timestamp TEXT,
        json TEXT
    )`);

    db.run(`CREATE TABLE IF NOT EXISTS logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        type TEXT NOT NULL,
        message TEXT,
        data TEXT,
        timestamp TEXT NOT NULL,
        sessionId TEXT,
        url TEXT,
        userAgent TEXT
    )`);

    db.run(`CREATE TABLE IF NOT EXISTS raw_html_posts (
        urn TEXT PRIMARY KEY,
        htmlContent TEXT,
        innerHTML TEXT,
        textContent TEXT,
        timestamp TEXT,
        savedAt INTEGER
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

// =====================================================
// RAW HTML POSTS API
// =====================================================

app.post('/raw-html-posts', (req, res) => {
    const { urn, htmlContent, innerHTML, textContent, timestamp, savedAt } = req.body;

    if (!urn) {
        return res.status(400).json({ status: 'error', message: 'Missing URN' });
    }

    const stmt = db.prepare(
        "INSERT OR REPLACE INTO raw_html_posts (urn, htmlContent, innerHTML, textContent, timestamp, savedAt) VALUES (?, ?, ?, ?, ?, ?)"
    );
    stmt.run(urn, htmlContent || '', innerHTML || '', textContent || '', timestamp || new Date().toISOString(), savedAt || Date.now(), function (err) {
        if (err) {
            console.error("[SERVER] Error inserting raw HTML post:", err);
            return res.status(500).json({ status: 'error', message: 'Database error' });
        }
        res.status(200).json({ status: 'ok', urn: urn });
    });
    stmt.finalize();
});

app.get('/raw-html-posts/count', (req, res) => {
    db.get("SELECT COUNT(*) as count FROM raw_html_posts", [], (err, row) => {
        if (err) {
            return res.status(500).json({ error: 'Database error' });
        }
        res.status(200).json({ count: row.count });
    });
});

// =====================================================
// LOGS API
// =====================================================

// POST /logs — add a log entry
app.post('/logs', (req, res) => {
    const { type, message, data, sessionId, url, userAgent } = req.body;
    const timestamp = req.body.timestamp || new Date().toISOString();
    const dataStr = typeof data === 'object' ? JSON.stringify(data) : (data || '');

    const stmt = db.prepare(
        "INSERT INTO logs (type, message, data, timestamp, sessionId, url, userAgent) VALUES (?, ?, ?, ?, ?, ?, ?)"
    );
    stmt.run(type || 'info', message || '', dataStr, timestamp, sessionId || '', url || '', userAgent || '', function (err) {
        if (err) {
            console.error("[SERVER] Error inserting log:", err);
            return res.status(500).json({ status: 'error', message: 'Database error' });
        }
        res.status(200).json({ status: 'ok', id: this.lastID });
    });
    stmt.finalize();
});

// GET /logs — retrieve logs with optional filters
app.get('/logs', (req, res) => {
    const { type, limit, since } = req.query;
    let sql = "SELECT * FROM logs";
    const params = [];
    const conditions = [];

    if (type) {
        conditions.push("type = ?");
        params.push(type);
    }
    if (since) {
        conditions.push("timestamp >= ?");
        params.push(since);
    }

    if (conditions.length > 0) {
        sql += " WHERE " + conditions.join(" AND ");
    }

    sql += " ORDER BY timestamp DESC";

    if (limit) {
        sql += " LIMIT ?";
        params.push(parseInt(limit, 10));
    }

    db.all(sql, params, (err, rows) => {
        if (err) {
            console.error("[SERVER] Error fetching logs:", err);
            return res.status(500).json({ error: 'Database error' });
        }
        // Parse data field back to object
        const logs = rows.map(row => ({
            ...row,
            data: row.data ? (() => { try { return JSON.parse(row.data); } catch { return row.data; } })() : {}
        }));
        res.status(200).json(logs);
    });
});

// GET /logs/stats — return counts for last N hours
app.get('/logs/stats', (req, res) => {
    const hoursBack = parseInt(req.query.hours || '24', 10);
    const cutoff = new Date(Date.now() - hoursBack * 60 * 60 * 1000).toISOString();

    db.all(
        "SELECT type, COUNT(*) as count FROM logs WHERE timestamp >= ? GROUP BY type",
        [cutoff],
        (err, rows) => {
            if (err) {
                console.error("[SERVER] Error fetching log stats:", err);
                return res.status(500).json({ error: 'Database error' });
            }
            const stats = { total: 0, errors: 0, crashes: 0, warnings: 0, reloads: 0 };
            rows.forEach(row => {
                stats.total += row.count;
                if (row.type === 'error') stats.errors = row.count;
                if (row.type === 'crash') stats.crashes = row.count;
                if (row.type === 'warning') stats.warnings = row.count;
                if (row.type === 'reload') stats.reloads = row.count;
            });
            res.status(200).json(stats);
        }
    );
});

// DELETE /logs — clear all logs
app.delete('/logs', (req, res) => {
    db.run("DELETE FROM logs", [], function (err) {
        if (err) {
            console.error("[SERVER] Error clearing logs:", err);
            return res.status(500).json({ error: 'Database error' });
        }
        console.log(`[SERVER] Cleared ${this.changes} logs`);
        res.status(200).json({ status: 'ok', deleted: this.changes });
    });
});

app.listen(PORT, () => {
    console.log(`🚀 Storage Backend running at http://localhost:${PORT}`);
    console.log(`Using Database: ${dbPath}`);
});