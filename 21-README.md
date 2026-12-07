# Surtal API

Small Node service behind the Surtal app. It searches and streams free music from Audius and Jamendo, and looks up lyrics from LRCLIB.

## Run

    npm install
    cp .env.example .env
    npm start

Set `JAMENDO_CLIENT_ID` in the environment to turn on Jamendo (free key from developer.jamendo.com). Audius works without a key.

## Endpoints

- `GET /api/health`
- `GET /api/trending?source=all|audius|jamendo`
- `GET /api/search?q=...`
- `GET /api/mood/:mood`
- `GET /api/radio?seed=...`
- `GET /api/lyrics?title=...&artist=...`
- `GET /api/stream/audius/:id`
