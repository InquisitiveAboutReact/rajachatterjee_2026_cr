export const PRESET_PROMPTS = [
    'Summarize OCI Certifications',
    'Analyze enterprise delivery experience',
    'What are Raja core AI tech stacks?',
  ];
  
  const PRESET_TTL_SECONDS = 60 * 60 * 25;
  const PRESET_KEY_PREFIX = 'sandbox-preset:';
  
  export function normalisePrompt(prompt) {
    return prompt.trim().replace(/\s+/g, ' ');
  }
  
  export function isPreset(prompt) {
    return PRESET_PROMPTS.includes(normalisePrompt(prompt));
  }
  
  function presetKey(prompt) {
    return PRESET_KEY_PREFIX + normalisePrompt(prompt).toLowerCase();
  }
  
  export async function kvPipeline(commands, timeoutMs = 3000) {
    const url = process.env.KV_REST_API_URL;
    const token = process.env.KV_REST_API_TOKEN;
    if (!url || !token) return null;
    const r = await fetch(`${url}/pipeline`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(commands),
      signal: AbortSignal.timeout(timeoutMs),
    });
    return r.json();
  }
  
  export async function getCachedPreset(prompt) {
    try {
      const data = await kvPipeline([['GET', presetKey(prompt)]]);
      return data?.[0]?.result || null;
    } catch {
      return null;
    }
  }
  
  export async function setCachedPreset(prompt, bodyText) {
    try {
      await kvPipeline([['SET', presetKey(prompt), bodyText, 'EX', PRESET_TTL_SECONDS]]);
    } catch {
      // Best-effort: a failed write means the next visitor waits for n8n.
    }
  }
  
  export async function callN8n(prompt, timeoutMs) {
    const url = process.env.N8N_WEBHOOK_URL;
    const secret = process.env.N8N_WEBHOOK_SECRET;
    if (!url || !secret) throw new Error('not-configured');
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Sandbox-Secret': secret },
      body: JSON.stringify({ prompt }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) throw new Error(`upstream-${res.status}`);
    return res.text();
  }