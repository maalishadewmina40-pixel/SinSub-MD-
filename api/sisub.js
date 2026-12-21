const SITES = {
  baiscope: "https://www.baiscope.lk",
  cineru: "https://cineru.lk",
  zoom: "https://zoom.lk",
  pirate: "https://pirate.lk",
};
const HEADERS = {
  "User-Agent": "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36",
  Accept: "text/html,application/json;q=0.9,*/*;q=0.8",
  "Accept-Language": "en-US,en;q=0.9,si;q=0.8",
};
const host = (u) => new URL(u).hostname.replace(/^www\./, "");
const allowed = (u) => Object.values(SITES).some((b) => host(b) === host(u));
const strip = (s) =>
  String(s || "").replace(/<[^>]+>/g, "")
    .replace(/&#8211;/g, "-").replace(/&#8217;/g, "'").replace(/&amp;/g, "&");

async function get(url, json) {
  const r = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error("HTTP " + r.status);
  return json ? r.json() : r.text();
}

export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  const { q, page, dl } = req.query;
  try {
    if (q) {
      const jobs = Object.entries(SITES).map(async ([site, base]) => {
        const j = await get(`${base}/wp-json/wp/v2/posts?search=${encodeURIComponent(q)}&per_page=8&_fields=link,title`, true);
        return j.map((p) => ({ site, title: strip(p.title.rendered), page: p.link }));
      });
      const out = await Promise.allSettled(jobs);
      if (out.every((o) => o.status === "fulfilled")) res.setHeader("Cache-Control", "s-maxage=3600");
      const names = Object.keys(SITES);
      return res.json({
        results: out.flatMap((o) => (o.status === "fulfilled" ? o.value : [])),
        errors: out.flatMap((o, i) => (o.status === "rejected" ? [`${names[i]}: ${o.reason.message}`] : [])),
      });
    }
    if (page) {
      if (!allowed(page)) throw new Error("site not allowed");
      const html = await get(page);
      const links = [...new Set([...html.matchAll(/href=["']([^"']+\.(?:srt|zip|vtt)(?:\?[^"']*)?)["']/gi)].map((m) => new URL(m[1], page).href))];
      return res.json({ links });
    }
    if (dl) {
      if (!allowed(dl)) throw new Error("host not allowed");
      const r = await fetch(dl, { headers: HEADERS });
      if (!r.ok) throw new Error("HTTP " + r.status);
      res.setHeader("Content-Type", r.headers.get("content-type") || "application/octet-stream");
      return res.send(Buffer.from(await r.arrayBuffer()));
    }
    res.status(400).json({ error: "use ?q= or ?page= or ?dl=" });
  } catch (e) {
    res.status(502).json({ error: e.message });
  }
}
