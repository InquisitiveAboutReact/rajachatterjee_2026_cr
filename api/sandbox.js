import {
  isPreset,
  getCachedPreset,
  setCachedPreset,
  callN8n,
  kvPipeline,
} from '../lib/sandbox.js';

const RATE_LIMIT_PER_HOUR = 10;
const MAX_PROMPT_CHARS = 500;
const UPSTREAM_TIMEOUT_MS = 25000;

function clientIp(req) {
  const fwd = req.headers['x-forwarded-for'];
  const first = (Array.isArray(fwd) ? fwd[0] : fwd || '').split(',')[0].trim();
  return first || 'unknown';
}

async function withinRateLimit(ip) {
  const bucket = Math.floor(Date.now() / 3_600_000);
  const key = `sandbox-rl:${ip}:${bucket}`;
  try {
    const data = await kvPipeline([['INCR', key], ['EXPIRE', key, 7200]]);
    if (!data) return true;
    const count = Number(data?.[0]?.result);
    return Number.isFinite(count) ? count <= RATE_LIMIT_PER_HOUR : true;
  } catch {
    return true;
  }
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  if (!process.env.N8N_WEBHOOK_URL || !process.env.N8N_WEBHOOK_SECRET) {
    return res.status(500).json({ error: 'Sandbox not configured' });
  }

  let body = req.body;
  if (typeof body === 'string') {
    try {
      body = JSON.parse(body);
    } catch {
      return res.status(400).json({ error: 'Invalid JSON' });
    }
  }

  const prompt = typeof body?.prompt === 'string' ? body.prompt.trim() : '';
  if (!prompt) return res.status(400).json({ error: 'Prompt is required' });
  if (prompt.length > MAX_PROMPT_CHARS) return res.status(413).json({ error: 'Prompt too long' });

  const preset = isPreset(prompt);

  // Presets come from cache: no n8n wake-up, no Groq call, no rate-limit count.
  if (preset) {
    const cached = await getCachedPreset(prompt);
    if (cached) {
      res.setHeader('Content-Type', 'application/json');
      res.setHeader('X-Sandbox-Cache', 'hit');
      return res.status(200).send(cached);
    }
  }

  if (!(await withinRateLimit(clientIp(req)))) {
    return res.status(429).json({ error: 'Too many requests. Try again later.' });
  }

  try {
    const text = await callN8n(prompt, UPSTREAM_TIMEOUT_MS);
    if (preset && text.includes('"output"')) {
      await setCachedPreset(prompt, text);
    }
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('X-Sandbox-Cache', 'miss');
    return res.status(200).send(text);
  } catch (err) {
    if (err.name === 'TimeoutError' || err.name === 'AbortError') {
      return res.status(504).json({ error: 'Sandbox is warming up' });
    }
    return res.status(502).json({ error: 'Sandbox workflow unavailable' });
  }
}