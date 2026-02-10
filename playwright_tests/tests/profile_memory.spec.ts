import { test, expect, chromium } from '@playwright/test';
import { fileURLToPath } from 'url';
import path from 'path';

// This test assumes you might need to login manually the first time
// We will use a persistent context to save the login state
const userDataDir = path.join(__dirname, '../../test-user-data');

const fs = require('fs');

test.describe('Memory Profiling', () => {
    test('Monitor Memory Usage during Scrolling (Popup Logic)', async ({ }, testInfo) => {
        test.setTimeout(300000); // 5 minutes

        // Launch persistent context
        const extensionPath = path.resolve(__dirname, '../../'); // Resolve absolute path
        const context = await chromium.launchPersistentContext(userDataDir, {
            headless: false,
            args: [
                `--disable-extensions-except=${extensionPath}`,
                `--load-extension=${extensionPath}`
            ]
        });

        const page = await context.newPage();

        // Navigate to LinkedIn Saved Posts
        await page.goto('https://www.linkedin.com/my-items/saved-posts/');

        // Check if logged in locally
        if (page.url().includes('login') || page.url().includes('signup')) {
            console.log('Please log in manually in the browser window...');
            await page.waitForURL('**/my-items/saved-posts/**', { timeout: 0 });
        }

        console.log('Starting Memory Profiling (Popup Logic Simulation)...');

        // Access CDP Session
        const client = await context.newCDPSession(page);
        await client.send('Performance.enable');

        // 1. INJECT POPUP LOGIC (defineExtractor)
        // We mock chrome.runtime because we are running in Main World
        await page.evaluate(() => {
            window.mockChromeRuntime = {
                sendMessage: (msg, cb) => {
                    console.log('Mock sendMessage:', msg);
                    if (cb) cb({ success: true });
                }
            };

            // --- POPUP.JS CODE INJECTION START ---
            window.defineExtractor = function () {
                class RingBuffer {
                    constructor(capacity) {
                        this.buffer = new Array(capacity);
                        this.capacity = capacity;
                        this.count = 0;
                        this.writePtr = 0;
                    }

                    add(item) {
                        this.buffer[this.writePtr] = item;
                        this.writePtr = (this.writePtr + 1) % this.capacity;
                        if (this.count < this.capacity) {
                            this.count++;
                        }
                    }

                    isFull() {
                        return this.count === this.capacity;
                    }

                    flush() {
                        const items = [];
                        for (let i = 0; i < this.capacity; i++) {
                            if (this.buffer[i]) items.push(this.buffer[i]);
                        }

                        // Reset
                        this.buffer = new Array(this.capacity);
                        this.count = 0;
                        this.writePtr = 0;

                        return items;
                    }
                }

                // Global Ring Buffer Instance
                window.postRingBuffer = new RingBuffer(10);

                window.cleanupDOM = function () {
                    const MAX_DOM_ELEMENTS = 50;
                    let postElements = document.querySelectorAll('ul[role="list"] > li');

                    if (postElements.length === 0) {
                        const fallbackSelectors = [
                            'li.reusable-search__result-container',
                            '.entity-result',
                            'ul[role="list"] > li'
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
                        const removeCount = postElements.length - MAX_DOM_ELEMENTS;
                        // Remove from the beginning (top of the list)
                        for (let i = 0; i < removeCount; i++) {
                            postElements[i].remove();
                        }
                    }
                };

                window.extractAndSavePosts = function () {
                    return new Promise((resolve) => {
                        // 0. Cleanup DOM first
                        if (window.cleanupDOM) window.cleanupDOM();

                        // 1. Extract posts
                        const posts = [];
                        const postSelectors = [
                            'li.reusable-search__result-container',
                            '.entity-result',
                            'ul[role="list"] > li'
                        ];

                        let postElements = [];
                        for (const selector of postSelectors) {
                            postElements = document.querySelectorAll(selector);
                            if (postElements.length > 0) break;
                        }

                        postElements.forEach((postElement) => {
                            try {
                                const data = {
                                    extractedAt: new Date().toISOString(),
                                    author: '', authorTitle: '', authorUrl: '', postText: '', postUrl: '',
                                    timestamp: '', hashtags: []
                                };

                                // NOTE: Simplified extraction for brevity in test, capturing references is key
                                const contentActorElement = postElement.querySelector('.entity-result__content-actor');
                                if (contentActorElement) {
                                    data.author = contentActorElement.textContent.trim();
                                }

                                // Add to Ring Buffer 
                                window.postRingBuffer.add(data);
                                posts.push(data);

                                // Check flush
                                if (window.postRingBuffer.isFull()) {
                                    const batch = window.postRingBuffer.flush();
                                    // Use Mocked Runtime
                                    window.mockChromeRuntime.sendMessage({ action: 'SAVE_BATCH', posts: batch });
                                }

                            } catch (error) {
                                console.error('Error extracting post:', error);
                            }
                        });

                        resolve({ newCount: posts.length });
                    });
                };
            }
            // --- POPUP.JS CODE INJECTION END ---

            // Execute definition
            window.defineExtractor();
        });

        const startTime = Date.now();
        const duration = 60 * 1000; // 60 seconds

        // 2. START SCROLL LOOP
        // Using page.evaluate to run the loop inside the page
        const loopPromise = page.evaluate(async (durationMs) => {
            const start = Date.now();
            window.isLoopActive = true;
            console.log("Starting Loop in Page...");

            while (Date.now() - start < durationMs && window.isLoopActive) {
                // Extract
                if (window.extractAndSavePosts) {
                    await window.extractAndSavePosts();
                }

                // Scroll
                window.scrollBy(0, window.innerHeight);

                // Wait
                await new Promise(r => setTimeout(r, 2000));
            }
            console.log("Loop finished.");
        }, duration);


        // 3. MONITOR MEMORY OVER TIME
        const metrics = [];
        while (Date.now() - startTime < duration) {
            const performanceMetrics = await client.send('Performance.getMetrics');
            const jsHeapSize = performanceMetrics.metrics.find(m => m.name === 'JSHeapUsedSize')?.value;
            const domNodes = performanceMetrics.metrics.find(m => m.name === 'Nodes')?.value;

            const currentDOMCount = await page.evaluate(() => document.getElementsByTagName('*').length);
            const consoleMemory = await page.evaluate(() => {
                // @ts-ignore
                return performance.memory ? performance.memory.usedJSHeapSize : 0;
            });

            console.log(`[${Date.now() - startTime}ms] JS Heap: ${(consoleMemory / 1024 / 1024).toFixed(2)} MB | DOM Nodes: ${currentDOMCount}`);

            await page.waitForTimeout(2000);
        }

        await loopPromise; // Wait for loop to finish

        console.log('Profiling time complete. Taking Heap Snapshot...');

        // 4. CAPTURE HEAP SNAPSHOT
        // We need to stream the snapshot chunks to a file
        const snapshotPath = path.join(__dirname, '../../memory_profile.heapsnapshot');
        const snapshotStream = fs.createWriteStream(snapshotPath);

        client.on('HeapProfiler.addHeapSnapshotChunk', (event) => {
            snapshotStream.write(event.chunk);
        });

        await client.send('HeapProfiler.takeHeapSnapshot', { reportProgress: false });

        // Wait for a bit to ensure stream finishes (though takeHeapSnapshot usually waits?)
        // Actually takeHeapSnapshot returns when it started? Protocol says: 
        // "Chunks are sent via addHeapSnapshotChunk event. request finishes when snapshot is done."
        // We should await the command.

        console.log(`Heap Snapshot saved to: ${snapshotPath}`);
        snapshotStream.end();
    });
});
