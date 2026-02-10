# LinkedIn Tracking System Analysis — `ember-cli-pemberly-tracking`

## Overview

LinkedIn's client-side tracking is built on an Ember.js addon called **`ember-cli-pemberly-tracking`**. It defines a central registry of **3,478 "tracking specs"** (AMD module `tracking-specs`) — each representing a UI component LinkedIn wants to measure for impressions and interactions.

The console warnings (`interactionType undefined. Please verify that your tracking spec interactionType is supported`) are validation messages emitted when a spec's `interactionType` is `undefined`, indicating a potential misconfiguration.

---

## Tracking Spec Variables

### `viewId` — Numeric View Category

| Type | Range | Unique Values |
|------|-------|---------------|
| `number` | 0–42 | 39 |

Groups related views/components into categories. The mapping observed:

| viewId | Category | Example viewNames |
|--------|----------|-------------------|
| 0 | Feed components | `feed-insight`, `feed-storyline`, `post`, `broadcast-share-post` |
| 5 | Job detail | `job-detail-page` |
| 6 | Job cards | `job-card` |
| 7 | Job carousel | `job-carousel-card` |
| 8 | Job updates | `job-update` |
| 9 | Recommended jobs | `recommended-jobs-carousel-card` |
| 10 | Recent jobs | `recently-posted-jobs-entity` |
| 11 | Applied jobs | `applied-job-card` |
| 12 | Job actions | `job-aggregate-action` |
| 13 | Search queries | `search-query-item` |
| 14 | Search recents | `search-recent-entity-item` |
| 24 | Search entity results | `search-entity-result-content-a-template`, `search-entity-result-content-b-template` |

---

### `viewName` — Unique Component Identifier

| Type | Example |
|------|---------|
| `string` | `"search-entity-result-content-a-template"` |

The unique, human-readable key for a trackable component. This value is transmitted in the `viewHierarchy` array of outbound tracking payloads. Maps 1:1 to a DOM component that LinkedIn instruments for tracking.

---

### `impressionThresholds` — Visibility Rules for Firing Impressions

| Type | Specs with thresholds | Specs without |
|------|-----------------------|---------------|
| `Array<Object>` | 1,124 | 2,354 |

Each threshold object has three fields:

| Field | Type | Description |
|-------|------|-------------|
| `minDurationMs` | `number` | Minimum time (ms) the element must be visible before an impression fires |
| `minVisibilityPercentage` | `number` (0–1) | Minimum fraction of the element that must be in the viewport |
| `triggerOnStart` | `boolean` | If `true`, fire the impression immediately when threshold is first crossed; if `false`, wait for `minDurationMs` |

#### Threshold Distribution

| Configuration | Count | Use Case |
|---------------|-------|----------|
| `300ms / 50% / triggerOnStart=false` | 946 | Standard impression — element must be half-visible for 300ms |
| `0ms / 1% / triggerOnStart=true` | 72 | Instant fire — track the moment even a sliver appears |
| `0ms / 10% / triggerOnStart=true` | 58 | Near-instant fire for slightly more visible elements |
| `300ms / 1% / triggerOnStart=false` | 26 | Delayed fire with minimal visibility requirement |
| `0ms / 50% / triggerOnStart=false` | 15 | Immediate eligibility but no forced instant fire |
| `0ms / 50% / triggerOnStart=true` | 4 | Instant fire at 50% visibility |
| `0ms / 1% / triggerOnStart=false` | 3 | Minimal threshold, no instant trigger |

**Example (search result):**
```json
{
  "minDurationMs": 300,
  "minVisibilityPercentage": 0.5,
  "triggerOnStart": false
}
```

---

### `interactionTypes` — User Gesture Types to Track

| Type | Total specs using |
|------|-------------------|
| `Array<number>` | 2,663 (with at least one type) |

Numeric enum values for the gestures a component should track:

| Value | Inferred Meaning | Spec Count | Example viewNames |
|-------|-------------------|------------|-------------------|
| 0 | Page-level view | 1 | `profile-top-level` |
| 1 | SHORT_PRESS / Click | 2,568 | `feed-insight`, `post`, `feed-storyline` |
| 2 | LONG_PRESS | 11 | `reaction-button`, `search-entity-result-content-a-template` |
| 3 | Secondary reaction action | 4 | `reaction-button`, `comment-reaction-button` |
| 4 | Text input focus | 8 | `search-global-typeahead-input`, `premium-generated-message-intent-input` |
| 5 | Text field change / edit | 97 | `school-name-single-line-text-input`, `top-card-edit-first-name-single-line-text-input` |
| 6 | Unknown (rare) | 1 | — |
| 7 | Toggle / switch | 4 | `premium-coach-option`, reaction buttons |
| 8 | Select / dropdown | 4 | Reaction buttons |
| 11 | Scroll-into-view (speculative) | 2 | — |
| 14 | Specialized (rare) | 1 | — |

**Confirmed via live monitoring:** Clicking a post fires `interactionType: "SHORT_PRESS"` (maps to enum `1`).

#### Common Combinations

| interactionTypes | Count | Interpretation |
|------------------|-------|----------------|
| `[1]` | 2,541 | Click-only tracking |
| `[]` | 815 | Impression-only (no interactions tracked) |
| `[5]` | 90 | Text input tracking only |
| `[1, 2]` | 7 | Click + long-press |
| `[1, 2, 3]` | 4 | Click + long-press + secondary action |
| `[1, 4]` | 4 | Click + focus |
| `[1, 5]` | 3 | Click + text change |
| `[1, 4, 5]` | 3 | Click + focus + text change |

---

### `manualFireReasons` — Platform-Specific Trigger Codes

| Type | Structure |
|------|-----------|
| `Object` | `{ webReasons: number[], androidReasons: number[], iOSReasons: number[] }` |

Numeric reason codes that allow impressions/interactions to be **manually fired by code** (instead of by the IntersectionObserver). Keyed per platform because each client has different triggering mechanisms.

#### Unique Reason Values by Platform

| Platform | Values |
|----------|--------|
| Web | 4, 8, 9, 10, 13, 14, 15, 16, 20 |
| Android | 4, 5, 8, 10, 13, 14, 15, 16, 18, 19, 20 |
| iOS | 4, 6, 7, 8, 10, 13, 14, 15, 16, 18, 20 |

#### Web Reason Code Examples

| Code | Example viewNames | Inferred Purpose |
|------|-------------------|------------------|
| 8 | `feed-insight`, `feed-storyline` | Feed component lifecycle |
| 15 | `search-query-clarification-title`, `search-entity-result-*` | Search action migration |
| 16 | `feed-insight`, `feed-storyline` | Feed component destruction/unload |
| 14 | `share-update-sharebox-state`, `share-sharebox-interaction` | Share flow events |
| 10 | `job-details-commitments-show-more` | Job detail interactions |
| 20 | `sponsored-webview`, `qualtrics-survey-open` | External content / surveys |

---

### `actionTypeToLegacyControlName` — Backward Compatibility Mapping

| Type | Specs with non-empty mapping |
|------|------------------------------|
| `Object` | ~30 |

Maps modern action type strings to legacy tracking control names for backward-compatible analytics pipelines.

**Examples:**

| viewName | Action Type | Legacy Control Name |
|----------|------------|---------------------|
| `newsletter-subscribe-button` | `subscribeNewsletter` | `subscribe_newsletter` |
| `newsletter-subscribe-button` | `unsubscribeNewsletter` | `unsubscribe_newsletter` |
| `onboarding-birthday-collection-completion` | `SKIP` | `skip` |
| `onboarding-birthday-collection-completion` | `CONTINUE` | `continue` |

---

### `shouldAllowEmptyViewSpec` — Empty Context Tolerance

| Type | `true` | `false` |
|------|---------|----------|
| `boolean` | 20 | 3,458 |

When `false` (default), the tracking event will **not fire** if the view's data context is empty. When `true`, the event fires regardless — used for wrapper/container components where content may not be loaded yet.

---

### `multiImpressionThresholdCues` — Multi-Level Impression Tracking

| Type | Specs using it |
|------|----------------|
| `Array` | Very few (most are empty `[]`) |

Enables firing separate impression events at different visibility thresholds (e.g., fire once at 25% visible, again at 75% visible). Utilizes the `handleMultiThresholdObserverEntries` utility which tracks `percentVisibleToFire` per threshold level and records exit events with duration and bounding rect data.

---

## Data Flow Architecture

### 1. Registration
When a component renders, the `track-impression` Ember modifier registers the DOM element with the `ViewportElementManager`, which creates an `IntersectionObserver` configured with the spec's thresholds.

The `getWatcherRootMargin` function configures the observer's root margin from optional viewport offset settings.

### 2. Visibility Detection
The `IntersectionObserver` fires callbacks when the element's visibility crosses the configured `minVisibilityPercentage`. A timer enforces the `minDurationMs` requirement before the impression is considered valid.

### 3. Impression Firing
Once thresholds are met, `TrackingClient.fireImpression()` is called with a payload containing:

```json
{
  "viewHierarchy": ["search-entity-result-content-a-template"],
  "viewDurationInMilliseconds": 23291,
  "contentViewFraction": 1,
  "manualFireReason": "EMBER_CLI_PEMBERLY_TRACKING",
  "width": 456,
  "height": 174,
  "impressionTime": 1770634937620,
  "contentTrackingId": "PoOC1NvZRZiXwQ6/HfkkUw==",
  "isShadowEvent": false
}
```

This generates high-level events like `FeedImpressionEvent` and `GenericImpressionEvent`.

### 4. Interaction Firing
User gestures trigger `TrackingClient.fireInteraction()`:

```json
{
  "interactionType": "SHORT_PRESS",
  "viewHierarchy": ["search-entity-result-content-b-template"],
  "manualFireReason": "SEARCH_ACTION_V2_EVENT_MIGRATION",
  "actionType": "VIEW_ENTITY",
  "contentTrackingId": "1vh6+Bl5Qqab1UAQatcjjA==",
  "isShadowEvent": true
}
```

Shadow events (`isShadowEvent: true`) are duplicates fired for backward compatibility with legacy tracking pipelines.

### 5. Transport

| Channel | Endpoint | Batching | Compression |
|---------|----------|----------|-------------|
| Default | `li/track` (obfuscated as `/5oGREoa8mZFc6`) | Yes — up to 29 events per batch | Enabled |
| Sponsored | `li/tscp/sct` | No — real-time per event | Enabled |

Both channels have retry configs with up to 4 attempts for a wide range of HTTP error status codes (401–511).

Additional endpoints:
- `/rest/trackObserveApi/trackObserve` — Server-side tracking correlation
- `/sensorCollect/?action=reportMetrics` — Performance / Real User Monitoring (RUM) metrics
- `/realtime/realtimeFrontendClientConnectivityTracking?action=sendHeartbeat` — Connection heartbeats

---

## Event Types Observed

| Event Name | Description |
|------------|-------------|
| `FeedImpressionEvent` | Impression for feed content items (posts, articles) |
| `GenericImpressionEvent` | Impression for non-feed components |
| `PremiumUpsellImpressionEvent` | Premium upsell banner impressions |
| `LegoWidgetImpressionEvent` | Widget/module impressions |
| `MessengerEntryPointImpressionEvent` | Messaging UI impressions |
| `ControlInteractionEvent` | Generic control interactions |
| `SearchActionV2Event` | Search-related user actions |
| `GenericActionEvent` | Generic user actions |
| `PageViewHeartbeatEvent` | Periodic heartbeat during page view |
| `PageLoadStartEvent` / `PageLoadEndEvent` | Page load lifecycle |
| `ViewLoadEvent` | View/route load |
| `ResourceLoadEvent` | Asset/API load |
| `MediaAskToRenderEvent` / `MediaRenderedEvent` | Media rendering lifecycle |
| `MediaExitEvent` | Media component exit/unload |
| `PageVisibilityChangeEvent` | Tab focus/blur |
| `RealUserMonitoringEvent` | Performance measurement |
| `FeaturePerformanceMeasurementEvent` | Feature-level performance |
| `FeatureDegradationMetricEvent` | Feature degradation/failure |
| `JavaScriptErrorEvent` | Client-side JS errors |

---

## Key Internal Modules

| Module Path | Purpose |
|-------------|---------|
| `tracking-specs` | Central registry of all 3,478 tracking specs |
| `impression-keys` | Impression key constants (e.g., `d_impression_3pp_multithreshold`) |
| `@linkedin/tracking-utils` | Shared tracking utilities |
| `ember-cli-pemberly-tracking/-private-core-ext/state/client` | `TrackingClient` class — fires impressions, interactions, events |
| `ember-cli-pemberly-tracking/-private-core-ext/state/viewport-element-manager` | `ViewportElementManager` — manages IntersectionObservers |
| `ember-cli-pemberly-tracking/-private-core-ext/state/multi-threshold-utils` | Multi-threshold impression handling |
| `ember-cli-pemberly-tracking/-private-core-ext/resolve-config` | Configuration resolution (root margins, etc.) |
| `ember-cli-pemberly-tracking/modifiers/track-impression` | Ember modifier for impression tracking |
| `ember-cli-pemberly-tracking/modifiers/track-interaction` | Ember modifier for interaction tracking |
| `ember-cli-pemberly-tracking/factories` | Factory classes: `BrowserTransporter`, `EmberTrackingClient`, `Jet`, `Rum`, etc. |

### TrackingClient Methods

| Method | Purpose |
|--------|---------|
| `fireImpression()` | Send impression event |
| `fireInteraction()` | Send interaction/gesture event |
| `fireEvent()` | Send generic tracking event |
| `firePVE()` | Send page view event |
| `fireBPRClientRenderEvent()` | BigPipe render tracking |
| `fireEnvelope()` | Low-level event envelope |
| `fireCIE()` | Control interaction event |
| `fireExternalNavigationEvent()` | External link navigation |
| `navigated()` / `startNavigation()` / `completeNavigation()` | Route transition tracking |
| `pageVisibilityChanged()` | Tab visibility changes |
| `getTrackingCode()` | Retrieve current tracking code |

---

## Third-Party Tracking Pixels

The page also includes multiple hidden `<img>` elements with class `third-party-tracking-pixel` — standard 1x1 pixel beacons for cross-platform ad attribution and analytics.

---

## Summary

These variables form LinkedIn's comprehensive **impression and interaction analytics pipeline**. They measure:

- **What you see** — via IntersectionObserver + configurable visibility thresholds
- **How long you see it** — via duration timers (`minDurationMs`)
- **What you interact with** — via gesture type tracking (click, long-press, focus, text input)
- **Where it is** — via list position, element dimensions, page context

All telemetry is batched and sent to LinkedIn's backend to power feed ranking, ad measurement, engagement metrics, A/B testing, and product analytics.
