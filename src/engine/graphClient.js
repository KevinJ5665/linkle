const SHARD_COUNT = 256;
const LAUNCH_UTC = Date.UTC(2026, 11, 17); // Dec 17, 2026 00:00:00 UTC

const INDIAN_ALIASES = {
  srk: "shah rukh khan",
  kingkhan: "shah rukh khan",
  bigb: "amitabh bachchan",
  sallu: "salman khan",
  bhaijaan: "salman khan",
  msd: "ms dhoni",
  thala: "ms dhoni",
  mahi: "ms dhoni",
  chiku: "virat kohli",
  hitman: "rohit sharma",
  masterblaster: "sachin tendulkar",
  bapu: "mahatma gandhi",
  netaji: "subhas chandra bose",
  babasaheb: "b r ambedkar",
  sardarpatel: "vallabhbhai patel",
  apj: "a p j abdul kalam",
  kalam: "a p j abdul kalam",
  moosewala: "sidhu moose wala",
  sidhumoosewala: "sidhu moose wala",
  siddhumoosewala: "sidhu moose wala",
  aujla: "karan aujla",
  emiway: "emiway bantai",
  bantai: "emiway bantai",
  krsna: "krsna",
  honeysingh: "yo yo honey singh",
  yoyo: "yo yo honey singh",
  arr: "a r rahman",
  thalaiva: "rajinikanth",
  fafa: "fahadh faasil",
  dq: "dulquer salmaan",
  carry: "carryminati",
  bbkivines: "bhuvan bam",
  beerbiceps: "ranveer allahbadia",
  ntr: "n t rama rao jr",
  jrntr: "n t rama rao jr",
  modi: "narendra modi",
  namo: "narendra modi",
  motabhai: "amit shah",
};

export function stripDashes(str = "") {
  return String(str)
    .replace(/\u2013/g, "-")
    .replace(/\u2014/g, " - ");
}

function normalizeText(str = "") {
  return str
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

function fuzzyKey(str = "") {
  return normalizeText(str)
    .replace(/[^a-z0-9]/g, "")
    .replace(/([a-z])\1+/g, "$1")
    .replace(/ee/g, "i")
    .replace(/oo/g, "u");
}

export function getPortraitUrl(entity, width = 180) {
  if (!entity || !entity.img) return null;
  return `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(entity.img)}?width=${width}`;
}

class LinkleGraphClient {
  constructor() {
    this.entities = [];
    this.byId = new Map();
    this.liveById = new Map();
    this.shardCache = new Map();
    this.pendingShards = new Map();
    this.liveEdgeCache = new Map();
    this.liveSearchCache = new Map();
    this.bioCache = new Map();
    this.puzzles = null;
    this.meta = null;
    this.buildId = "v1";
    this.clockOffsetMs = 0;
    this.ready = false;
  }

  async init() {
    if (this.ready) return this.meta;

    const [metaRes, todayRes] = await Promise.all([
      fetch("/data/meta.json", { cache: "no-store" }).catch(() => null),
      fetch("/api/today", { cache: "no-store" }).catch(() => null),
    ]);

    let metaData = null;
    if (metaRes && metaRes.ok) {
      const mType = metaRes.headers.get("content-type") || "";
      if (mType.includes("application/json")) {
        metaData = await metaRes.json();
      }
      const hdrDate = metaRes.headers.get("date");
      if (hdrDate) {
        const parsed = Date.parse(hdrDate);
        if (Number.isFinite(parsed)) {
          this.clockOffsetMs = parsed - Date.now();
        }
      }
    }

    if (todayRes && todayRes.ok) {
      const tType = todayRes.headers.get("content-type") || "";
      if (tType.includes("application/json")) {
        const tJson = await todayRes.json();
        if (Number.isFinite(tJson.serverNowMs)) {
          this.clockOffsetMs = tJson.serverNowMs - Date.now();
        }
      }
    }

    this.buildId = metaData?.buildId || metaData?.builtAt || "v1";
    const vQuery = `?v=${encodeURIComponent(this.buildId)}`;

    const [entRes, puzRes] = await Promise.all([
      fetch(`/data/entities.min.json${vQuery}`),
      fetch(`/data/puzzles.json${vQuery}`),
    ]);

    if (!entRes.ok || !puzRes.ok) {
      const err = new Error("Knowledge graph shards have not been generated yet.");
      err.code = "DATA_NOT_BUILT";
      throw err;
    }

    const contentType = entRes.headers.get("content-type") || "";
    if (!contentType.includes("application/json")) {
      const err = new Error("Knowledge graph shards have not been generated yet.");
      err.code = "DATA_NOT_BUILT";
      throw err;
    }

    this.entities = await entRes.json();
    this.puzzles = await puzRes.json();
    this.meta = metaData || { buildId: this.buildId, entityCount: this.entities.length };

    for (const row of this.entities) {
      const id = row[0];
      const name = stripDashes(row[1]);
      const role = stripDashes(row[2]);
      const country = stripDashes(row[3]);
      const notability = row[4];
      const desc = stripDashes(row[5] || "");
      const isIndia = row[6] === 1;
      const domain = row[7] || "other";
      const img = row[8] || "";
      const wikiTitle = row[10] || name;

      this.byId.set(id, {
        id,
        name,
        role,
        country,
        notability,
        desc,
        isIndia,
        domain,
        img,
        wikiTitle,
        isLive: false,
        normName: normalizeText(name),
        normCompact: normalizeText(name).replace(/[^a-z0-9]/g, ""),
        fuzzyName: fuzzyKey(name),
        normSearch: normalizeText(`${name} ${role} ${country} ${desc}`),
      });
    }

    this.ready = true;
    return this.meta;
  }

  isLiveId(id) {
    return typeof id === "string" && id.startsWith("live:");
  }

  registerLiveEntity(ent) {
    if (!ent || !ent.id) return ent;
    const normalized = {
      ...ent,
      name: stripDashes(ent.name),
      role: stripDashes(ent.role || "Notable Figure"),
      country: stripDashes(ent.country || "Global"),
      desc: stripDashes(ent.desc || ""),
      wikiTitle: ent.wikiTitle || stripDashes(ent.name),
      isLive: true,
    };
    this.liveById.set(normalized.id, normalized);
    return normalized;
  }

  restoreLiveEntities(mapObj = {}) {
    if (!mapObj || typeof mapObj !== "object") return;
    for (const ent of Object.values(mapObj)) {
      if (ent && ent.id) this.registerLiveEntity(ent);
    }
  }

  getEntity(id) {
    if (this.isLiveId(id)) {
      return this.liveById.get(id) || null;
    }
    return this.byId.get(Number(id)) || null;
  }

  getServerNowMs() {
    return Date.now() + this.clockOffsetMs;
  }

  getUtcDayNumber() {
    return Math.max(0, Math.floor((this.getServerNowMs() - LAUNCH_UTC) / 86400000));
  }

  getUtcDateKey() {
    return new Date(this.getServerNowMs()).toISOString().slice(0, 10);
  }

  getUtcDateShortLabel() {
    const d = new Date(this.getServerNowMs());
    const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    return `${months[d.getUTCMonth()]} ${d.getUTCDate()}`;
  }

  getMidnightCountdown() {
    const nowMs = this.getServerNowMs();
    const now = new Date(nowMs);
    const next = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1, 0, 0, 0);
    const diff = Math.max(0, next - nowMs);
    const h = String(Math.floor(diff / 3600000)).padStart(2, "0");
    const m = String(Math.floor((diff % 3600000) / 60000)).padStart(2, "0");
    const s = String(Math.floor((diff % 60000) / 1000)).padStart(2, "0");
    return `${h}:${m}:${s}`;
  }

  // Instant <5ms static search across 35,000+ indexed icons
  search(query, excludeIds = new Set(), limit = 12) {
    const rawQ = normalizeText(query.trim());
    if (rawQ.length < 2) return [];

    const rawCompact = rawQ.replace(/[^a-z0-9]/g, "");
    const aliased = INDIAN_ALIASES[rawCompact] || rawQ;
    const qCompact = aliased.replace(/[^a-z0-9]/g, "");
    const qFuzzy = fuzzyKey(aliased);

    const prefix = [];
    const wordStart = [];
    const contains = [];

    for (let i = 0; i < this.entities.length; i++) {
      const id = this.entities[i][0];
      if (excludeIds.has(id)) continue;
      const ent = this.byId.get(id);

      if (
        ent.normName.startsWith(aliased) ||
        (qCompact.length >= 2 && ent.normCompact.startsWith(qCompact)) ||
        (qFuzzy.length >= 4 && ent.fuzzyName.startsWith(qFuzzy))
      ) {
        prefix.push(ent);
      } else if (ent.normName.includes(` ${aliased}`)) {
        wordStart.push(ent);
      } else if (
        ent.normSearch.includes(aliased) ||
        (qCompact.length >= 3 && ent.normCompact.includes(qCompact)) ||
        (qFuzzy.length >= 4 && ent.fuzzyName.includes(qFuzzy))
      ) {
        contains.push(ent);
      }

      if (prefix.length >= limit && wordStart.length >= limit) break;
    }

    return [...prefix, ...wordStart, ...contains].slice(0, limit);
  }

  // Realtime live Wikidata/Wikipedia person search fallback when local index misses someone
  async searchLive(query, existingNames = new Set(), excludeIds = new Set()) {
    const cleanQ = query.trim();
    if (cleanQ.length < 3) return [];
    const cacheKey = cleanQ.toLowerCase();

    let liveList = this.liveSearchCache.get(cacheKey);
    if (!liveList) {
      try {
        const resp = await fetch(`/api/search-person?q=${encodeURIComponent(cleanQ)}`);
        if (!resp.ok) return [];
        const data = await resp.json();
        liveList = Array.isArray(data.results) ? data.results : [];
        this.liveSearchCache.set(cacheKey, liveList);
      } catch {
        return [];
      }
    }

    const filtered = [];
    for (const item of liveList) {
      if (excludeIds.has(item.id)) continue;
      const norm = normalizeText(item.name);
      if (existingNames.has(norm)) continue;
      filtered.push(this.registerLiveEntity(item));
    }
    return filtered;
  }

  async fetchBio(entity) {
    if (!entity) return null;
    if (this.bioCache.has(entity.id)) {
      return this.bioCache.get(entity.id);
    }

    const fallback = {
      summary: entity.desc
        ? `${entity.name} is known as ${entity.desc}.`
        : `${entity.name} (${entity.role}, ${entity.country}).`,
      wikiUrl: `https://en.wikipedia.org/wiki/Special:Search?search=${encodeURIComponent(entity.name)}`,
      thumbUrl: getPortraitUrl(entity, 480),
    };

    try {
      const canonicalTitle = (entity.wikiTitle || entity.name).trim();
      const slug = encodeURIComponent(canonicalTitle.replace(/ /g, "_"));
      const resp = await fetch(`https://en.wikipedia.org/api/rest_v1/page/summary/${slug}?redirect=true`);

      let data = resp.ok ? await resp.json() : null;
      const looksNonPerson =
        data &&
        canonicalTitle === entity.name &&
        !/(born|was an?|is an?|actor|actress|singer|rapper|musician|director|cricketer|politician|minister|scientist|author|poet|band|group|entrepreneur|youtuber|comedian|footballer|player|boxer|athlete|emperor|king|queen|prince)/i.test(
          `${data.description || ""} ${(data.extract || "").slice(0, 220)}`
        );

      if (!data || data.type === "disambiguation" || !data.extract || looksNonPerson) {
        const searchQ = encodeURIComponent(`${entity.name} ${entity.role !== "Notable Icon" ? entity.role : ""} ${entity.country !== "Global" ? entity.country : ""}`.trim());
        const sr = await fetch(
          `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${searchQ}&srlimit=1&format=json&origin=*`
        );
        if (sr.ok) {
          const srJson = await sr.json();
          const hitTitle = srJson?.query?.search?.[0]?.title;
          if (hitTitle) {
            const r2 = await fetch(
              `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(hitTitle.replace(/ /g, "_"))}?redirect=true`
            );
            if (r2.ok) data = await r2.json();
          }
        }
      }

      if (data && data.extract) {
        const cleanExtract = stripDashes(data.extract);
        const sentences = cleanExtract.match(/[^.!?]+[.!?]+/g) || [cleanExtract];
        let shortPara = sentences.slice(0, 3).join(" ").trim();
        if (shortPara.length > 420) {
          shortPara = sentences.slice(0, 2).join(" ").trim();
        }
        const result = {
          summary: shortPara || fallback.summary,
          wikiUrl: data.content_urls?.desktop?.page || fallback.wikiUrl,
          thumbUrl: data.thumbnail?.source || fallback.thumbUrl,
        };
        this.bioCache.set(entity.id, result);
        return result;
      }
    } catch {
      // Offline fallback
    }

    this.bioCache.set(entity.id, fallback);
    return fallback;
  }

  async getNeighbors(nodeId) {
    if (this.isLiveId(nodeId)) return {};
    const id = Number(nodeId);
    const shardIdx = id % SHARD_COUNT;

    if (!this.shardCache.has(shardIdx)) {
      if (!this.pendingShards.has(shardIdx)) {
        const file = String(shardIdx).padStart(3, "0");
        const vQuery = `?v=${encodeURIComponent(this.buildId)}`;
        const promise = fetch(`/data/shards/${file}.json${vQuery}`)
          .then((r) => {
            if (!r.ok) throw new Error(`Failed loading shard ${file}`);
            return r.json();
          })
          .then((data) => {
            this.shardCache.set(shardIdx, data);
            this.pendingShards.delete(shardIdx);
            return data;
          })
          .catch((e) => {
            this.pendingShards.delete(shardIdx);
            throw e;
          });
        this.pendingShards.set(shardIdx, promise);
      }
      await this.pendingShards.get(shardIdx);
    }

    return this.shardCache.get(shardIdx)[String(id)] || {};
  }

  // Fast static shard lookup (no network latency)
  async getStaticBridge(nodeA, nodeB, tabooTitles = new Set()) {
    if (this.isLiveId(nodeA) || this.isLiveId(nodeB)) {
      return { connected: false };
    }
    const neighbors = await this.getNeighbors(nodeA);
    const links = neighbors[String(nodeB)];
    if (!links || links.length === 0) {
      return { connected: false };
    }
    const valid = links.find(([title]) => !tabooTitles.has(title));
    if (!valid) {
      return { connected: true, blockedByTabooTitle: stripDashes(links[0][0]) };
    }
    return { connected: true, title: stripDashes(valid[0]), type: valid[1], source: "static" };
  }

  // Hybrid Verification: Checks instant static shard first; if missed, verifies LIVE via /api/verify!
  async getValidBridge(nodeA, nodeB, tabooTitles = new Set(), allowRealtime = true) {
    const staticRes = await this.getStaticBridge(nodeA, nodeB, tabooTitles);
    if (staticRes.connected || !allowRealtime) {
      return staticRes;
    }

    const entA = this.getEntity(nodeA);
    const entB = this.getEntity(nodeB);
    if (!entA || !entB) return { connected: false };

    const pairKey = [String(nodeA), String(nodeB)].sort().join("|");
    if (this.liveEdgeCache.has(pairKey)) {
      return this.liveEdgeCache.get(pairKey);
    }

    try {
      const resp = await fetch("/api/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          nameA: entA.name,
          nameB: entB.name,
          wikiA: entA.wikiTitle || entA.name,
          wikiB: entB.wikiTitle || entB.name,
          roleA: entA.role,
          roleB: entB.role,
          tabooTitles: Array.from(tabooTitles),
        }),
      });
      if (!resp.ok) return { connected: false };
      const liveRes = await resp.json();
      const cleaned = liveRes.connected
        ? {
            connected: true,
            title: stripDashes(liveRes.title || ""),
            type: liveRes.type || "meeting",
            blockedByTabooTitle: liveRes.blockedByTabooTitle ? stripDashes(liveRes.blockedByTabooTitle) : undefined,
            source: liveRes.source || "live",
          }
        : { connected: false };
      this.liveEdgeCache.set(pairKey, cleaned);
      return cleaned;
    } catch {
      return { connected: false };
    }
  }

  async getSmartHint(fromId, oppositeId, tabooNodes, tabooTitles, usedIds, samplePath = []) {
    // Only use instant static graph for hints
    if (this.isLiveId(fromId) || this.isLiveId(oppositeId)) {
      // Suggest jumping onto the opposite static frontier or sample path
      const fallbackId = samplePath.find((id) => !usedIds.has(id) && !tabooNodes.has(id));
      if (fallbackId !== undefined) {
        return {
          node: this.getEntity(fallbackId),
          bridgeTitle: "Try switching ends or connecting toward this key figure",
          bridgeType: "meeting",
          directWin: false,
        };
      }
      return null;
    }

    const direct = await this.getStaticBridge(fromId, oppositeId, tabooTitles);
    if (direct.connected && !direct.blockedByTabooTitle) {
      return {
        node: this.getEntity(oppositeId),
        bridgeTitle: direct.title,
        bridgeType: direct.type,
        directWin: true,
      };
    }

    const fromNeighbors = await this.getNeighbors(fromId);
    const oppositeNeighbors = await this.getNeighbors(oppositeId);

    let bestTwoHop = null;
    for (const [candStr, linksA] of Object.entries(fromNeighbors)) {
      const candId = Number(candStr);
      if (usedIds.has(candId) || tabooNodes.has(candId)) continue;
      if (!oppositeNeighbors[candStr]) continue;
      const validA = linksA.find(([t]) => !tabooTitles.has(t));
      const validB = oppositeNeighbors[candStr].find(([t]) => !tabooTitles.has(t));
      if (!validA || !validB) continue;
      const ent = this.getEntity(candId);
      if (!ent) continue;
      if (!bestTwoHop || ent.notability > bestTwoHop.node.notability) {
        bestTwoHop = { node: ent, bridgeTitle: stripDashes(validA[0]), bridgeType: validA[1], directWin: false };
      }
    }
    if (bestTwoHop) return bestTwoHop;

    const idx = samplePath.indexOf(fromId);
    if (idx !== -1) {
      const dir = samplePath[0] === fromId || idx < samplePath.indexOf(oppositeId) ? 1 : -1;
      const nextOnPath = samplePath[idx + dir];
      if (nextOnPath !== undefined && !usedIds.has(nextOnPath) && !tabooNodes.has(nextOnPath)) {
        const link = await this.getStaticBridge(fromId, nextOnPath, tabooTitles);
        if (link.connected && !link.blockedByTabooTitle) {
          return {
            node: this.getEntity(nextOnPath),
            bridgeTitle: link.title,
            bridgeType: link.type,
            directWin: false,
          };
        }
      }
    }

    let bestHub = null;
    for (const [candStr, links] of Object.entries(fromNeighbors)) {
      const candId = Number(candStr);
      if (usedIds.has(candId) || tabooNodes.has(candId)) continue;
      const valid = links.find(([t]) => !tabooTitles.has(t));
      if (!valid) continue;
      const ent = this.getEntity(candId);
      if (!ent) continue;
      if (!bestHub || ent.notability > bestHub.node.notability) {
        bestHub = { node: ent, bridgeTitle: stripDashes(valid[0]), bridgeType: valid[1], directWin: false };
      }
    }
    return bestHub;
  }

  getPuzzleForMode(mode, endlessIndex = 0) {
    if (!this.puzzles) return null;
    const dayNum = this.getUtcDayNumber();
    const utcDate = this.getUtcDateKey();
    const dateLabel = this.getUtcDateShortLabel();

    if (mode === "daily") {
      const list = this.puzzles.daily || [];
      if (!list.length) return null;
      const picked = list[dayNum % list.length];
      return {
        ...picked,
        displayNumber: dayNum + 1,
        dateLabel,
        buildId: this.buildId,
        cacheKey: `daily_g_${utcDate}_${this.buildId}`,
        statsKey: `daily_${utcDate}`,
      };
    }
    if (mode === "grandmaster") {
      const list = this.puzzles.grandmaster || [];
      if (!list.length) return null;
      const picked = list[dayNum % list.length];
      return {
        ...picked,
        displayNumber: dayNum + 1,
        dateLabel,
        buildId: this.buildId,
        cacheKey: `gm_g_${utcDate}_${this.buildId}`,
        statsKey: `gm_${utcDate}`,
      };
    }
    const list = this.puzzles.endless || this.puzzles.daily || [];
    if (!list.length) return null;
    const safeIdx = ((endlessIndex % list.length) + list.length) % list.length;
    return {
      ...list[safeIdx],
      displayNumber: safeIdx + 1,
      dateLabel: null,
      buildId: this.buildId,
      cacheKey: `endless_g_${safeIdx}_${this.buildId}`,
      statsKey: `endless_${safeIdx}`,
    };
  }

  async resolveSamplePathWithEdges(samplePath = []) {
    const resolved = [];
    for (let i = 0; i < samplePath.length; i++) {
      const ent = this.getEntity(samplePath[i]);
      let edge = null;
      if (i < samplePath.length - 1) {
        const res = await this.getStaticBridge(samplePath[i], samplePath[i + 1]);
        if (res.connected) edge = { title: res.title, type: res.type };
      }
      resolved.push({ entity: ent, edgeToNext: edge });
    }
    return resolved;
  }
}

export const graphClient = new LinkleGraphClient();
