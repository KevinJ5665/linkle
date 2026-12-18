import { Redis } from "@upstash/redis";

const hasRedis = Boolean(
  process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN
);
const redis = hasRedis ? Redis.fromEnv() : null;

const WIKI_API = "https://en.wikipedia.org/w/api.php";
const WD_API = "https://www.wikidata.org/w/api.php";
const UA = "LinkleRealtimeEngine/7.0 (https://linkle-pi.vercel.app)";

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

const RELATION_REGEX =
  /\b(met|meeting|interview|podcast|collaborat|co-star|starred|stars|starring|direct|produc|film|movie|song|album|sing|sang|compos|music|concert|tour|duet|cabinet|minister|prime minister|chief minister|home minister|secretary|president|chairman|bcci|icc|ipl|captain|teammate|coach|cricket|founder|co-found|partner|business|company|mentor|student|son|daughter|father|mother|brother|sister|sibling|married|wife|husband|spouse|friend|confidant|ally|allies|associate|rival|worked with|working with|appointed|hosted|guest|award|biopic|portrayed|played|succeeded|predecessor|campaign|political|party|deputy|governor|envoy|summit|treaty|movement|challenged|praised|inspired|tribute|debut|appeared|cameo|voice|narrated|performed|shared|acted|opposite|alongside|together)\b/i;

function classifyEdgeType(text = "") {
  const t = text.toLowerCase();
  if (/\b(married|spouse|wife|husband|son|daughter|father|mother|brother|sister|sibling|family)\b/.test(t)) return "family";
  if (/\b(mentor|student|taught|teacher|disciple|guru|coach)\b/.test(t)) return "mentor";
  if (/\b(biopic|portrayed|played the role of)\b/.test(t)) return "biopic";
  if (/\b(bcci|icc|ipl|cricket|world cup|olympic|football|chess|tennis|badminton|captain|teammate|match|tournament)\b/.test(t)) return "sports";
  if (/\b(cabinet|minister|prime minister|president|parliament|election|political|freedom|independence|satyagraha|congress|bjp|party|government|chief minister)\b/.test(t)) return "history";
  if (/\b(song|album|sing|sang|rapper|music|concert|duet|track|soundtrack|composer|band)\b/.test(t)) return "music";
  if (/\b(film|movie|cinema|directed|starred|co-star|actor|actress|series|show|bollywood|hollywood|cameo|acted|voice|narrated)\b/.test(t)) return "screen";
  return "meeting";
}

function cleanSentenceText(sentence = "") {
  return stripDashes(sentence)
    .replace(/\[[^\]]*\]/g, "")                 // remove [1], [citation needed]
    .replace(/\([^)]*IPA[^)]*\)/gi, "")         // remove (IPA: ...)
    .replace(/\(\s*[;,:\s]*\)/g, "")            // remove empty () or ( ; )
    .replace(/\s+([.,;:!?])/g, "$1")            // fix spaces before punctuation
    .replace(/\s+/g, " ")
    .trim();
}

function isBioIntroSentence(sentence = "") {
  const low = sentence.toLowerCase();
  return (
    /\bipa\s*:/i.test(sentence) ||
    /\(\s*born\s+\d{1,2}\s+[a-z]+\s+\d{4}/i.test(sentence) ||
    /\(\s*\d{1,2}\s+[a-z]+\s+\d{4}\s*-/i.test(sentence) ||
    /^(see also|references|external links|further reading|notes|bibliography)\b/i.test(low)
  );
}

async function fetchJson(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6500);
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

function escapeReg(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function extractBestFullSentence(fullText = "", subjectName = "", targetName = "", targetTitle = "") {
  if (!fullText) return null;

  // Strip "See also", "References", "External links", "Filmography" list sections at the bottom
  const cutIdx = fullText.search(/\n==\s*(See also|References|External links|Further reading|Notes|Bibliography)\s*==/i);
  const body = cutIdx !== -1 ? fullText.slice(0, cutIdx) : fullText;

  // Split by paragraphs first, drop section headers, then split into clean complete sentences
  const paragraphs = body
    .split(/\n+/)
    .map((p) => p.trim())
    .filter((p) => p.length >= 25 && !p.startsWith("=="));

  const cleanTarget = targetTitle.replace(/\s*\([^)]*\)/g, "").trim();
  const fullTargetVariants = Array.from(
    new Set([targetName.trim(), cleanTarget].filter((v) => v && v.length >= 3))
  );
  const fullSubject = subjectName.replace(/\s*\([^)]*\)/g, "").trim();
  const subjectLast = fullSubject.split(/\s+/).pop() || "";
  const targetParts = cleanTarget.split(/\s+/).filter(Boolean);
  const targetLast = targetParts.length > 1 ? targetParts[targetParts.length - 1] : cleanTarget;

  const fullTargetRegexes = fullTargetVariants.map(
    (v) => new RegExp(`\\b${escapeReg(v)}\\b`, "i")
  );
  const targetLastRegex =
    targetLast && targetLast.length >= 6
      ? new RegExp(`\\b${escapeReg(targetLast)}\\b`, "i")
      : null;

  let best = null;
  let bestScore = -1;

  for (const para of paragraphs) {
    // Split paragraph into complete sentences (avoid breaking on initials like "A. R." or "B. R.")
    const sentences = para
      .split(/(?<!\b[A-Z])(?<!\bMr)(?<!\bMrs)(?<!\bMs)(?<!\bDr)(?<!\bSt)(?<!\bJr)(?<!\bSr)(?<=[.!?])\s+(?=[A-Z0-9"'])/)
      .map(cleanSentenceText)
      .filter((s) => s.length >= 25 && s.length <= 280);

    for (const s of sentences) {
      if (isBioIntroSentence(s)) continue;
      // Must end cleanly as a real sentence
      if (!/[.!?]["']?$/.test(s)) continue;

      const hasFullTarget = fullTargetRegexes.some((re) => re.test(s));
      const hasLastOnly = !hasFullTarget && targetLastRegex && targetLastRegex.test(s);
      if (!hasFullTarget && !hasLastOnly) continue;

      const hasRelation = RELATION_REGEX.test(s);
      if (hasLastOnly && !hasRelation) continue;

      let score = 0;
      if (hasFullTarget) score += 50;
      if (hasRelation) score += 40;
      if (subjectLast.length >= 4 && new RegExp(`\\b${escapeReg(subjectLast)}\\b`, "i").test(s)) {
        score += 15;
      }
      // Prefer crisp, self-contained sentences (50 to 190 chars) over giant run-on sentences
      if (s.length >= 45 && s.length <= 190) score += 20;
      else if (s.length <= 240) score += 10;

      if (score > bestScore) {
        bestScore = score;
        best = { sentence: s, hasRelation, hasFullTarget };
      }
    }
  }

  return best;
}

async function inspectFullArticle(fromTitle, fromName, toTitle, toName) {
  // Fetch BOTH direct link check AND full plaintext extract (not just intro!) in one Wikipedia API call
  const url =
    `${WIKI_API}?action=query&titles=${encodeURIComponent(fromTitle)}` +
    `&prop=links|extracts&pltitles=${encodeURIComponent(toTitle)}&pllimit=5` +
    `&explaintext=1&exsectionformat=wiki&format=json`;

  const data = await fetchJson(url);
  const page = Object.values(data?.query?.pages || {})[0];
  if (!page || page.missing) {
    return { hasDirectLink: false, match: null };
  }

  const hasDirectLink = Array.isArray(page.links) && page.links.length > 0;
  const fullText = page.extract || "";
  const match = extractBestFullSentence(fullText, fromName, toName, toTitle);

  return { hasDirectLink, match };
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  try {
    const { nameA, nameB, wikiA = "", wikiB = "", roleA = "", roleB = "", tabooTitles = [] } = req.body || {};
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

    const keyA = normKey(wikiA || nameA);
    const keyB = normKey(wikiB || nameB);
    const pairKey = [keyA, keyB].sort().join("|");
    // v3 cache namespace uses exact canonical Wikipedia titles
    const cacheKey = `vlink:v3:${pairKey}`;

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
        // Continue without cache
      }
    }

    const [pageA, pageB] = await Promise.all([
      resolveWikiPage((wikiA || nameA).trim(), roleA),
      resolveWikiPage((wikiB || nameB).trim(), roleB),
    ]);

    if (!pageA || !pageB || pageA.title === pageB.title) {
      return res.status(200).json({ connected: false });
    }

    const [wdHit, aToB, bToA] = await Promise.all([
      checkWikidataDirect(pageA.qid, pageB.qid),
      inspectFullArticle(pageA.title, nameA.trim(), pageB.title, nameB.trim()),
      inspectFullArticle(pageB.title, nameB.trim(), pageA.title, nameA.trim()),
    ]);

    let result = { connected: false };

    // Pick the strongest complete explanatory sentence across both articles
    const bestMatch =
      aToB.match && bToA.match
        ? (aToB.match.hasRelation && !bToA.match.hasRelation ? aToB.match : bToA.match.hasRelation && !aToB.match.hasRelation ? bToA.match : aToB.match.sentence.length <= bToA.match.sentence.length ? aToB.match : bToA.match)
        : aToB.match || bToA.match;

    if (wdHit) {
      result = wdHit;
    } else if (aToB.hasDirectLink && bToA.hasDirectLink) {
      // Mutual Wikipedia links: only accept if we have a real complete explanatory sentence
      // (or cleanly label as mutual link if the mention is inside an infobox/filmography table)
      const fullSentence = bestMatch?.sentence || "";
      result = {
        connected: true,
        title: fullSentence || `Verified mutual Wikipedia connection (${stripDashes(pageA.title)} & ${stripDashes(pageB.title)})`,
        type: classifyEdgeType(`${fullSentence} ${roleA} ${roleB}`),
        source: "wiki_mutual",
      };
    } else if ((aToB.hasDirectLink || bToA.hasDirectLink) && bestMatch && bestMatch.hasRelation) {
      // One-way direct Wikipedia link: require a complete sentence with explicit relationship evidence
      result = {
        connected: true,
        title: bestMatch.sentence,
        type: classifyEdgeType(`${bestMatch.sentence} ${roleA} ${roleB}`),
        source: "wiki_evidence",
      };
    }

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
