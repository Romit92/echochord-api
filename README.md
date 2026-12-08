# Echochord API

Small Node service behind the Echochord app. It searches and streams free music from Audius and Jamendo, and looks up lyrics from LRCLIB.

## Run

    npm install
    cp .env.example .env
    npm start

Set `JAMENDO_CLIENT_ID` in the environment to turn on Jamendo (free key from developer.jamendo.com). Audius works without a key.

Set `YOUTUBE_API_KEY` to turn on YouTube search (YouTube Data API v3, free quota, key from console.cloud.google.com). The API only returns search results. The app plays them in YouTube's official embedded player. No audio is fetched or proxied. Keep the key in the host environment only.

## Endpoints

- `GET /api/health`
- `GET /api/yt/search?q=&lang=hindi|english|punjabi|haryanvi|marathi` (needs YOUTUBE_API_KEY)
- `GET /api/trending?source=all|audius|jamendo`
- `GET /api/search?q=...`
- `GET /api/mood/:mood`
- `GET /api/radio?seed=...`
- `GET /api/lyrics?title=...&artist=...`
- `GET /api/stream/audius/:id`
