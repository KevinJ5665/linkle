"""
Linkle India-First Historical, Portraits & Pop Culture Graph Compiler (CC0 Wikidata via QLever)
Automatically extracts Wikimedia Commons portrait filenames (wdt:P18) at $0 bandwidth cost
alongside 10 cross-domain connection layers:
  1. Real-life Meetings & Conversations (encounters.json + P3342 / P1327)
  2. Biopics & Portrayals (P921 main subject)
  3. History, Movements & Co-Founders (P1344, P112)
  4. Mentors & Academic Lineage (P1066, P184)
  5. Family & Dynasties (P26, P22, P25, P3373)
  6. Cricket & Sports Tournaments
  7. Cinema & TV (P161, P57, P58, P344)
  8. Music & Scores (P175, P86, P676)
  9. Bands & Groups (P463)
 10. Literature (P50)
"""

import argparse
import gc
import json
import math
import random
import re
import time
from collections import defaultdict, deque
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import unquote
import requests

ENDPOINTS = [
    "https://qlever.dev/api/wikidata",
    "https://query-next.wikidata.org/sparql",
]

OUT_DIR = Path("public/data")
ENCOUNTERS_PATH = Path("pipeline/encounters.json")
OVERRIDES_PATH = Path("pipeline/manual_overrides.json")

SHARD_COUNT = 256
MAX_WORK_DEGREE = 55
MAX_EVENT_DEGREE = 45
VALID_IMG_EXTS = (".jpg", ".jpeg", ".png", ".webp")

TYPE_PRIORITY = {
    "meeting": 100,
    "family": 95,
    "mentor": 90,
    "biopic": 88,
    "history": 85,
    "sports": 82,
    "music": 70,
    "score": 68,
    "band": 66,
    "screen": 60,
    "book": 55,
}

DOMAIN_KEYWORDS = [
    ("history", ["politician", "independence", "activist", "freedom", "revolutionary", "prime minister", "president", "monarch", "king", "queen", "emperor", "maharaja", "philosopher", "reformer", "lawyer", "statesman", "general", "officer", "social"]),
    ("sports", ["cricketer", "athlete", "player", "boxer", "wrestler", "badminton", "tennis", "chess", "footballer", "olympic", "swimmer", "shooter", "sprinter", "coach"]),
    ("science", ["scientist", "physicist", "mathematician", "chemist", "engineer", "astronomer", "astronaut", "biologist", "inventor", "economist", "doctor"]),
    ("business", ["businessperson", "entrepreneur", "industrialist", "executive", "billionaire", "investor", "philanthropist", "founder", "banker"]),
    ("music", ["singer", "musician", "composer", "rapper", "songwriter", "band", "sitar", "tabla", "shehnai", "conductor", "pianist", "guitarist", "dj", "playback"]),
    ("cinema", ["actor", "actress", "director", "filmmaker", "producer", "screenwriter", "cinematographer", "comedian", "entertainer", "television", "model"]),
    ("literature", ["writer", "author", "poet", "novelist", "playwright", "journalist", "historian", "painter", "artist"]),
]


def norm_key(text: str) -> str:
    return re.sub(r"[^a-z0-9]", "", text.lower())


def classify_domain(role: str, desc: str) -> str:
    blob = f"{role} {desc}".lower()
    for domain, kws in DOMAIN_KEYWORDS:
        if any(k in blob for k in kws):
            return domain
    return "other"


def extract_image_filename(uri: str) -> str:
    if not uri:
        return ""
    raw = unquote(uri.rsplit("/", 1)[-1]).strip().replace(" ", "_")
    lower = raw.lower()
    if not lower.endswith(VALID_IMG_EXTS):
        return ""
    # Skip signatures or blank placeholder graphics
    if "signature" in lower or "autograph" in lower or "flag_of_" in lower:
        return ""
    return raw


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
                        "User-Agent": "LinkleIndiaGraphBuilder/3.1 (+https://github.com/linkle-game)",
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


def ingest_entity_rows(entities: dict, rows: list[dict], mark_india: bool):
    for r in rows:
        item_id = qid(r["item"]["value"])
        sl = int(r["sitelinks"]["value"])
        role_raw = r.get("role", {}).get("value", "Icon").strip().title()[:32]
        desc_raw = r.get("description", {}).get("value", "").strip()[:76]
        country_raw = r.get("country", {}).get("value", "India" if mark_india else "Global").strip()
        img_file = extract_image_filename(r.get("image", {}).get("value", ""))

        if item_id in entities:
            if mark_india:
                entities[item_id]["is_india"] = 1
            if not entities[item_id]["img"] and img_file:
                entities[item_id]["img"] = img_file
            continue

        entities[item_id] = {
            "name": r["label"]["value"].strip(),
            "sitelinks": sl,
            "notability": min(100, max(1, round(math.log2(max(sl, 1)) * 13))),
            "country": country_raw,
            "role": role_raw,
            "desc": desc_raw,
            "is_india": 1 if mark_india else 0,
            "domain": classify_domain(role_raw, desc_raw),
            "img": img_file,
        }


def fetch_entities(india_sl: int, global_sl: int) -> dict[str, dict]:
    print(f"1/6 Fetching India-first entities (sitelinks >= {india_sl}) + Global legends (>= {global_sl}) with portraits...")
    entities = {}

    q_india_citizens = f"""
    PREFIX wd: <http://www.wikidata.org/entity/>
    PREFIX wdt: <http://www.wikidata.org/prop/direct/>
    PREFIX wikibase: <http://wikiba.se/ontology#>
    PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>
    PREFIX schema: <http://schema.org/>

    SELECT ?item ?label ?sitelinks (SAMPLE(?cLabel) AS ?country) (SAMPLE(?oLabel) AS ?role) (SAMPLE(?desc) AS ?description) (SAMPLE(?img) AS ?image)
    WHERE {{
      {{
        ?item wdt:P31 wd:Q5 .
        VALUES ?nat {{ wd:Q668 wd:Q129286 wd:Q1775277 }}
        ?item wdt:P27 ?nat .
      }}
      UNION
      {{
        ?item wdt:P31 wd:Q215380 .
        ?item wdt:P495 wd:Q668 .
      }}
      ?item wikibase:sitelinks ?sitelinks .
      FILTER(?sitelinks >= {india_sl})
      ?item rdfs:label ?label .
      FILTER(LANG(?label) = "en")
      OPTIONAL {{ ?item schema:description ?desc . FILTER(LANG(?desc) = "en") }}
      OPTIONAL {{ ?item wdt:P27 ?c . ?c rdfs:label ?cLabel . FILTER(LANG(?cLabel) = "en") }}
      OPTIONAL {{ ?item wdt:P106 ?o . ?o rdfs:label ?oLabel . FILTER(LANG(?oLabel) = "en") }}
      OPTIONAL {{ ?item wdt:P18 ?img . }}
    }}
    GROUP BY ?item ?label ?sitelinks
    """
    ingest_entity_rows(entities, run_sparql(q_india_citizens), mark_india=True)
    print(f"    -> India citizens & bands: {len(entities):,}")

    q_india_born = f"""
    PREFIX wd: <http://www.wikidata.org/entity/>
    PREFIX wdt: <http://www.wikidata.org/prop/direct/>
    PREFIX wikibase: <http://wikiba.se/ontology#>
    PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>
    PREFIX schema: <http://schema.org/>

    SELECT ?item ?label ?sitelinks (SAMPLE(?cLabel) AS ?country) (SAMPLE(?oLabel) AS ?role) (SAMPLE(?desc) AS ?description) (SAMPLE(?img) AS ?image)
    WHERE {{
      ?item wdt:P31 wd:Q5 .
      ?item wdt:P19 ?pob .
      ?pob wdt:P17 wd:Q668 .
      ?item wikibase:sitelinks ?sitelinks .
      FILTER(?sitelinks >= {max(india_sl + 2, 8)})
      ?item rdfs:label ?label .
      FILTER(LANG(?label) = "en")
      OPTIONAL {{ ?item schema:description ?desc . FILTER(LANG(?desc) = "en") }}
      OPTIONAL {{ ?item wdt:P27 ?c . ?c rdfs:label ?cLabel . FILTER(LANG(?cLabel) = "en") }}
      OPTIONAL {{ ?item wdt:P106 ?o . ?o rdfs:label ?oLabel . FILTER(LANG(?oLabel) = "en") }}
      OPTIONAL {{ ?item wdt:P18 ?img . }}
    }}
    GROUP BY ?item ?label ?sitelinks
    """
    ingest_entity_rows(entities, run_sparql(q_india_born), mark_india=True)
    print(f"    -> Total India-connected pool: {len(entities):,}")

    q_global = f"""
    PREFIX wd: <http://www.wikidata.org/entity/>
    PREFIX wdt: <http://www.wikidata.org/prop/direct/>
    PREFIX wikibase: <http://wikiba.se/ontology#>
    PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>
    PREFIX schema: <http://schema.org/>

    SELECT ?item ?label ?sitelinks (SAMPLE(?cLabel) AS ?country) (SAMPLE(?oLabel) AS ?role) (SAMPLE(?desc) AS ?description) (SAMPLE(?img) AS ?image)
    WHERE {{
      {{ ?item wdt:P31 wd:Q5 . }} UNION {{ ?item wdt:P31 wd:Q215380 . }}
      ?item wikibase:sitelinks ?sitelinks .
      FILTER(?sitelinks >= {global_sl})
      ?item rdfs:label ?label .
      FILTER(LANG(?label) = "en")
      OPTIONAL {{ ?item schema:description ?desc . FILTER(LANG(?desc) = "en") }}
      OPTIONAL {{ ?item wdt:P27 ?c . ?c rdfs:label ?cLabel . FILTER(LANG(?cLabel) = "en") }}
      OPTIONAL {{ ?item wdt:P106 ?o . ?o rdfs:label ?oLabel . FILTER(LANG(?oLabel) = "en") }}
      OPTIONAL {{ ?item wdt:P18 ?img . }}
    }}
    GROUP BY ?item ?label ?sitelinks
    """
    ingest_entity_rows(entities, run_sparql(q_global), mark_india=False)
    with_img = sum(1 for e in entities.values() if e["img"])
    print(f"    -> Total entities: {len(entities):,} ({with_img:,} with Wikimedia portraits)")
    return entities


def fetch_works_and_events(valid_qids: set[str], india_sl: int, global_sl: int) -> dict[str, dict]:
    print("2/6 Fetching creative works, biopics, bands, historical movements & sports events...")
    works = {}

    def record_rows(rows, edge_type, is_subject=False, is_event=False):
        for r in rows:
            p_id = qid(r["person"]["value"])
            if p_id not in valid_qids:
                continue
            w_id = qid(r["work"]["value"])
            w = works.setdefault(w_id, {
                "title": r["workLabel"]["value"].strip(),
                "sitelinks": int(r["workSl"]["value"]),
                "year": r.get("year", {}).get("value", ""),
                "type": edge_type,
                "is_event": is_event,
                "members": set(),
                "subjects": set(),
            })
            w["members"].add(p_id)
            if is_subject:
                w["subjects"].add(p_id)

    creative_props = [
        ("wdt:P161", "screen"),
        ("wdt:P57",  "screen"),
        ("wdt:P58",  "screen"),
        ("wdt:P344", "screen"),
        ("wdt:P86",  "score"),
        ("wdt:P175", "music"),
        ("wdt:P676", "music"),
        ("wdt:P50",  "book"),
    ]

    for prop, etype in creative_props:
        print(f"    -> {prop} ({etype}) [India deep + Global mainstream]")
        q_in = f"""
        PREFIX wd: <http://www.wikidata.org/entity/>
        PREFIX wdt: <http://www.wikidata.org/prop/direct/>
        PREFIX wikibase: <http://wikiba.se/ontology#>
        PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>

        SELECT ?work ?workLabel ?workSl ?person (SAMPLE(?yr) AS ?year)
        WHERE {{
          ?work {prop} ?person .
          {{ ?work wdt:P495 wd:Q668 . }} UNION {{ ?person wdt:P27 wd:Q668 . }} UNION {{ ?person wdt:P27 wd:Q129286 . }}
          ?work wikibase:sitelinks ?workSl .
          FILTER(?workSl >= 3)
          ?person wikibase:sitelinks ?pSl .
          FILTER(?pSl >= {india_sl})
          ?work rdfs:label ?workLabel .
          FILTER(LANG(?workLabel) = "en")
          OPTIONAL {{ ?work wdt:P577 ?d . BIND(YEAR(?d) AS ?yr) }}
        }}
        GROUP BY ?work ?workLabel ?workSl ?person
        """
        record_rows(run_sparql(q_in), etype)

        q_gl = f"""
        PREFIX wdt: <http://www.wikidata.org/prop/direct/>
        PREFIX wikibase: <http://wikiba.se/ontology#>
        PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>

        SELECT ?work ?workLabel ?workSl ?person (SAMPLE(?yr) AS ?year)
        WHERE {{
          ?work {prop} ?person .
          ?work wikibase:sitelinks ?workSl .
          FILTER(?workSl >= 12)
          ?person wikibase:sitelinks ?pSl .
          FILTER(?pSl >= {global_sl})
          ?work rdfs:label ?workLabel .
          FILTER(LANG(?workLabel) = "en")
          OPTIONAL {{ ?work wdt:P577 ?d . BIND(YEAR(?d) AS ?yr) }}
        }}
        GROUP BY ?work ?workLabel ?workSl ?person
        """
        record_rows(run_sparql(q_gl), etype)

    print("    -> wdt:P921 (Biopics & Book Subjects)")
    q_biopic = f"""
    PREFIX wdt: <http://www.wikidata.org/prop/direct/>
    PREFIX wikibase: <http://wikiba.se/ontology#>
    PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>

    SELECT ?work ?workLabel ?workSl ?person (SAMPLE(?yr) AS ?year)
    WHERE {{
      ?work wdt:P921 ?person .
      ?work wikibase:sitelinks ?workSl .
      FILTER(?workSl >= 4)
      ?person wikibase:sitelinks ?pSl .
      FILTER(?pSl >= {india_sl})
      ?work rdfs:label ?workLabel .
      FILTER(LANG(?workLabel) = "en")
      OPTIONAL {{ ?work wdt:P577 ?d . BIND(YEAR(?d) AS ?yr) }}
    }}
    GROUP BY ?work ?workLabel ?workSl ?person
    """
    record_rows(run_sparql(q_biopic), "biopic", is_subject=True)

    print("    -> wdt:P1344 (Historical Events, Freedom Movements & Sports Tournaments)")
    q_events = f"""
    PREFIX wd: <http://www.wikidata.org/entity/>
    PREFIX wdt: <http://www.wikidata.org/prop/direct/>
    PREFIX wikibase: <http://wikiba.se/ontology#>
    PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>

    SELECT ?work ?workLabel ?workSl ?person (SAMPLE(?yr) AS ?year)
    WHERE {{
      ?person wdt:P1344 ?work .
      {{ ?person wdt:P27 wd:Q668 . }} UNION {{ ?person wdt:P27 wd:Q129286 . }} UNION {{ ?person wikibase:sitelinks ?pSl2 . FILTER(?pSl2 >= {global_sl}) }}
      ?work wikibase:sitelinks ?workSl .
      FILTER(?workSl >= 5)
      ?person wikibase:sitelinks ?pSl .
      FILTER(?pSl >= {india_sl})
      ?work rdfs:label ?workLabel .
      FILTER(LANG(?workLabel) = "en")
      OPTIONAL {{ ?work wdt:P585 ?d . BIND(YEAR(?d) AS ?yr) }}
    }}
    GROUP BY ?work ?workLabel ?workSl ?person
    """
    record_rows(run_sparql(q_events), "history", is_event=True)

    print("    -> wdt:P112 (Co-Founders of Movements, Labs & Companies)")
    q_founders = f"""
    PREFIX wdt: <http://www.wikidata.org/prop/direct/>
    PREFIX wikibase: <http://wikiba.se/ontology#>
    PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>

    SELECT ?work ?workLabel ?workSl ?person (SAMPLE(?yr) AS ?year)
    WHERE {{
      ?work wdt:P112 ?person .
      ?work wikibase:sitelinks ?workSl .
      FILTER(?workSl >= 5)
      ?person wikibase:sitelinks ?pSl .
      FILTER(?pSl >= {india_sl})
      ?work rdfs:label ?workLabel .
      FILTER(LANG(?workLabel) = "en")
      OPTIONAL {{ ?work wdt:P571 ?d . BIND(YEAR(?d) AS ?yr) }}
    }}
    GROUP BY ?work ?workLabel ?workSl ?person
    """
    record_rows(run_sparql(q_founders), "history", is_event=True)

    print("    -> wdt:P463 (Bands & Musical Groups)")
    q_bands = f"""
    PREFIX wd: <http://www.wikidata.org/entity/>
    PREFIX wdt: <http://www.wikidata.org/prop/direct/>
    PREFIX wikibase: <http://wikiba.se/ontology#>
    PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>

    SELECT ?work ?workLabel ?workSl ?person
    WHERE {{
      ?work wdt:P31 wd:Q215380 .
      ?person wdt:P463 ?work .
      ?work wikibase:sitelinks ?workSl .
      FILTER(?workSl >= 5)
      ?person wikibase:sitelinks ?pSl .
      FILTER(?pSl >= {india_sl})
      ?work rdfs:label ?workLabel .
      FILTER(LANG(?workLabel) = "en")
    }}
    """
    for r in run_sparql(q_bands):
        p_id, b_id = qid(r["person"]["value"]), qid(r["work"]["value"])
        if p_id not in valid_qids:
            continue
        w = works.setdefault(b_id, {
            "title": r["workLabel"]["value"].strip(),
            "sitelinks": int(r["workSl"]["value"]),
            "year": "",
            "type": "band",
            "is_event": False,
            "members": set(),
            "subjects": set(),
        })
        w["members"].add(p_id)
        if b_id in valid_qids:
            w["members"].add(b_id)

    print(f"    Collected {len(works):,} candidate works, biopics, bands & events.")
    return works


def fetch_direct_personal_links(valid_qids: set[str], india_sl: int) -> list[tuple[str, str, str, str]]:
    print("3/6 Fetching direct personal links (Family, Mentors, Partners, Notable Associates)...")
    links = []
    direct_props = [
        ("wdt:P26",   "family",  "Married"),
        ("wdt:P22",   "family",  "Parent & Child"),
        ("wdt:P25",   "family",  "Parent & Child"),
        ("wdt:P3373", "family",  "Siblings"),
        ("wdt:P1066", "mentor",  "Mentor & Student"),
        ("wdt:P184",  "mentor",  "Academic Mentor"),
        ("wdt:P1327", "meeting", "Collaborators / Partners"),
        ("wdt:P3342", "meeting", "Notable Association"),
    ]

    for prop, etype, label in direct_props:
        query = f"""
        PREFIX wdt: <http://www.wikidata.org/prop/direct/>
        PREFIX wikibase: <http://wikiba.se/ontology#>

        SELECT ?a ?b
        WHERE {{
          ?a {prop} ?b .
          ?a wikibase:sitelinks ?s1 .
          ?b wikibase:sitelinks ?s2 .
          FILTER(?s1 >= {india_sl} && ?s2 >= {india_sl})
        }}
        """
        count = 0
        for r in run_sparql(query):
            a_id, b_id = qid(r["a"]["value"]), qid(r["b"]["value"])
            if a_id in valid_qids and b_id in valid_qids and a_id != b_id:
                links.append((a_id, b_id, label, etype))
                count += 1
        print(f"    -> {prop} ({label}): {count:,} links")

    return links


def build_graph(entities: dict, works: dict, direct_links: list):
    print("4/6 Assembling multi-layer India + Global knowledge graph...")
    raw_edges = defaultdict(lambda: defaultdict(list))
    kept_works = 0

    for w in works.values():
        members = list(w["members"])
        cap = MAX_EVENT_DEGREE if w["is_event"] else MAX_WORK_DEGREE
        if len(members) < 2 or len(members) > cap:
            continue
        kept_works += 1
        yr = str(w["year"])[:4] if w["year"] else ""
        title = f"{w['title']} ({yr})" if yr.isdigit() else w["title"]
        subjects = w["subjects"]
        base_type = w["type"]

        if w["is_event"] and any(k in title.lower() for k in ["world cup", "olympics", "ipl", "cricket", "championship", "games", "open"]):
            base_type = "sports"

        for i in range(len(members)):
            u = members[i]
            for j in range(i + 1, len(members)):
                v = members[j]
                if u in subjects or v in subjects:
                    etype = "biopic"
                    display_title = f"Portrayed / Subject in {title}"
                else:
                    etype = base_type
                    display_title = title
                score = TYPE_PRIORITY.get(etype, 50) * 1000 + w["sitelinks"]
                meta = (score, display_title, etype)
                raw_edges[u][v].append(meta)
                raw_edges[v][u].append(meta)

    for u, v, label, etype in direct_links:
        score = TYPE_PRIORITY.get(etype, 80) * 1000 + 500
        meta = (score, label, etype)
        raw_edges[u][v].append(meta)
        raw_edges[v][u].append(meta)

    name_index = {}
    for q, e in sorted(entities.items(), key=lambda kv: kv[1]["sitelinks"], reverse=True):
        nk = norm_key(e["name"])
        if nk not in name_index:
            name_index[nk] = q

    def resolve_name(name: str):
        nk = norm_key(name)
        if nk in name_index:
            return name_index[nk]
        for k, q in name_index.items():
            if len(nk) >= 8 and (k.startswith(nk) or nk.startswith(k)):
                return q
        return None

    if ENCOUNTERS_PATH.exists():
        enc_data = json.loads(ENCOUNTERS_PATH.read_text(encoding="utf-8"))
        matched, missed = 0, []
        for item in enc_data.get("encounters", []):
            q1 = resolve_name(item["p1"])
            q2 = resolve_name(item["p2"])
            if q1 and q2 and q1 != q2:
                etype = item.get("type", "meeting")
                score = TYPE_PRIORITY.get(etype, 100) * 1000 + 999
                meta = (score, item["title"], etype)
                raw_edges[q1][q2].append(meta)
                raw_edges[q2][q1].append(meta)
                matched += 1
            else:
                missed.append(f"{item['p1']} <-> {item['p2']}")
        print(f"    -> Merged {matched} verified iconic meetings/conversations ({len(missed)} skipped).")

    if OVERRIDES_PATH.exists():
        overrides = json.loads(OVERRIDES_PATH.read_text(encoding="utf-8"))
        for edge in overrides.get("extra_edges", []):
            q1, q2 = edge.get("q1"), edge.get("q2")
            if q1 in entities and q2 in entities:
                etype = edge.get("type", "music")
                meta = (TYPE_PRIORITY.get(etype, 80) * 1000 + 999, edge["title"], etype)
                raw_edges[q1][q2].append(meta)
                raw_edges[q2][q1].append(meta)

    del works
    gc.collect()

    active_qids = sorted(
        [q for q, nbrs in raw_edges.items() if len(nbrs) >= 2],
        key=lambda q: (entities[q]["is_india"] * 15 + entities[q]["sitelinks"]),
        reverse=True,
    )
    qid_to_idx = {q: i for i, q in enumerate(active_qids)}

    compact_entities = []
    adjacency = {}
    edge_count = 0

    for idx, q in enumerate(active_qids):
        e = entities[q]
        # Compact format: [id, name, role, country, notability, desc, isIndia, domain, imgFile]
        compact_entities.append([
            idx, e["name"], e["role"], e["country"], e["notability"], e["desc"], e["is_india"], e["domain"], e["img"]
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

    india_total = sum(1 for e in compact_entities if e[6] == 1)
    portrait_total = sum(1 for e in compact_entities if e[8])
    print(
        f"    Final Graph: {len(compact_entities):,} connected icons ({india_total:,} India | {portrait_total:,} portraits) | "
        f"{edge_count // 2:,} unique edges."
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
    # Prioritize icons that have portraits for Daily Start/Target cards!
    if tier == "daily":
        india_pool = [e[0] for e in entities if e[6] == 1 and e[4] >= 54 and len(adj[e[0]]) >= 6 and e[8]]
        global_pool = [e[0] for e in entities if e[6] == 0 and e[4] >= 78 and len(adj[e[0]]) >= 10 and e[8]]
        seed = 202611
    elif tier == "grandmaster":
        india_pool = [e[0] for e in entities if e[6] == 1 and 30 <= e[4] <= 74 and len(adj[e[0]]) >= 4 and e[8]]
        global_pool = [e[0] for e in entities if e[6] == 0 and 65 <= e[4] <= 86 and len(adj[e[0]]) >= 6 and e[8]]
        seed = 202612
    else:
        india_pool = [e[0] for e in entities if e[6] == 1 and e[4] >= 40 and len(adj[e[0]]) >= 4]
        global_pool = [e[0] for e in entities if e[6] == 0 and e[4] >= 70 and len(adj[e[0]]) >= 6]
        seed = 202613

    if len(india_pool) < 40:
        india_pool = [e[0] for e in entities if len(adj[e[0]]) >= 3]
    if len(global_pool) < 20:
        global_pool = india_pool

    puzzles = []
    rng = random.Random(seed)
    attempts = 0
    max_attempts = count * 50

    while len(puzzles) < count and attempts < max_attempts:
        attempts += 1
        if rng.random() < 0.68:
            a, b = rng.sample(india_pool, 2)
        else:
            a = rng.choice(india_pool)
            b = rng.choice(global_pool)
            if a == b:
                continue

        if entities[a][7] == entities[b][7] and rng.random() < 0.80:
            continue

        pair_key = tuple(sorted((a, b)))
        if pair_key in used_pairs:
            continue

        base = bfs_shortest(adj, a, b, max_depth=5)
        if not base or len(base) - 1 < 3:
            continue

        taboo_node = max(base[1:-1], key=lambda n: len(adj[n]))
        alt = bfs_shortest(adj, a, b, banned_nodes={taboo_node}, max_depth=5)
        if not alt or not (3 <= len(alt) - 1 <= 5):
            continue

        taboo_titles = []
        if rng.random() < 0.35:
            first_link = adj[alt[0]][alt[1]][0][0]
            if first_link not in {"Married", "Parent & Child", "Siblings"}:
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

    print(f"    Generated {len(puzzles)} {tier} cross-domain puzzles.")
    return puzzles


def write_outputs(entities, adj, daily, grandmaster, endless, edge_count, kept_works):
    print("5/6 Writing static CDN index, puzzles & 256 shards...")
    shards_dir = OUT_DIR / "shards"
    shards_dir.mkdir(parents=True, exist_ok=True)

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
    india_count = sum(1 for e in entities if e[6] == 1)
    portrait_count = sum(1 for e in entities if e[8])
    meta = {
        "edition": "India-First History, Portraits & Pop Culture",
        "builtAt": datetime.now(timezone.utc).isoformat(),
        "entityCount": len(entities),
        "indiaEntityCount": india_count,
        "portraitCount": portrait_count,
        "edgeCount": edge_count,
        "workCount": kept_works,
        "shardCount": SHARD_COUNT,
        "dailyCount": len(daily),
        "grandmasterCount": len(grandmaster),
        "endlessCount": len(endless),
        "totalSizeMB": round(total_bytes / (1024 * 1024), 2),
    }
    (OUT_DIR / "meta.json").write_text(json.dumps(meta, indent=2), encoding="utf-8")

    print(f"6/6 Complete! Output size: {meta['totalSizeMB']} MB | Portraits: {portrait_count:,}/{len(entities):,}")


def main():
    parser = argparse.ArgumentParser(description="Build Linkle India-First History & Portraits graph shards.")
    parser.add_argument("--lite", action="store_true", help="Fast smaller build for quick testing")
    args = parser.parse_args()

    india_sl = 14 if args.lite else 6
    global_sl = 62 if args.lite else 44

    ents = fetch_entities(india_sl, global_sl)
    wks = fetch_works_and_events(set(ents.keys()), india_sl, global_sl)
    direct = fetch_direct_personal_links(set(ents.keys()), india_sl)
    compact, graph, edge_count, kept_works = build_graph(ents, wks, direct)

    used_pairs = set()
    daily = generate_puzzles(compact, graph, 365, "daily", used_pairs)
    grandmaster = generate_puzzles(compact, graph, 365, "grandmaster", used_pairs)
    endless = generate_puzzles(compact, graph, 500, "endless", used_pairs)

    write_outputs(compact, graph, daily, grandmaster, endless, edge_count, kept_works)


if __name__ == "__main__":
    main()
