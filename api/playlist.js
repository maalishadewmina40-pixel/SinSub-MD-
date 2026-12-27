// GET /api/playlist?list=PLxxxx  (Vercel env: YT_API_KEY)
export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  const list = String(req.query.list || '');
  const key = process.env.YT_API_KEY;
  if (!/^[\w-]{10,64}$/.test(list)) return res.status(400).json({ error: 'Playlist link එක වැරදියි' });
  if (!key) return res.status(500).json({ error: 'Vercel එකේ YT_API_KEY නෑ' });
  try {
    const items = [];
    let token = '';
    for (let i = 0; i < 20; i++) {
      const r = await fetch(`https://www.googleapis.com/youtube/v3/playlistItems?part=snippet&maxResults=50&playlistId=${list}&pageToken=${token}&key=${key}`);
      const j = await r.json();
      if (!r.ok) return res.status(r.status).json({ error: j.error?.message || 'YouTube error' });
      for (const it of j.items || []) {
        const s = it.snippet;
        if (/^(Private|Deleted) video$/.test(s.title)) continue;
        const m = s.title.match(/(?:\bep(?:isode)?\.?|\bpart|एपिसोड|भाग)\s*[-#:]?\s*(\d{1,4})/i);
        items.push({ id: s.resourceId.videoId, title: s.title, ep: m ? Number(m[1]) : null });
      }
      token = j.nextPageToken || '';
      if (!token) break;
    }
    items.sort((a, b) => (a.ep ?? 1e9) - (b.ep ?? 1e9));
    res.setHeader('Cache-Control', 's-maxage=3600');
    return res.status(200).json({ items });
  } catch (e) {
    return res.status(502).json({ error: 'Playlist ගන්න බැරි වුණා' });
  }
}
