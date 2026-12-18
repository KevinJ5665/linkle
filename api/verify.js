import { Redis } from "@upstash/redis";

const hasRedis = Boolean(
  process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN
);
const redis = hasRedis ? Redis.fromEnv() : null;

const WIKI_API = "https://en.wikipedia.org/w/api.php";
const WD_API = "https://www.wikidata.org/w/api.php";
const UA = "LinkleRealtimeEngine/6.0 (https://linkle-pi.vercel.app)";

function stripDashes(str = "") {
  return String(str)
    .replace(/\u2013/g, "-")
    .replace(/\u2014/g, " - ")
    .replace(/\s+/g, " ")
    .trim();
}

function normKey(str = "") {
  return String(str)
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

// Strong real-world relationship evidence patterns for one-way Wikipedia cross-links
const RELATION_REGEX =
  /\b(met|meeting|interview|podcast|collaborat|co-star|starred|stars|direct|produc|film|movie|song|album|sing|sang|compos|music|concert|tour|duet|cabinet|minister|prime minister|chief minister|home minister|secretary|president|chairman|bcci|icc|ipl|captain|teammate|coach|cricket|founder|co-found|partner|business|company|mentor|student|son|daughter|father|mother|brother|sister|sibling|married|wife|husband|spouse|friend|confidant|ally|allies|associate|rival|worked with|appointed|hosted|guest|award|biopic|portrayed|played|succeeded|predecessor|campaign|political|party|deputy|governor|envoy|summit|treaty|movement)\b/i;

function classifyEdgeType(text = "") {
  const t = text.toLowerCase();
  if (/\b(married|spouse|wife|husband|son|daughter|father|mother|brother|sister|sibling|family)\b/.test(t)) return "family";
  if (/\b(mentor|student|taught|teacher|disciple|guru|coach)\b/.test(t)) return "mentor";
  if (/\b(biopic|portrayed|played the role of)\b/.test(t)) return "biopic";
  if (/\b(bcci|icc|ipl|cricket|world cup|olympic|football|chess|tennis|badminton|captain|teammate|match|tournament)\b/.test(t)) return "sports";
  if (/\b(cabinet|minister|prime minister|president|parliament|election|political|freedom|independence|satyagraha|congress|bjp|party|government|chief minister)\b/.test(t)) return "history";
  if (/\b(song|album|sing|sang|rapper|music|concert|duet|track|soundtrack|composer|band)\b/.test(t)) return "music";
  if (/\b(film|movie|cinema|directed|starred|co-star|actor|actress|series|show|bollywood|hollywood)\b/.test(t)) return "screen";
  return "meeting";
}

function shortenEvidence(sentence = "", maxLen = 88) {
  let s = stripDashes(sentence)
    .replace(/\[[^\]]*\]/g, "")
    .replace(/\([^)]{30,}\)/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (s.length <= maxLen) return s;
  const cut = s.slice(0, maxLen - 3);
  const lastSpace = cut.lastIndexOf(" ");
  return (lastSpace > 45 ? cut.slice(0, lastSpace) : cut).replace(/[,;:\s]+$/, "") + "...";
}

async function fetchJson(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5500);
  try {
    const resp = await fetch(url, {
      headers: { "User-Agent": UA, Accept: "application/json" },
      signal: controller.signal,
    });
    if (!resp.ok) return null;
    return await resp.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function resolveWikiPage(name, roleHint = "") {
  const exactUrl = `${WIKI_API}?action=query&titles=${encodeURIComponent(name)}&redirects=1&prop=pageprops&ppprop=wikibase_item&format=json`;
  const exactData = await fetchJson(exactUrl);
  const pages = exactData?.query?.pages || {};
  const first = Object.values(pages)[0];
  if (first && !first.missing && first.title) {
    return {
      title: first.title,
      qid: first.pageprops?.wikibase_item || null,
    };
  }

  // Fallback search if display name differs slightly from Wikipedia title
  const q = `${name} ${roleHint}`.trim();
  const searchUrl = `${WIKI_API}?action=query&list=search&srsearch=${encodeURIComponent(q)}&srlimit=1&format=json`;
  const searchData = await fetchJson(searchUrl);
  const hitTitle = searchData?.query?.search?.[0]?.title;
  if (!hitTitle) return null;

  const resUrl = `${WIKI_API}?action=query&titles=${encodeURIComponent(hitTitle)}&redirects=1&prop=pageprops&ppprop=wikibase_item&format=json`;
  const resData = await fetchJson(resUrl);
  const p2 = Object.values(resData?.query?.pages || {})[0];
  if (p2 && !p2.missing && p2.title) {
    return {
      title: p2.title,
      qid: p2.pageprops?.wikibase_item || null,
    };
  }
  return null;
}

async function checkWikidataDirect(qidA, qidB) {
  if (!qidA || !qidB || qidA === qidB) return null;
  const url = `${WD_API}?action=wbgetentities&ids=${qidA}|${qidB}&props=claims&format=json`;
  const data = await fetchJson(url);
  const entA = data?.entities?.[qidA]?.claims || {};
  const entB = data?.entities?.[qidB]?.claims || {};

  const getIds = (claims, prop) =>
    (claims[prop] || [])
      .map((c) => c?.mainsnak?.datavalue?.value?.id)
      .filter(Boolean);

  const directChecks = [
    { prop: "P26", label: "Married", type: "family" },
    { prop: "P22", label: "Parent & Child", type: "family" },
    { prop: "P25", label: "Parent & Child", type: "family" },
    { prop: "P40", label: "Parent & Child", type: "family" },
    { prop: "P3373", label: "Siblings", type: "family" },
    { prop: "P451", label: "Partners", type: "family" },
    { prop: "P1038", label: "Family Relatives", type: "family" },
    { prop: "P1066", label: "Mentor & Student", type: "mentor" },
    { prop: "P802", label: "Mentor & Student", type: "mentor" },
    { prop: "P184", label: "Academic Mentor", type: "mentor" },
    { prop: "P185", label: "Academic Mentor", type: "mentor" },
    { prop: "P1327", label: "Business / Creative Partners", type: "meeting" },
    { prop: "P3342", label: "Notable Association", type: "meeting" },
  ];

  for (const chk of directChecks) {
    if (getIds(entA, chk.prop).includes(qidB) || getIds(entB, chk.prop).includes(qidA)) {
      return { connected: true, title: chk.label, type: chk.type, source: "wikidata_live" };
    }
  }

  return null;
}

function findBestSentence(extractText = "", targetName = "", targetTitle = "") {
  if (!extractText) return null;
  const cleanTitle = targetTitle.replace(/\s*\([^)]*\)/g, "").trim();
  const candidates = [targetName, cleanTitle].filter((s) => s && s.length >= 3);
  const lastWord = cleanTitle.split(/\s+/).pop();

  const sentences = extractText
    .replace(/\n+/g, " ")
    .split(/(?<=[.!?])\s+/)
    .filter((s) => s.length >= 18 && s.length <= 420);

  // First pass: exact full name match
  for (const s of sentences) {
    const low = s.toLowerCase();
    if (candidates.some((c) => low.includes(c.toLowerCase()))) {
      return s;
    }
  }

  // Second pass: surname match if distinctive (>= 5 chars)
  if (lastWord && lastWord.length >= 5) {
    const re = new RegExp(`\\b${lastWord.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i");
    for (const s of sentences) {
      if (re.test(s) && RELATION_REGEX.test(s)) {
        return s;
      }
    }
  }
  return null;
}

async function inspectWikiLinkAndContext(fromTitle, toTitle, toName) {
  // Check if `fromTitle` directly hyperlinks to `toTitle` AND fetch intro + search snippet mentioning `toName`
  const linkUrl = `${WIKI_API}?action=query&titles=${encodeURIComponent(fromTitle)}&prop=links|extracts&pltitles=${encodeURIComponent(toTitle)}&pllimit=5&exintro=1&explaintext=1&format=json`;
  const snippetQuery = `intitle:"${fromTitle}" "${toName.replace(/"/g, "")}"`;
  const searchUrl = `${WIKI_API}?action=query&list=search&srsearch=${encodeURIComponent(snippetQuery)}&srlimit=1&srprop=snippet&format=json`;

  const [linkData, searchData] = await Promise.all([
    fetchJson(linkUrl),
    fetchJson(searchUrl),
  ]);

  const page = Object.values(linkData?.query?.pages || {})[0];
  const hasDirectLink = Array.isArray(page?.links) && page.links.length > 0;
  const introText = page?.extract || "";

  let sentence = findBestSentence(introText, toName, toTitle);
  if (!sentence) {
    const rawSnippet = searchData?.query?.search?.[0]?.snippet || "";
    if (rawSnippet) {
      sentence = rawSnippet
        .replace(/<[^>]+>/g, "")
        .replace(/&quot;/g, '"')
        .replace(/&#039;/g, "'")
        .replace(/&amp;/g, "&");
    }
  }

  return { hasDirectLink, sentence };
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  try {
    const { nameA, nameB, roleA = "", roleB = "", tabooTitles = [] } = req.body || {};
    if (
      typeof nameA !== "string" ||
      typeof nameB !== "string" ||
      nameA.trim().length < 2 ||
      nameB.trim().length < 2 ||
      nameA.length > 120 ||
      nameB.length > 120
    ) {
      return res.status(400).json({ error: "Invalid names" });
    }

    const pairKey = [normKey(nameA), normKey(nameB)].sort().join("|");
    const cacheKey = `vlink:v1:${pairKey}`;

    // 1. Check Redis cache first (instant response if already verified before!)
    if (redis) {
      try {
        const cached = await redis.get(cacheKey);
        if (cached && typeof cached === "object") {
          const tabooBlocked = checkTaboo(cached.title, tabooTitles);
          if (cached.connected && tabooBlocked) {
            return res.status(200).json({ connected: true, blockedByTabooTitle: cached.title });
          }
          return res.status(200).json(cached);
        }
      } catch {
        // Proceed without cache
      }
    }

    // 2. Resolve both Wikipedia pages & Wikidata QIDs in parallel
    const [pageA, pageB] = await Promise.all([
      resolveWikiPage(nameA.trim(), roleA),
      resolveWikiPage(nameB.trim(), roleB),
    ]);

    if (!pageA || !pageB || pageA.title === pageB.title) {
      return res.status(200).json({ connected: false });
    }

    // 3. Check direct Wikidata claims + bidirectional Wikipedia links in parallel
    const [wdHit, aToB, bToA] = await Promise.all([
      checkWikidataDirect(pageA.qid, pageB.qid),
      inspectWikiLinkAndContext(pageA.title, pageB.title, nameB.trim()),
      inspectWikiLinkAndContext(pageB.title, pageA.title, nameA.trim()),
    ]);

    let result = { connected: false };

    if (wdHit) {
      result = wdHit;
    } else if (aToB.hasDirectLink && bToA.hasDirectLink) {
      // Strongest signal: BOTH Wikipedia articles directly hyperlink to each other!
      const rawSentence = aToB.sentence || bToA.sentence || "";
      const evidenceTitle = rawSentence
        ? shortenEvidence(rawSentence)
        : `Verified mutual connection (${stripDashes(pageA.title)} & ${stripDashes(pageB.title)})`;
      result = {
        connected: true,
        title: evidenceTitle,
        type: classifyEdgeType(`${rawSentence} ${roleA} ${roleB}`),
        source: "wiki_mutual",
      };
    } else if (aToB.hasDirectLink || bToA.hasDirectLink) {
      // One-way direct Wikipedia hyperlink: require explicit relationship sentence evidence
      const rawSentence = aToB.hasDirectLink
        ? (aToB.sentence || bToA.sentence || "")
        : (bToA.sentence || aToB.sentence || "");

      if (rawSentence && RELATION_REGEX.test(rawSentence)) {
        result = {
          connected: true,
          title: shortenEvidence(rawSentence),
          type: classifyEdgeType(`${rawSentence} ${roleA} ${roleB}`),
          source: "wiki_evidence",
        };
      }
    }

    // Cache result in Redis for 30 days (positive) or 3 days (negative) so future players get <50ms
    if (redis) {
      try {
        await redis.set(cacheKey, result, { ex: result.connected ? 30 * 86400 : 3 * 86400 });
      } catch {
        // Ignore cache write errors
      }
    }

    if (result.connected && checkTaboo(result.title, tabooTitles)) {
      return res.status(200).json({ connected: true, blockedByTabooTitle: result.title });
    }

    return res.status(200).json(result);
  } catch (err) {
    console.error("Realtime verify error:", err);
    return res.status(200).json({ connected: false });
  }
}

function checkTaboo(title = "", tabooTitles = []) {
  if (!title || !Array.isArray(tabooTitles) || !tabooTitles.length) return false;
  const low = title.toLowerCase();
  return tabooTitles.some((t) => {
    const cleanT = String(t).replace(/\s*\(\d{4}\)$/, "").trim().toLowerCase();
    return cleanT.length >= 3 && low.includes(cleanT);
  });
}
