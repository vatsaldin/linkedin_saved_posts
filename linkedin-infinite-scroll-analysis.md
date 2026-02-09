# LinkedIn Infinite Scroll — Complete Technical Analysis

## 1. API Endpoint

LinkedIn uses a **Voyager GraphQL API** endpoint:

```
GET /voyager/api/graphql
```

Full base URL: `https://www.linkedin.com/voyager/api/graphql`

The specific **query ID** used for the Saved Posts page is:

```
voyagerSearchDashClusters.ef3d0937fb65bd7812e32e5a85028e79
```

---

## 2. Query Parameters (RestLI Encoding)

Parameters are passed as URL query params using LinkedIn's **RestLI encoding format** (not standard JSON or URL encoding). RestLI encodes objects with parentheses instead of braces, e.g., `(a:1,b:(c:test))`.

The two main query parameters are:

### `variables` — Contains the pagination state:

- **`start`** (integer): The offset/cursor for pagination. Starts at 0 and increments by **10** (the page size) on each subsequent request: `0 → 10 → 20 → 30 → 40 ...`
- **`paginationToken`** (string): A Base64-encoded cursor token. When decoded, it contains an activity URN + timestamp, e.g., `urn:li:activity:7426245633323384832-1770564980926`. This represents the last item on the previous page (the activity ID and a Unix timestamp in milliseconds).
- **`query`** — A nested object containing:
  - `flagshipSearchIntent`: `SEARCH_MY_ITEMS_SAVED_POSTS`

### `queryId` — The GraphQL query identifier:

```
voyagerSearchDashClusters.ef3d0937fb65bd7812e32e5a85028e79
```

### Example URL pattern:

```
/voyager/api/graphql?variables=(start:10,paginationToken:<base64>,query:(flagshipSearchIntent:SEARCH_MY_ITEMS_SAVED_POSTS))&queryId=voyagerSearchDashClusters.ef3d0937fb65bd7812e32e5a85028e79
```

---

## 3. HTTP Request Details

**Method:** `GET`

**Custom Headers sent with each request:**

| Header                      | Purpose                                                  |
| --------------------------- | -------------------------------------------------------- |
| `csrf-token`                | CSRF protection token                                    |
| `x-li-lang`                 | User's language preference                               |
| `x-li-track`                | Client tracking/telemetry info                           |
| `x-li-page-instance`        | Page instance identifier for session tracking            |
| `x-restli-protocol-version` | RestLI protocol version                                  |
| `accept`                    | `application/vnd.linkedin.normalized+json+2.1` (LinkedIn's custom normalized JSON format) |

### Query Tunneling (for long URLs)

For very long URLs, LinkedIn has a **query tunneling** mechanism (`restli-utils/queryTunnel`) that converts GET requests into POST requests with the query string in the body, using an `x-http-method-override: GET` header. Additional headers for tunneled requests include `content-type`.

---

## 4. Scroll Detection Mechanism (Frontend)

LinkedIn uses an **Ember.js** application with a custom component architecture.

### Component Chain:

1. **`scaffold-finite-scroll`** (CSS class: `scaffold-finite-scroll--infinite`) — The outer scrollable container
2. **`scaffold-finite-scroll__content`** — Holds the actual list of rendered items
3. **`sentinel`** (from `ember-finite-scroll/components/sentinel`) — An invisible element placed at the bottom of the list

### How Scroll Detection Works:

The **`ember-scroll-modifiers/modifiers/did-intersect`** modifier uses the browser's **`IntersectionObserver` API** via an **`observer-manager` service**. The flow is:

1. The `observer-manager` service creates an `IntersectionObserver` and watches the **sentinel element** at the bottom of the content list.
2. When the user scrolls and the sentinel enters the viewport, the `onEnter` callback fires on the sentinel component.
3. The sentinel's `fetchData` method is called, which invokes `onSentinelFetchData` on the parent `finite-scroll` component.
4. The `finite-scroll` component checks `canFetchData` (not already loading, autofetch is enabled, haven't exceeded `maxAutoloads`).
5. If allowed, it calls the `onTrigger` action, which maps to the **`onInfiniteScroll`** method on the `workflow/controllers/saved-posts` controller.
6. The controller uses the `workflow/services/graphql` service (which extends `@linkedin/ember-restli-graphql`) to execute the query via `executeQuery`.
7. The request is made as an XHR GET to the Voyager GraphQL endpoint with the incremented `start` value and the new `paginationToken`.

### Fallback:

There's also a **"Show more results"** button (`scaffold-finite-scroll__load-button`) that serves as a manual fallback if auto-fetching stops (after `maxAutoloads` is exceeded).

### Key Ember Modules Involved:

| Module                                             | Role                                              |
| -------------------------------------------------- | ------------------------------------------------- |
| `ember-finite-scroll/components/finite-scroll`     | Main scroll container component                   |
| `ember-finite-scroll/components/sentinel`           | Invisible trigger element at bottom of list        |
| `ember-scroll-modifiers/modifiers/did-intersect`    | IntersectionObserver-based visibility detection    |
| `ember-scroll-modifiers/services/observer-manager`  | Manages IntersectionObserver instances             |
| `workflow/controllers/saved-posts`                  | Page controller with `onInfiniteScroll` method     |
| `workflow/services/graphql`                         | GraphQL query execution service                   |
| `@linkedin/ember-restli-graphql/services/graphql`   | Base RestLI-GraphQL service                        |
| `restli-utils`                                      | URL encoding/decoding and query tunneling          |

### Sentinel Component Properties:

| Property/Method  | Type   | Description                                  |
| ---------------- | ------ | -------------------------------------------- |
| `fetchData`      | method | Triggers data fetching when sentinel visible |
| `onEnter`        | getter | Callback when sentinel enters viewport       |
| `onExit`         | getter | Callback when sentinel exits viewport        |
| `totalRequests`  | getter | Count of fetch requests made                 |
| `isInViewport`   | getter | Whether sentinel is currently visible        |

### Finite-Scroll Component Properties:

| Property/Method       | Type   | Description                                     |
| --------------------- | ------ | ----------------------------------------------- |
| `isAutofetchEnabled`  | getter | Whether auto-fetching on scroll is active        |
| `canFetchData`        | getter | Checks if conditions are met to fetch            |
| `isLoading`           | getter | Whether a fetch is currently in progress         |
| `maxAutoloads`        | getter | Maximum auto-load attempts before showing button |
| `onTrigger`           | getter | The action to invoke for fetching data           |
| `onSentinelFetchData` | getter | Handler called by sentinel's fetchData           |
| `scrollDirection`     | getter | Direction of scroll (up/down)                    |

---

## 5. Pagination Token Structure

Each pagination token is a Base64-encoded string containing:

```
urn:li:activity:{activityId}-{timestamp}
```

This represents the **last activity** from the previous batch and acts as a cursor so the server knows where to continue from.

### Observed Token Examples (decoded from Base64):

| Page | Start | Decoded Token                                         |
| ---- | ----- | ----------------------------------------------------- |
| 2    | 10    | `urn:li:activity:7426245633323384832-1770564980926`   |
| 3    | 20    | `urn:li:activity:7426211771398647808-1770550059224`   |
| 4    | 30    | `urn:li:activity:7425921463683026944-1770482257799`   |
| 5    | 40    | `urn:li:activity:7425825998434267136-1770455399366`   |

The format is: `{activity URN}-{Unix timestamp in milliseconds}`

---

## 6. Response Format

The server responds with:

- **Content-Type:** `application/vnd.linkedin.normalized+json+2.1`
- This is LinkedIn's custom **normalized JSON** format where entities are deduplicated and referenced by URN.

---

## 7. Summary Flow Diagram

```
User Scrolls Down
       │
       ▼
IntersectionObserver detects sentinel element entering viewport
       │
       ▼
did-intersect modifier fires onEnter callback
       │
       ▼
Sentinel component calls fetchData()
       │
       ▼
finite-scroll component checks canFetchData
(not loading, autofetch enabled, under maxAutoloads)
       │
       ▼
onTrigger action fires → saved-posts controller onInfiniteScroll()
       │
       ▼
GraphQL service builds request:
  - Endpoint: /voyager/api/graphql
  - Method: GET
  - Variables: (start: <next_offset>, paginationToken: <base64_cursor>, query: (flagshipSearchIntent: SEARCH_MY_ITEMS_SAVED_POSTS))
  - QueryId: voyagerSearchDashClusters.ef3d0937fb65bd7812e32e5a85028e79
       │
       ▼
XHR GET request sent with headers:
  csrf-token, x-li-lang, x-li-track, x-li-page-instance,
  x-restli-protocol-version, accept
       │
       ▼
Server returns next 10 items in normalized JSON format
       │
       ▼
Ember data store processes response, new items rendered in DOM
       │
       ▼
Sentinel repositioned at bottom → ready for next trigger
```

---

## 8. Key Technical Notes

- **Page size:** 10 items per request
- **Encoding:** LinkedIn uses RestLI encoding for URL parameters (parentheses-based, not JSON)
- **Framework:** Ember.js with custom LinkedIn addons
- **Scroll detection:** IntersectionObserver API (modern, performant approach — no scroll event listeners)
- **Authentication:** CSRF token sent in headers (not in URL parameters)
- **Fallback UX:** Manual "Show more results" button after max autoloads exceeded
- **Query tunneling:** Long URLs are automatically converted to POST requests with `x-http-method-override: GET`
