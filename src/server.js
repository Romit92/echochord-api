import express from 'express';
import cors from 'cors';

const PORT = process.env.PORT || 8787;
const JAMENDO = process.env.JAMENDO_CLIENT_ID || '';
const YT_KEY = process.env.YOUTUBE_API_KEY || '';
const APP = 'echochord';
const AUDIUS = 'https://api.audius.co/v1';
const app = express();
app.set('trust proxy', true);
app.use(cors());

const cache = new Map();
async function getJSON(url, ttl = 120000) {
  const hit = cache.get(url);
  if (hit && Date.now() - hit.t < ttl) return hit.v;
  const r = await fetch(url, { headers: { accept: 'application/json' } });
  if (!r.ok) throw new Error('upstream ' + r.status);
  const v = await r.json();
  cache.set(url, { t: Date.now(), v });
  if (cache.size > 300) cache.delete(cache.keys().next().value);
  return v;
}

const base = (req) => `${req.protocol}://${req.get('host')}`;

const fromAudius = (t, req) => ({
  id: String(t.id),
  source: 'audius',
  title: t.title,
  artist: t.user?.name || 'Unknown',
  art: t.artwork?.['480x480'] || t.artwork?.['150x150'] || '',
  duration: t.duration || 0,
  url: `${base(req)}/api/stream/audius/${t.id}`,
});

const fromJamendo = (t) => ({
  id: String(t.id),
  source: 'jamendo',
  title: t.name,
  artist: t.artist_name,
  art: t.image || t.album_image || '',
  duration: t.duration || 0,
  url: t.audio,
});

async function audius(path, params, req) {
  const q = new URLSearchParams({ app_name: APP, ...params });
  const j = await getJSON(`${AUDIUS}${path}?${q}`);
  return (j.data || []).filter((t) => t.is_streamable !== false).map((t) => fromAudius(t, req));
}

async function jamendo(params) {
  if (!JAMENDO) return [];
  const q = new URLSearchParams({ client_id: JAMENDO, format: 'json', audioformat: 'mp32', imagesize: '500', ...params });
  const j = await getJSON(`https://api.jamendo.com/v3.0/tracks/?${q}`);
  return (j.results || []).filter((t) => t.audio).map(fromJamendo);
}

const safe = (p) => p.catch(() => []);
const lim = (v, d = 20) => Math.min(Math.max(parseInt(v) || d, 1), 50);

app.get('/api/health', (_q, res) => res.json({ ok: true, jamendo: !!JAMENDO, youtube: !!YT_KEY }));

app.get('/api/trending', async (req, res) => {
  const limit = lim(req.query.limit);
  const src = req.query.source || 'all';
  const [a, j] = await Promise.all([
    src === 'jamendo' ? [] : safe(audius('/tracks/trending', { limit, genre: req.query.genre || '' }, req)),
    src === 'audius' ? [] : safe(jamendo({ limit, order: 'popularity_week' })),
  ]);
  res.json({ tracks: interleave(a, j) });
});

app.get('/api/search', async (req, res) => {
  const q = String(req.query.q || '').trim();
  if (!q) return res.json({ tracks: [] });
  const limit = lim(req.query.limit);
  const src = req.query.source || 'all';
  const [a, j] = await Promise.all([
    src === 'jamendo' ? [] : safe(audius('/tracks/search', { query: q, limit }, req)),
    src === 'audius' ? [] : safe(jamendo({ search: q, limit })),
  ]);
  res.json({ tracks: interleave(a, j) });
});

const MOODS = {
  chill: { audius: 'chill lofi', jamendo: 'chillout' },
  commute: { audius: 'feel good', jamendo: 'pop' },
  energize: { audius: 'energetic dance', jamendo: 'dance' },
  feelgood: { audius: 'happy indie', jamendo: 'happy' },
  focus: { audius: 'lofi focus', jamendo: 'ambient' },
  gaming: { audius: 'gaming electronic', jamendo: 'electronic' },
  party: { audius: 'party', jamendo: 'groove' },
  romance: { audius: 'love', jamendo: 'romantic' },
  sad: { audius: 'sad melancholy', jamendo: 'sad' },
  devotional: { audius: 'devotional bhajan', jamendo: 'world' },
};

app.get('/api/mood/:mood', async (req, res) => {
  const m = MOODS[req.params.mood] || { audius: req.params.mood, jamendo: req.params.mood };
  const limit = lim(req.query.limit);
  const [a, j] = await Promise.all([
    safe(audius('/tracks/search', { query: m.audius, limit }, req)),
    safe(jamendo({ tags: m.jamendo, limit, order: 'popularity_month' })),
  ]);
  res.json({ tracks: interleave(a, j) });
});

app.get('/api/radio', async (req, res) => {
  const seed = String(req.query.seed || 'indie');
  const limit = lim(req.query.limit, 25);
  const [a, j] = await Promise.all([
    safe(audius('/tracks/search', { query: seed, limit }, req)),
    safe(jamendo({ tags: seed, limit })),
  ]);
  const tracks = interleave(a, j).sort(() => Math.random() - 0.5);
  res.json({ tracks });
});


const YT_LANG = {
  hindi: { word: 'hindi songs', lang: 'hi' },
  english: { word: 'english songs', lang: 'en' },
  punjabi: { word: 'punjabi songs', lang: 'pa' },
  haryanvi: { word: 'haryanvi songs', lang: 'hi' },
  marathi: { word: 'marathi songs', lang: 'mr' },
};
const decode = (s) => String(s || '').replace(/&(amp|lt|gt|quot|#39);/g, (_m, c) => ({ amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" }[c]));

// Official YouTube Data API v3 search. Results are played with the official embedded player in the app.
app.get('/api/yt/search', async (req, res) => {
  if (!YT_KEY) return res.status(503).json({ error: 'not_configured', tracks: [] });
  const langKey = String(req.query.lang || 'all');
  const l = YT_LANG[langKey] || null;
  const q = String(req.query.q || '').trim();
  const mixed = req.query.kind === 'mixed';
  const params = new URLSearchParams({
    part: 'snippet', type: mixed ? 'video,channel,playlist' : 'video', safeSearch: 'moderate',
    maxResults: String(lim(req.query.limit, mixed ? 30 : 20)), regionCode: 'IN',
    q: q ? (l ? `${q} ${l.word}` : q) : `top ${l ? l.word : 'songs'}`, key: YT_KEY,
  });
  if (!mixed) { params.set('videoCategoryId', '10'); params.set('videoEmbeddable', 'true'); params.set('videoSyndicated', 'true'); }
  if (l) params.set('relevanceLanguage', l.lang);
  const thumb = (i) => i.snippet.thumbnails?.high?.url || i.snippet.thumbnails?.medium?.url || i.snippet.thumbnails?.default?.url || '';
  try {
    const j = await getJSON(`https://www.googleapis.com/youtube/v3/search?${params}`, 600000);
    const items = j.items || [];
    const tracks = items.filter((i) => i.id && i.id.videoId).map((i) => ({
      id: i.id.videoId, source: 'youtube', title: decode(i.snippet.title), artist: decode(i.snippet.channelTitle), art: thumb(i), duration: 0, url: '',
    }));
    const artists = items.filter((i) => i.id && i.id.channelId).map((i) => ({ id: i.id.channelId, name: decode(i.snippet.title), art: thumb(i) }));
    const playlists = items.filter((i) => i.id && i.id.playlistId).map((i) => ({ id: i.id.playlistId, name: decode(i.snippet.title), by: decode(i.snippet.channelTitle), art: thumb(i) }));
    res.json({ tracks, artists, playlists });
  } catch (e) {
    const quota = /403|429/.test(String(e.message));
    res.status(quota ? 429 : 502).json({ error: quota ? 'quota' : 'upstream', tracks: [] });
  }
});

app.get('/api/lyrics', async (req, res) => {
  const title = String(req.query.title || '').replace(/\(.*?\)|\[.*?\]/g, '').trim();
  const artist = String(req.query.artist || '').trim();
  if (!title) return res.json({ plain: '', synced: '' });
  try {
    const q = new URLSearchParams({ track_name: title, artist_name: artist });
    const r = await fetch(`https://lrclib.net/api/get?${q}`, { headers: { 'user-agent': 'echochord/0.1' } });
    if (!r.ok) return res.json({ plain: '', synced: '' });
    const j = await r.json();
    res.json({ plain: j.plainLyrics || '', synced: j.syncedLyrics || '' });
  } catch {
    res.json({ plain: '', synced: '' });
  }
});

app.get('/api/stream/audius/:id', (req, res) => {
  res.redirect(302, `${AUDIUS}/tracks/${encodeURIComponent(req.params.id)}/stream?app_name=${APP}`);
});

function interleave(a, b) {
  const out = [];
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    if (a[i]) out.push(a[i]);
    if (b[i]) out.push(b[i]);
  }
  return out;
}

app.listen(PORT, () => console.log(`echochord backend on :${PORT}`));
