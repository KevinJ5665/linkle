"""
Linkle Production Knowledge Graph Compiler (CC0 Wikidata via QLever)
Zero hardcoding — builds a global multi-industry pop-culture graph across:
  - Cinema & TV (Cast, Directors, Screenwriters, Cinematographers)
  - Scores & Soundtracks (Composers)
  - Music & Bands (Performers, Lyricists, Band Memberships)
  - Literature & Manga/Comics (Authors of literary works & adaptations)

Outputs:
  - public/data/entities.min.json   (Global entity search index)
  - public/data/shards/000..255.json (256 static CDN shards)
  - public/data/puzzles.json        (365 Daily, 365 Grandmaster, 500 Endless puzzles)
  - public/data/meta.json           (Build stats & timestamp)
"""

import argparse
import gc
import json
import math
import random
import time
from collections import defaultdict, deque
from datetime import datetime, timezone
from pathlib import Path
import requests

ENDPOINTS = [
    "https://qlever.dev/api/wikidata",
    "https://query-next.wikidata.org/sparql",
]

OUT_DIR = Path("public/data")
OVERRIDES_PATH = Path("pipeline/manual_overrides.json")

SHARD_COUNT = 256
MAX_WORK_DEGREE = 55

# (Wikidata property, edge_type, optional extra SPARQL filter)
RELATIONS = [
    ("wdt:P161", "screen", ""),  # Cast
    ("wdt:P57",  "screen", ""),  # Director
    ("wdt:P58",  "screen", ""),  # Screenwriter
    ("wdt:P344", "screen", ""),  # Cinematographer
    ("wdt:P86",  "score",  ""),  # Composer
    ("wdt:P175", "music",  ""),  # Performer
    ("wdt:P676", "music",  ""),  # Lyricist
    (
        "wdt:P50",
        "book",
        "VALUES ?wtype { wd:Q7725634 wd:Q8261 wd:Q21198342 wd:Q725377 wd:Q25379 } ?work wdt:P31 ?wtype .",
    ),
]


def run_sparql(query: str) -> list[dict]:
    last_err = None
    for endpoint in ENDPOINTS:
        for attempt in range(3):
            try:
                resp = requests.post(
                    endpoint,
                    data={"query": query},
                    headers={
                        "Accept": "application/sparql-results+json",
                        "User-Agent": "LinkleGraphBuilder/2.1 (+https://github.com/linkle-game)",
                    },
                    timeout=240,
                )
                resp.raise_for_status()
                return resp.json()["results"]["bindings"]
            except Exception as exc:
                last_err = exc
                wait = 3 * (attempt + 1)
                print(f"    [retry] {endpoint} failed ({exc}); retrying in {wait}s...")
                time.sleep(wait)
    raise RuntimeError(f"All SPARQL endpoints failed: {last_err}")


def qid(uri: str) -> str:
    return uri.rsplit("/", 1)[-1]


def fetch_entities(min_person_sitelinks: int) -> dict[str, dict]:
    print(f"1/5 Fetching global entities (sitelinks >= {min_person_sitelinks})...")
    query = f"""
    PREFIX wd: <http://www.wikidata.org/entity/>
    PREFIX wdt: <http://www.wikidata.org/prop/direct/>
    PREFIX wikibase: <http://wikiba.se/ontology#>
    PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>
    PREFIX schema: <http://schema.org/>

    SELECT ?item ?label ?sitelinks (SAMPLE(?cLabel) AS ?country) (SAMPLE(?oLabel) AS ?role) (SAMPLE(?desc) AS ?description)
    WHERE {{
      {{ ?item wdt:P31 wd:Q5 . }} UNION {{ ?item wdt:P31 wd:Q215380 . }}
      ?item wikibase:sitelinks ?sitelinks .
      FILTER(?sitelinks >= {min_person_sitelinks})
      ?item rdfs:label ?label .
      FILTER(LANG(?label) = "en")
      OPTIONAL {{ ?item schema:description ?desc . FILTER(LANG(?desc) = "en") }}
      OPTIONAL {{ ?item wdt:P27 ?c . ?c rdfs:label ?cLabel . FILTER(LANG(?cLabel) = "en") }}
      OPTIONAL {{ ?item wdt:P106 ?o . ?o rdfs:label ?oLabel . FILTER(LANG(?oLabel) = "en") }}
    }}
    GROUP BY ?item ?label ?sitelinks
    """
    entities = {}
    for r in run_sparql(query):
        item_id = qid(r["item"]["value"])
        sl = int(r["sitelinks"]["value"])
        role_raw = r.get("role", {}).get("value", "Artist")
        entities[item_id] = {
            "name": r["label"]["value"].strip(),
            "sitelinks": sl,
            "notability": min(100, max(1, round(math.log2(max(sl, 1)) * 13))),
            "country": r.get("country", {}).get("value", "Global").strip(),
            "role": role_raw.strip().title()[:32],
            "desc": r.get("description", {}).get("value", "").strip()[:76],
        }
    print(f"    Loaded {len(entities):,} candidate global entities.")
    return entities


def fetch_works(valid_qids: set[str], min_person_sl: int, min_work_sl: int) -> dict[str, dict]:
    print(f"2/5 Fetching verified creative works (work sitelinks >= {min_work_sl})...")
    works = {}

    for prop, edge_type, extra_filter in RELATIONS:
        print(f"    -> Querying {prop} ({edge_type})...")
        query = f"""
        PREFIX wd: <http://www.wikidata.org/entity/>
        PREFIX wdt: <http://www.wikidata.org/prop/direct/>
        PREFIX wikibase: <http://wikiba.se/ontology#>
        PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>

        SELECT ?work ?workLabel ?workSl ?person (SAMPLE(?yr) AS ?year)
        WHERE {{
          ?work {prop} ?person .
          {extra_filter}
          ?work wikibase:sitelinks ?workSl .
          FILTER(?workSl >= {min_work_sl})
          ?person wikibase:sitelinks ?pSl .
          FILTER(?pSl >= {min_person_sl})
          ?work rdfs:label ?workLabel .
          FILTER(LANG(?workLabel) = "en")
          OPTIONAL {{ ?work wdt:P577 ?d . BIND(YEAR(?d) AS ?yr) }}
        }}
        GROUP BY ?work ?workLabel ?workSl ?person
        """
        for r in run_sparql(query):
            p_id = qid(r["person"]["value"])
            if p_id not in valid_qids:
                continue
            w_id = qid(r["work"]["value"])
            w = works.setdefault(w_id, {
                "title": r["workLabel"]["value"].strip(),
                "sitelinks": int(r["workSl"]["value"]),
                "year": r.get("year", {}).get("value", ""),
                "type": edge_type,
                "members": set(),
            })
            w["members"].add(p_id)

    print("    -> Querying Band / Musical Group memberships (P463)...")
    band_q = f"""
    PREFIX wd: <http://www.wikidata.org/entity/>
    PREFIX wdt: <http://www.wikidata.org/prop/direct/>
    PREFIX wikibase: <http://wikiba.se/ontology#>
    PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>

    SELECT ?band ?bandLabel ?bandSl ?person
    WHERE {{
      ?band wdt:P31 wd:Q215380 .
      ?person wdt:P463 ?band .
      ?band wikibase:sitelinks ?bandSl .
      FILTER(?bandSl >= {min_work_sl})
      ?person wikibase:sitelinks ?pSl .
      FILTER(?pSl >= {min_person_sl})
      ?band rdfs:label ?bandLabel .
      FILTER(LANG(?bandLabel) = "en")
    }}
    """
    for r in run_sparql(band_q):
        p_id = qid(r["person"]["value"])
        b_id = qid(r["band"]["value"])
        if p_id not in valid_qids:
            continue
        w = works.setdefault(b_id, {
            "title": r["bandLabel"]["value"].strip(),
            "sitelinks": int(r["bandSl"]["value"]),
            "year": "",
            "type": "band",
            "members": set(),
        })
        w["members"].add(p_id)
        if b_id in valid_qids:
            w["members"].add(b_id)

    print(f"    Collected {len(works):,} candidate works.")
    return works


def build_graph(entities: dict, works: dict):
    print("3/5 Building pruned multi-edge adjacency graph...")
    raw_edges = defaultdict(lambda: defaultdict(list))
    kept_works = 0

    for w in works.values():
        members = list(w["members"])
        if len(members) < 2 or len(members) > MAX_WORK_DEGREE:
            continue
        kept_works += 1
        yr = str(w["year"])[:4] if w["year"] else ""
        title = f"{w['title']} ({yr})" if yr.isdigit() else w["title"]
        meta = (w["sitelinks"], title, w["type"])
        for i in range(len(members)):
            u = members[i]
            for j in range(i + 1, len(members)):
                v = members[j]
                raw_edges[u][v].append(meta)
                raw_edges[v][u].append(meta)

    if OVERRIDES_PATH.exists():
        overrides = json.loads(OVERRIDES_PATH.read_text(encoding="utf-8"))
        applied = 0
        for edge in overrides.get("extra_edges", []):
            q1, q2 = edge.get("q1"), edge.get("q2")
            if q1 in entities and q2 in entities:
                meta = (999, edge["title"], edge.get("type", "music"))
                raw_edges[q1][q2].append(meta)
                raw_edges[q2][q1].append(meta)
                applied += 1
        print(f"    Applied {applied} manual override edges.")

    del works
    gc.collect()

    active_qids = sorted(
        [q for q, nbrs in raw_edges.items() if len(nbrs) >= 2],
        key=lambda q: entities[q]["sitelinks"],
        reverse=True,
    )
    qid_to_idx = {q: i for i, q in enumerate(active_qids)}

    compact_entities = []
    adjacency = {}
    edge_count = 0

    for idx, q in enumerate(active_qids):
        e = entities[q]
        compact_entities.append([
            idx, e["name"], e["role"], e["country"], e["notability"], e["desc"]
        ])
        nbr_map = {}
        for v_q, elist in raw_edges[q].items():
            if v_q not in qid_to_idx:
                continue
            elist.sort(key=lambda x: x[0], reverse=True)
            seen_t, top = set(), []
            for _, t, et in elist:
                if t not in seen_t:
                    seen_t.add(t)
                    top.append([t, et])
                if len(top) == 3:
                    break
            nbr_map[qid_to_idx[v_q]] = top
            edge_count += 1
        adjacency[idx] = nbr_map

    print(
        f"    Final Graph: {len(compact_entities):,} connected entities | "
        f"{edge_count // 2:,} unique edges | {kept_works:,} works."
    )
    return compact_entities, adjacency, edge_count // 2, kept_works


def bfs_shortest(adj: dict, start: int, target: int, banned_nodes=None, banned_titles=None, max_depth=5):
    banned_n = banned_nodes or set()
    banned_t = banned_titles or set()
    if start in banned_n or target in banned_n:
        return None
    q = deque([(start, [start])])
    visited = {start}
    while q:
        curr, path = q.popleft()
        if len(path) - 1 >= max_depth:
            continue
        for nxt, links in adj.get(curr, {}).items():
            if nxt in banned_n or nxt in visited:
                continue
            if banned_t and not any(t not in banned_t for t, _ in links):
                continue
            new_path = path + [nxt]
            if nxt == target:
                return new_path
            visited.add(nxt)
            q.append((nxt, new_path))
    return None


def generate_puzzles(entities: list, adj: dict, count: int, tier: str, used_pairs: set):
    if tier == "daily":
        pool = [e[0] for e in entities if e[4] >= 64 and len(adj[e[0]]) >= 8]
        seed = 202601
    elif tier == "grandmaster":
        pool = [e[0] for e in entities if 34 <= e[4] <= 74 and len(adj[e[0]]) >= 4]
        seed = 202602
    else:  # endless
        pool = [e[0] for e in entities if e[4] >= 44 and len(adj[e[0]]) >= 5]
        seed = 202603

    if len(pool) < 50:
        pool = [e[0] for e in entities if len(adj[e[0]]) >= 3]

    puzzles = []
    rng = random.Random(seed)
    attempts = 0
    max_attempts = count * 40

    while len(puzzles) < count and attempts < max_attempts:
        attempts += 1
        a, b = rng.sample(pool, 2)
        if entities[a][3] == entities[b][3] and rng.random() < 0.72:
            continue  # Strongly prefer cross-country / cross-scene pairings
        pair_key = tuple(sorted((a, b)))
        if pair_key in used_pairs:
            continue

        base = bfs_shortest(adj, a, b, max_depth=5)
        if not base or len(base) - 1 < 3:
            continue

        # Smart Taboo Hub: ban the highest-degree intermediate person
        taboo_node = max(base[1:-1], key=lambda n: len(adj[n]))
        alt = bfs_shortest(adj, a, b, banned_nodes={taboo_node}, max_depth=5)
        if not alt or not (3 <= len(alt) - 1 <= 5):
            continue

        # Optional Taboo Title on ~45% of puzzles if still solvable in <= 5 hops
        taboo_titles = []
        if rng.random() < 0.45:
            first_link = adj[alt[0]][alt[1]][0][0]
            alt2 = bfs_shortest(
                adj, a, b, banned_nodes={taboo_node}, banned_titles={first_link}, max_depth=5
            )
            if alt2 and 3 <= len(alt2) - 1 <= 5:
                taboo_titles = [first_link]
                alt = alt2

        used_pairs.add(pair_key)
        puzzles.append({
            "id": len(puzzles) + 1,
            "tier": tier,
            "start": a,
            "target": b,
            "tabooNodes": [taboo_node],
            "tabooTitles": taboo_titles,
            "par": len(alt) - 1,
            "samplePath": alt,
        })

    print(f"    Generated {len(puzzles)} {tier} puzzles.")
    return puzzles


def write_outputs(entities, adj, daily, grandmaster, endless, edge_count, kept_works):
    print("4/5 Writing static CDN index, puzzles & 256 shards...")
    shards_dir = OUT_DIR / "shards"
    shards_dir.mkdir(parents=True, exist_ok=True)

    # Clean old shards if any
    for old in shards_dir.glob("*.json"):
        old.unlink()

    (OUT_DIR / "entities.min.json").write_text(
        json.dumps(entities, ensure_ascii=False, separators=(",", ":")),
        encoding="utf-8",
    )

    buckets = [{} for _ in range(SHARD_COUNT)]
    for node_id, nbrs in adj.items():
        buckets[node_id % SHARD_COUNT][str(node_id)] = {
            str(k): v for k, v in nbrs.items()
        }
    for i, b in enumerate(buckets):
        (shards_dir / f"{i:03d}.json").write_text(
            json.dumps(b, ensure_ascii=False, separators=(",", ":")),
            encoding="utf-8",
        )

    (OUT_DIR / "puzzles.json").write_text(
        json.dumps(
            {"daily": daily, "grandmaster": grandmaster, "endless": endless},
            ensure_ascii=False,
            separators=(",", ":"),
        ),
        encoding="utf-8",
    )

    total_bytes = sum(p.stat().st_size for p in OUT_DIR.rglob("*.json"))
    meta = {
        "builtAt": datetime.now(timezone.utc).isoformat(),
        "entityCount": len(entities),
        "edgeCount": edge_count,
        "workCount": kept_works,
        "shardCount": SHARD_COUNT,
        "dailyCount": len(daily),
        "grandmasterCount": len(grandmaster),
        "endlessCount": len(endless),
        "totalSizeMB": round(total_bytes / (1024 * 1024), 2),
    }
    (OUT_DIR / "meta.json").write_text(json.dumps(meta, indent=2), encoding="utf-8")

    print(f"5/5 Complete! Output size: {meta['totalSizeMB']} MB (Vercel safe limit: 100 MB)")


def main():
    parser = argparse.ArgumentParser(description="Build Linkle global knowledge shards.")
    parser.add_argument("--lite", action="store_true", help="Fast smaller build for local testing")
    args = parser.parse_args()

    min_person_sl = 28 if args.lite else 14
    min_work_sl = 10 if args.lite else 6

    ents = fetch_entities(min_person_sl)
    wks = fetch_works(set(ents.keys()), min_person_sl, min_work_sl)
    compact, graph, edge_count, kept_works = build_graph(ents, wks)

    used_pairs = set()
    daily = generate_puzzles(compact, graph, 365, "daily", used_pairs)
    grandmaster = generate_puzzles(compact, graph, 365, "grandmaster", used_pairs)
    endless = generate_puzzles(compact, graph, 500, "endless", used_pairs)

    write_outputs(compact, graph, daily, grandmaster, endless, edge_count, kept_works)


if __name__ == "__main__":
    main()
