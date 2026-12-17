const SHARD_COUNT = 256;
const LAUNCH_UTC = Date.UTC(2026, 11, 17); // Dec 17, 2026

function normalizeText(str) {
  return str
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

export function getPortraitUrl(entity, width = 160) {
  if (!entity || !entity.img) return null;
  return `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(entity.img)}?width=${width}`;
}

class LinkleGraphClient {
  constructor() {
    this.entities = [];
    this.byId = new Map();
    this.shardCache = new Map();
    this.pendingShards = new Map();
    this.puzzles = null;
    this.meta = null;
    this.ready = false;
  }

  async init() {
    if (this.ready) return this.meta;

    const [entRes, puzRes, metaRes] = await Promise.all([
      fetch("/data/entities.min.json"),
      fetch("/data/puzzles.json"),
      fetch("/data/meta.json").catch(() => null),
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
    this.meta = metaRes && metaRes.ok ? await metaRes.json() : { entityCount: this.entities.length };

    for (const row of this.entities) {
      const id = row[0];
      const name = row[1];
      const role = row[2];
      const country = row[3];
      const notability = row[4];
      const desc = row[5] || "";
      const isIndia = row[6] === 1;
      const domain = row[7] || "other";
      const img = row[8] || "";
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
        normName: normalizeText(name),
        normCompact: normalizeText(name).replace(/[^a-z0-9]/g, ""),
        normSearch: normalizeText(`${name} ${role} ${country} ${desc}`),
      });
    }

    this.ready = true;
    return this.meta;
  }

  getEntity(id) {
    return this.byId.get(Number(id)) || null;
  }

  search(query, excludeIds = new Set(), limit = 14) {
    const q = normalizeText(query.trim());
    if (q.length < 2) return [];
    const qCompact = q.replace(/[^a-z0-9]/g, "");

    const prefix = [];
    const wordStart = [];
    const contains = [];

    for (let i = 0; i < this.entities.length; i++) {
      const id = this.entities[i][0];
      if (excludeIds.has(id)) continue;
      const ent = this.byId.get(id);

      if (ent.normName.startsWith(q) || (qCompact.length >= 2 && ent.normCompact.startsWith(qCompact))) {
        prefix.push(ent);
      } else if (ent.normName.includes(` ${q}`)) {
        wordStart.push(ent);
      } else if (ent.normSearch.includes(q) || (qCompact.length >= 3 && ent.normCompact.includes(qCompact))) {
        contains.push(ent);
      }

      if (prefix.length >= limit && wordStart.length >= limit) break;
    }

    return [...prefix, ...wordStart, ...contains].slice(0, limit);
  }

  async getNeighbors(nodeId) {
    const id = Number(nodeId);
    const shardIdx = id % SHARD_COUNT;

    if (!this.shardCache.has(shardIdx)) {
      if (!this.pendingShards.has(shardIdx)) {
        const file = String(shardIdx).padStart(3, "0");
        const promise = fetch(`/data/shards/${file}.json`)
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

  async getValidBridge(nodeA, nodeB, tabooTitles = new Set()) {
    const neighbors = await this.getNeighbors(nodeA);
    const links = neighbors[String(nodeB)];
    if (!links || links.length === 0) {
      return { connected: false };
    }
    const valid = links.find(([title]) => !tabooTitles.has(title));
    if (!valid) {
      return { connected: true, blockedByTabooTitle: links[0][0] };
    }
    return { connected: true, title: valid[0], type: valid[1] };
  }

  async getSmartHint(fromId, oppositeId, tabooNodes, tabooTitles, usedIds, samplePath = []) {
    const direct = await this.getValidBridge(fromId, oppositeId, tabooTitles);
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
        bestTwoHop = { node: ent, bridgeTitle: validA[0], bridgeType: validA[1], directWin: false };
      }
    }
    if (bestTwoHop) return bestTwoHop;

    const idx = samplePath.indexOf(fromId);
    if (idx !== -1) {
      const dir = samplePath[0] === fromId || idx < samplePath.indexOf(oppositeId) ? 1 : -1;
      const nextOnPath = samplePath[idx + dir];
      if (nextOnPath !== undefined && !usedIds.has(nextOnPath) && !tabooNodes.has(nextOnPath)) {
        const link = await this.getValidBridge(fromId, nextOnPath, tabooTitles);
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
        bestHub = { node: ent, bridgeTitle: valid[0], bridgeType: valid[1], directWin: false };
      }
    }
    return bestHub;
  }

  getUtcDayNumber() {
    return Math.max(0, Math.floor((Date.now() - LAUNCH_UTC) / 86400000));
  }

  getUtcDateKey() {
    return new Date().toISOString().slice(0, 10);
  }

  getPuzzleForMode(mode, endlessIndex = 0) {
    if (!this.puzzles) return null;
    const dayNum = this.getUtcDayNumber();
    if (mode === "daily") {
      const list = this.puzzles.daily || [];
      if (!list.length) return null;
      return {
        ...list[dayNum % list.length],
        displayNumber: dayNum + 1,
        cacheKey: `daily_in_${this.getUtcDateKey()}`,
      };
    }
    if (mode === "grandmaster") {
      const list = this.puzzles.grandmaster || [];
      if (!list.length) return null;
      return {
        ...list[dayNum % list.length],
        displayNumber: dayNum + 1,
        cacheKey: `gm_in_${this.getUtcDateKey()}`,
      };
    }
    const list = this.puzzles.endless || this.puzzles.daily || [];
    if (!list.length) return null;
    const safeIdx = ((endlessIndex % list.length) + list.length) % list.length;
    return {
      ...list[safeIdx],
      displayNumber: safeIdx + 1,
      cacheKey: `endless_in_${safeIdx}`,
    };
  }

  async resolveSamplePathWithEdges(samplePath = []) {
    const resolved = [];
    for (let i = 0; i < samplePath.length; i++) {
      const ent = this.getEntity(samplePath[i]);
      let edge = null;
      if (i < samplePath.length - 1) {
        const res = await this.getValidBridge(samplePath[i], samplePath[i + 1]);
        if (res.connected) edge = { title: res.title, type: res.type };
      }
      resolved.push({ entity: ent, edgeToNext: edge });
    }
    return resolved;
  }
}

export const graphClient = new LinkleGraphClient();
