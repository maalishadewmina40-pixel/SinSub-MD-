// GET /api/find?ref=<playlist එකේ videoId>&ep=11&q=<show name>
// ref video එක දාපු channel එකේම තියෙන "Episode N" video එක විතරක් හොයනවා.
export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  const ref = String(req.query.ref || ""), ep = parseInt(req.query.ep, 10), show = String(req.query.q || "").slice(0, 80).trim();
  if (!/^[\w-]{11}$/.test(ref) || !(ep > 0 && ep <= 5000) || !show) return res.status(400).json({ error: "ref, ep, q ඕන" });
  try {
    const o = await fetch("https://www.youtube.com/oembed?format=json&url=" + encodeURIComponent("https://www.youtube.com/watch?v=" + ref));
    if (!o.ok) throw new Error("oembed " + o.status);
    const channel = (await o.json()).author_name;
    const epRe = new RegExp("\\b(?:ep|episode)\\s*[.\\-#:]?\\s*0*" + ep + "(?!\\d)", "i");
    const words = show.toLowerCase().split(/\s+/).filter((w) => w.length > 3);
    for (const query of [`${show} episode ${ep} ${channel}`, `${show} ep ${ep}`]) {
      const r = await fetch("https://www.youtube.com/youtubei/v1/search?prettyPrint=false", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ context: { client: { clientName: "WEB", clientVersion: "2.20250101.00.00", hl: "en" } }, query })
      });
      if (!r.ok) throw new Error("search " + r.status);
      const hit = videos(await r.json()).find((v) =>
        v.channel === channel && epRe.test(v.title) && v.seconds >= 600 &&
        (!words.length || words.some((w) => v.title.toLowerCase().includes(w))));
      if (hit) {
        res.setHeader("Cache-Control", "s-maxage=86400");
        return res.status(200).json({ id: hit.id, title: hit.title, channel });
      }
    }
    return res.status(200).json({ id: null, channel });
  } catch (e) {
    return res.status(502).json({ error: e.message });
  }
}

function videos(node, out = []) {
  if (!node || typeof node !== "object") return out;
  const v = node.videoRenderer;
  if (v && v.videoId) {
    out.push({
      id: v.videoId,
      title: (v.title?.runs || []).map((x) => x.text).join(""),
      channel: v.ownerText?.runs?.[0]?.text || "",
      seconds: String(v.lengthText?.simpleText || "0").split(":").reduce((a, n) => a * 60 + Number(n), 0)
    });
  }
  Object.values(node).forEach((x) => videos(x, out));
  return out;
}
