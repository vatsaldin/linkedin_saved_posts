# Backend Server for LinkedIn Saved Posts Exporter

This is a simple Node.js/Express server backed by SQLite to store exported posts.

## Prerequisites

- Node.js (v14 or higher recommended)
- npm

## Setup

1.  Navigate to this directory:
    ```bash
    cd backend
    ```

2.  Install dependencies:
    ```bash
    npm install
    ```

## Running the Server

Start the server using:

```bash
npm start
```

The server will run on `http://localhost:3000`.

## Endpoints

-   `POST /posts`: Save a post (JSON body).
-   `GET /posts/urls`: Get list of already saved URLs.
-   `GET /viewer`: View saved posts in a simple HTML interface.
-   `GET /`: Redirects to `/viewer`.
