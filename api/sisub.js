const SITES = {
  baiscope: "https://www.baiscopelk.com",
  cineru: "https://cineru.lk",
  zoom: "https://zoom.lk",
  pirate: "https://pirate.lk",
};
const UA = "Mozilla/5.0 (compatible; SinSubBot/1.0)";
const host = (u) => new URL(u).hostname.replace(/^www\./, "");
const allowed = (u) => Object.values(SITES).some((b) => host(b) === host(u));
const strip = (s) =>
  String(s || "").replace(/<[^>]+>/g, "")
    .replace(/&#8211;/g, "-").replace(/&#8217;/g, "'").replace(/&amp;/g, "&");

async function get(url, json) {
  const r = await fetch(url, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(9000) });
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
      const names = Object.keys(SITES);
      const errors = out.map((o, i) => (o.status === "rejected" ? names[i] + ": " + (o.reason && o.reason.message) : null)).filter(Boolean);
      const results = out.flatMap((o) => (o.status === "fulfilled" ? o.value : []));
      if (results.length) res.setHeader("Cache-Control", "s-maxage=3600");
      return res.json({ results, errors });
    }
    if (page) {
      if (!allowed(page)) throw new Error("site not allowed");
      const fileRe = /href=["']([^"']+\.(?:srt|zip|vtt)(?:\?[^"']*)?)["']/gi;
      const pick = (html, base) => [...new Set([...html.matchAll(fileRe)].map((m) => new URL(m[1], base).href))];
      const html = await get(page);
      let links = pick(html, page);
      if (!links.length) {
        // Baiscope-style: post -> /Downloads/xxx-zip/ page -> file
        const dls = [...new Set([...html.matchAll(/href=["']([^"']*\/Downloads\/[^"']+)["']/gi)].map((m) => new URL(m[1], page).href))].filter(allowed).slice(0, 2);
        for (const d of dls) {
          try {
            const h2 = await get(d);
            links = links.concat(pick(h2, d));
            if (!links.length) links.push(d); // the download URL itself may serve the zip
          } catch (_) {}
          if (links.length) break;
        }
      }
      return res.json({ links });
    }
    if (dl) {
      if (!allowed(dl)) throw new Error("host not allowed");
      const r = await fetch(dl, { headers: { "User-Agent": UA } });
      if (!r.ok) throw new Error("HTTP " + r.status);
      res.setHeader("Content-Type", r.headers.get("content-type") || "application/octet-stream");
      return res.send(Buffer.from(await r.arrayBuffer()));
    }
    res.status(400).json({ error: "use ?q= or ?page= or ?dl=" });
  } catch (e) {
    res.status(502).json({ error: e.message });
  }
}
