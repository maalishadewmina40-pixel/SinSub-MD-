// Vercel serverless function: GET /api/transcript?v=VIDEO_ID&lang=auto
// Returns { lang, auto, cues: [{ start, dur, text }] }
// Keep this file at /api/transcript.js in the project root (next to index.html).

const CLIENTS = [
  {
    ua: 'com.google.android.youtube/20.10.38 (Linux; U; Android 14) gzip',
    client: { clientName: 'ANDROID', clientVersion: '20.10.38', androidSdkVersion: 34, hl: 'en', gl: 'US' }
  },
  {
    ua: 'com.google.ios.youtube/20.10.4 (iPhone16,2; U; CPU iOS 18_3_2 like Mac OS X;)',
    client: { clientName: 'IOS', clientVersion: '20.10.4', deviceModel: 'iPhone16,2', hl: 'en', gl: 'US' }
  }
];

async function tracksFromInnertube(videoId, dbg) {
  for (const c of CLIENTS) {
    try {
      const r = await fetch('https://www.youtube.com/youtubei/v1/player?prettyPrint=false', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'User-Agent': c.ua },
        body: JSON.stringify({ context: { client: c.client }, videoId })
      });
      const j = await r.json();
      const ps = j && j.playabilityStatus;
      dbg.push(c.client.clientName + ': ' + (ps ? ps.status + (ps.reason ? ' - ' + ps.reason : '') : 'no status') + (j && j.captions ? '' : ' (no captions field)'));
      const t = j && j.captions && j.captions.playerCaptionsTracklistRenderer &&
        j.captions.playerCaptionsTracklistRenderer.captionTracks;
      if (t && t.length) return { tracks: t, ua: c.ua };
    } catch (e) { dbg.push(c.client.clientName + ': ' + (e && e.message)); }
  }
  return null;
}

async function tracksFromWatchPage(videoId, dbg) {
  try {
    const ua = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36';
    const r = await fetch(`https://www.youtube.com/watch?v=${videoId}&hl=en`, {
      headers: { 'User-Agent': ua, 'Accept-Language': 'en-US,en;q=0.9', Cookie: 'CONSENT=YES+1; SOCS=CAI' }
    });
    const html = await r.text();
    const m = html.match(/"captionTracks":(\[.*?\])/);
    if (m) return { tracks: JSON.parse(m[1]), ua };
    dbg.push('WEB: no captionTracks in page' + (/consent|captcha|unusual traffic/i.test(html) ? ' (consent/captcha page)' : ''));
  } catch (e) { dbg.push('WEB: ' + (e && e.message)); }
  return null;
}

module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');

  const videoId = String((req.query && req.query.v) || '').trim();
  const wanted = String((req.query && req.query.lang) || 'en').toLowerCase();
  if (!/^[\w-]{11}$/.test(videoId)) {
    return res.status(400).send(JSON.stringify({ error: 'Invalid video id' }));
  }

  const dbg = [];
  const found = (await tracksFromInnertube(videoId, dbg)) || (await tracksFromWatchPage(videoId, dbg));
  if (!found || !found.tracks.length) {
    return res.status(404).send(JSON.stringify({ error: 'No captions found for this video (or YouTube blocked the request)', detail: dbg.join(' | ').slice(0, 300) }));
  }

  const tracks = found.tracks;
  const isAuto = (t) => t.kind === 'asr';
  const lang = (t) => String(t.languageCode || '').toLowerCase();
  const auto = wanted === 'auto';
  const manual = (l) => tracks.find((t) => lang(t).startsWith(l) && !isAuto(t));
  const any = (l) => tracks.find((t) => lang(t).startsWith(l));
  // auto: use the original captions (English or Hindi), never machine-translate
  const pick = auto
    ? manual('en') || manual('hi') || any('hi') || any('en') || tracks[0]
    : manual(wanted) || any(wanted) || manual('en') || any('en') || tracks[0];

  try {
    let url = String(pick.baseUrl).replace(/&fmt=\w+/, '') + '&fmt=json3';
    // No track in the wanted language but it can be machine-translated -> ask YouTube for it
    if (!auto && !lang(pick).startsWith(wanted) && pick.isTranslatable) url += '&tlang=' + encodeURIComponent(wanted);

    const r = await fetch(url, { headers: { 'User-Agent': found.ua } });
    const raw = await r.text();
    if (!raw) throw new Error('empty');
    const j = JSON.parse(raw);

    const cues = (j.events || [])
      .filter((e) => e.segs)
      .map((e) => ({
        start: (e.tStartMs || 0) / 1000,
        dur: (e.dDurationMs || 0) / 1000,
        text: e.segs.map((s) => s.utf8 || '').join('').replace(/\s*\n\s*/g, ' ').trim()
      }))
      .filter((c) => c.text);

    if (!cues.length) return res.status(404).send(JSON.stringify({ error: 'Caption track was empty' }));

    res.setHeader('Cache-Control', 's-maxage=86400, stale-while-revalidate');
    return res.status(200).send(JSON.stringify({ lang: pick.languageCode, auto: isAuto(pick), cues }));
  } catch (e) {
    return res.status(502).send(JSON.stringify({ error: 'Could not read the caption track' }));
  }
};
