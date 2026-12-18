const WD_API = "https://www.wikidata.org/w/api.php";
const UA = "LinkleRealtimeEngine/6.0 (https://linkle-pi.vercel.app)";
const VALID_IMG_EXTS = [".jpg", ".jpeg", ".png", ".webp"];

function stripDashes(str = "") {
  return String(str)
    .replace(/\u2013/g, "-")
    .replace(/\u2014/g, " - ")
    .replace(/\s+/g, " ")
    .trim();
}

function deriveSmartRole(desc = "") {
  const d = desc.toLowerCase();
  const rules = [
    ["prime minister", "Prime Minister"],
    ["president of", "President"],
    ["chief minister", "Chief Minister"],
    ["freedom fighter", "Freedom Fighter"],
    ["independence activist", "Freedom Fighter"],
    ["anti-colonial", "Freedom Fighter"],
    ["home minister", "Politician"],
    ["union minister", "Politician"],
    ["politician", "Politician"],
    ["cricket administrator", "Sports Executive"],
    ["sports administrator", "Sports Executive"],
    ["sports executive", "Sports Executive"],
    ["cricketer", "Cricketer"],
    ["footballer", "Footballer"],
    ["chess grandmaster", "Chess Grandmaster"],
    ["chess player", "Chess Player"],
    ["badminton", "Badminton Player"],
    ["tennis player", "Tennis Player"],
    ["boxer", "Boxer"],
    ["athlete", "Athlete"],
    ["rapper", "Rapper"],
    ["playback singer", "Playback Singer"],
    ["singer", "Singer"],
    ["music director", "Composer"],
    ["composer", "Composer"],
    ["musician", "Musician"],
    ["band", "Band"],
    ["film director", "Film Director"],
    ["filmmaker", "Film Director"],
    ["actress", "Actress"],
    ["actor", "Actor"],
    ["comedian", "Comedian"],
    ["youtuber", "YouTuber"],
    ["podcaster", "Podcaster"],
    ["entrepreneur", "Entrepreneur"],
    ["businessman", "Entrepreneur"],
    ["businesswoman", "Entrepreneur"],
    ["businessperson", "Entrepreneur"],
    ["industrialist", "Industrialist"],
    ["investor", "Investor"],
    ["astronaut", "Astronaut"],
    ["physicist", "Physicist"],
    ["mathematician", "Mathematician"],
    ["scientist", "Scientist"],
    ["journalist", "Journalist"],
    ["poet", "Poet"],
    ["author", "Author"],
    ["writer", "Author"],
  ];
  for (const [kw, label] of rules) {
    if (d.includes(kw)) return label;
  }
  return "Notable Figure";
}

function deriveDomain(role = "", desc = "") {
  const blob = `${role} ${desc}`.toLowerCase();
  if (/(minister|president|politician|freedom|independence|revolutionary|chief minister)/.test(blob)) return "history";
  if (/(cricket|sports|football|chess|badminton|tennis|boxer|athlete|olympic|bcci|icc)/.test(blob)) return "sports";
  if (/(scientist|physicist|mathematician|astronaut|engineer|space)/.test(blob)) return "science";
  if (/(entrepreneur|business|industrialist|investor|founder|ceo|executive)/.test(blob)) return "business";
  if (/(singer|rapper|composer|musician|band|music)/.test(blob)) return "music";
  if (/(actor|actress|director|filmmaker|comedian|youtuber|podcaster|cinema)/.test(blob)) return "cinema";
  if (/(author|writer|poet|journalist|painter)/.test(blob)) return "literature";
  return "other";
}

function extractImg(val = "") {
  if (!val) return "";
  const clean = String(val).trim().replace(/ /g, "_");
  const low = clean.toLowerCase();
  if (!VALID_IMG_EXTS.some((ext) => low.endsWith(ext))) return "";
  if (low.includes("signature") || low.includes("autograph") || low.includes("flag_of_")) return "";
  return clean;
}

export default async function handler(req, res) {
  if (req.method !== "GET") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  const q = String(req.query?.q || "").trim();
  if (q.length < 3 || q.length > 80) {
    return res.status(200).json({ results: [] });
  }

  try {
    // 1. Search Wikidata entities
    const sResp = await fetch(
      `${WD_API}?action=wbsearchentities&search=${encodeURIComponent(q)}&language=en&limit=8&format=json`,
      { headers: { "User-Agent": UA, Accept: "application/json" } }
    );
    if (!sResp.ok) return res.status(200).json({ results: [] });
    const sJson = await sResp.json();
    const ids = (sJson.search || []).map((x) => x.id).filter(Boolean);
    if (!ids.length) return res.status(200).json({ results: [] });

    // 2. Filter strictly to Humans (Q5) or Musical Groups (Q215380) with English Wikipedia articles
    const eResp = await fetch(
      `${WD_API}?action=wbgetentities&ids=${ids.join("|")}&props=labels|descriptions|claims|sitelinks&languages=en&format=json`,
      { headers: { "User-Agent": UA, Accept: "application/json" } }
    );
    if (!eResp.ok) return res.status(200).json({ results: [] });
    const entities = (await eResp.json()).entities || {};

    const results = [];
    for (const qid of ids) {
      const ent = entities[qid];
      if (!ent) continue;

      const p31 = (ent.claims?.P31 || [])
        .map((c) => c?.mainsnak?.datavalue?.value?.id)
        .filter(Boolean);
      const isPersonOrBand = p31.includes("Q5") || p31.includes("Q215380");
      if (!isPersonOrBand) continue;

      // Require an English Wikipedia page so realtime verification works reliably
      if (!ent.sitelinks?.enwiki) continue;

      const name = stripDashes(ent.labels?.en?.value || "");
      if (!name) continue;
      const desc = stripDashes(ent.descriptions?.en?.value || "").slice(0, 78);
      const role = deriveSmartRole(desc);
      const isIndia = /(indian|india|bcci|punjabi|bollywood|tamil|telugu|malayalam|mumbai|delhi|gujarat)/i.test(desc);
      const country = isIndia ? "India" : "Global";
      const img = extractImg(ent.claims?.P18?.[0]?.mainsnak?.datavalue?.value || "");

      const wikiTitle = ent.sitelinks?.enwiki?.title || name;
      results.push({
        id: `live:${qid}`,
        qid,
        name,
        wikiTitle,
        role,
        country,
        notability: Math.min(95, Math.max(30, Object.keys(ent.sitelinks || {}).length * 3)),
        desc,
        isIndia,
        domain: deriveDomain(role, desc),
        img,
        isLive: true,
      });
    }

    res.setHeader("Cache-Control", "public, max-age=300");
    res.setHeader("Vercel-CDN-Cache-Control", "s-maxage=3600, stale-while-revalidate=86400");
    return res.status(200).json({ results: results.slice(0, 6) });
  } catch (err) {
    console.error("Live search error:", err);
    return res.status(200).json({ results: [] });
  }
}
