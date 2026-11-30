import { PRESET_PROMPTS, setCachedPreset, callN8n } from '../lib/sandbox.js';

export default async function handler(req, res) {
  if (!process.env.CRON_SECRET || req.headers.authorization !== `Bearer ${process.env.CRON_SECRET}`) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  if (!process.env.N8N_WEBHOOK_URL) {
    return res.status(500).json({ error: 'Sandbox not configured' });
  }

  // Wake n8n first so the prompts don't pay the cold-start cost.
  const origin = new URL(process.env.N8N_WEBHOOK_URL).origin;
  await fetch(new URL('/healthz', origin), { signal: AbortSignal.timeout(40000) }).catch(() => null);

  const results = [];
  for (const prompt of PRESET_PROMPTS) {
    try {
      const text = await callN8n(prompt, 40000);
      if (text.includes('"output"')) await setCachedPreset(prompt, text);
      results.push({ prompt, ok: true });
    } catch (err) {
      results.push({ prompt, ok: false, reason: err.message });
    }
  }

  return res.status(200).json({ results });
}