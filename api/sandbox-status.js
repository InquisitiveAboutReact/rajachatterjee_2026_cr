export default async function handler(req, res) {
    res.setHeader('Cache-Control', 'no-store');
    if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });
  
    const n8nUrl = process.env.N8N_WEBHOOK_URL;
    if (!n8nUrl) return res.status(500).json({ status: 'unconfigured' });
  
    try {
      const health = new URL('/healthz', new URL(n8nUrl).origin);
      const r = await fetch(health, { signal: AbortSignal.timeout(3000) });
      return res.status(200).json({ status: r.ok ? 'online' : 'warming' });
    } catch {
      return res.status(200).json({ status: 'warming' });
    }
  }