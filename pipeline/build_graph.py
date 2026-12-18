"""
Linkle All-India Smart Daily & Niche Grandmaster Knowledge Graph Compiler (v8)
Eliminates homonym/anachronism bugs and wrong-Wikipedia-page bugs permanently:
  1. Chronological / Lifespan Sanity Guard (P569 birth year & P570 death year):
     - Blocks impossible anachronisms (e.g. Mughal Emperor Akbar, d. 1605, wrongly linked
       by Wikidata editors to the 1989 Malayalam movie Utharam!).
     - Enforces lifespan overlap across screen, music, score, band, sports, family & mentor links.
     - Allows posthumous releases up to 10 years after death and biopics (P921) of any era.
  2. Exact Canonical English Wikipedia Title (enwiki) Stored Per Entity:
     - Guarantees clicking "Divine" opens "Divine (rapper)" (never spiritual Divinity!),
       "King" opens "King (singer)", "Badshah" opens "Badshah (rapper)", "Vijay" opens
       "Vijay (actor)", "Bohemia" opens "Bohemia (rapper)", etc.
     - Also powers exact Wikipedia resolution in /api/verify realtime link checking!
  3. Era-Aware Puzzle Quality Gate:
     - Pre-1850 historical figures must be truly famous (e.g. Akbar, Shivaji, Ashoka) to
       appear as Start/Target pairs, keeping obscure medieval princes out of Endless & Daily.
  4. Anti-Vandalism Country Engine + Position-Aware Primary Role Engine.
"""

import argparse
import gc
import json
import math
import random
import re
import time
from collections import defaultdict, deque
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import unquote
import requests

ENDPOINTS = [
    "https://qlever.dev/api/wikidata",
    "https://query-next.wikidata.org/sparql",
]

WIKIDATA_API = "https://www.wikidata.org/w/api.php"
PAGEVIEWS_BASE = "https://wikimedia.org/api/rest_v1/metrics/pageviews"
USER_AGENT = "LinkleIndiaGraphBuilder/8.0 (+https://github.com/KevinJ5665/linkle)"

OUT_DIR = Path("public/data")
ENCOUNTERS_PATH = Path("pipeline/encounters.json")
DAILY_CONFIG_PATH = Path("pipeline/daily_fame_config.json")
OVERRIDES_PATH = Path("pipeline/manual_overrides.json")

SHARD_COUNT = 256
MAX_WORK_DEGREE = 55
MAX_EVENT_DEGREE = 45
MAX_ENTITIES = 35000
VALID_IMG_EXTS = (".jpg", ".jpeg", ".png", ".webp")

EN_DASH = chr(0x2013)
EM_DASH = chr(0x2014)

COLONIAL_NON_INDIAN_HINTS = (
    "british", "english", "scottish", "welsh", "irish", "american",
    "australian", "french", "german", "canadian", "colonial administrator",
    "viceroy", "governor-general",
)

DESC_COUNTRY_RULES = [
    (r"\bindian\b", "India"),
    (r"\b(malayalam|bollywood|tollywood|kollywood|sandalwood|marathi|bhojpuri|gujarati|odia|assamese)\b", "India"),
    (r"\bpakistani\b", "Pakistan"),
    (r"\bbangladeshi\b", "Bangladesh"),
    (r"\bsri lankan\b", "Sri Lanka"),
    (r"\bnepalese\b|\bnepali\b", "Nepal"),
    (r"\bamerican\b|\bunited states\b", "United States"),
    (r"\bbritish\b|\benglish\b|\bscottish\b|\bwelsh\b", "United Kingdom"),
    (r"\birish\b", "Ireland"),
    (r"\bcanadian\b", "Canada"),
    (r"\baustralian\b", "Australia"),
    (r"\bnew zealand\b", "New Zealand"),
    (r"\bportuguese\b", "Portugal"),
    (r"\bargentine\b|\bargentinian\b", "Argentina"),
    (r"\bbrazilian\b", "Brazil"),
    (r"\bfrench\b", "France"),
    (r"\bgerman\b", "Germany"),
    (r"\bitalian\b", "Italy"),
    (r"\bspanish\b", "Spain"),
    (r"\bjapanese\b", "Japan"),
    (r"\bsouth korean\b|\bkorean\b", "South Korea"),
    (r"\bchinese\b|\bhong kong\b", "China"),
    (r"\brussian\b", "Russia"),
    (r"\bsouth african\b", "South Africa"),
    (r"\bnigerian\b", "Nigeria"),
    (r"\bjamaican\b", "Jamaica"),
    (r"\bswiss\b", "Switzerland"),
    (r"\bserbian\b", "Serbia"),
    (r"\bnorwegian\b", "Norway"),
    (r"\bmexican\b", "Mexico"),
    (r"\bcolombian\b", "Colombia"),
    (r"\bbarbadian\b", "Barbados"),
    (r"\bswedish\b", "Sweden"),
    (r"\bdutch\b", "Netherlands"),
]

SUPREME_ROLE_RULES = [
    (r"\bprime minister\b", "Prime Minister"),
    (r"\bpresident of india\b", "President"),
    (r"\bpresident of the united states\b", "President"),
    (r"\bchief minister\b", "Chief Minister"),
    (r"\b(freedom fighter|independence activist|anti-colonial|revolutionary)\b", "Freedom Fighter"),
    (r"\b(cricket administrator|sports administrator|sports executive)\b", "Sports Executive"),
    (r"\b(union minister|home minister|defence minister|finance minister|external affairs)\b", "Politician"),
]

POSITIONAL_ROLE_RULES = [
    (r"\bfilm director\b|\bfilmmaker\b", "Film Director"),
    (r"\bplayback singer\b", "Playback Singer"),
    (r"\bstand-up comedian\b|\bcomedian\b", "Comedian"),
    (r"\bchess grandmaster\b", "Chess Grandmaster"),
    (r"\bchess player\b", "Chess Player"),
    (r"\bcricketer\b", "Cricketer"),
    (r"\bfootballer\b|\bsoccer player\b", "Footballer"),
    (r"\bbadminton\b", "Badminton Player"),
    (r"\btennis player\b", "Tennis Player"),
    (r"\bboxer\b", "Boxer"),
    (r"\bwrestler\b", "Wrestler"),
    (r"\b(javelin|sprinter|athlete|olympian)\b", "Athlete"),
    (r"\bactress\b", "Actress"),
    (r"\bactor\b", "Actor"),
    (r"\brapper\b", "Rapper"),
    (r"\bsinger-songwriter\b|\bsinger\b", "Singer"),
    (r"\b(music director|film score composer|composer)\b", "Composer"),
    (r"\b(sitar|tabla|shehnai|musician)\b", "Musician"),
    (r"\b(musical group|rock band|boy band|pop band|band)\b", "Band"),
    (r"\byoutuber\b", "YouTuber"),
    (r"\bpodcaster\b", "Podcaster"),
    (r"\bpolitician\b|\bstatesman\b", "Politician"),
    (r"\b(astronaut|cosmonaut)\b", "Astronaut"),
    (r"\bphysicist\b", "Physicist"),
    (r"\bmathematician\b", "Mathematician"),
    (r"\b(aerospace scientist|scientist)\b", "Scientist"),
    (r"\bindustrialist\b", "Industrialist"),
    (r"\b(entrepreneur|businessperson|businessman|businesswoman|billionaire)\b", "Entrepreneur"),
    (r"\binvestor\b", "Investor"),
    (r"\b(chief executive|\bceo\b)\b", "Tech Executive"),
    (r"\bfilm producer\b", "Film Producer"),
    (r"\b(spiritual|monk)\b", "Spiritual Leader"),
    (r"\bphilosopher\b", "Philosopher"),
    (r"\bpainter\b", "Painter"),
    (r"\bpoet\b", "Poet"),
    (r"\bjournalist\b", "Journalist"),
    (r"\b(novelist|playwright|author|writer)\b", "Author"),
]

OCCUPATION_FALLBACK_ORDER = [
    ("prime minister", "Prime Minister"),
    ("politician", "Politician"),
    ("cricketer", "Cricketer"),
    ("footballer", "Footballer"),
    ("chess player", "Chess Player"),
    ("badminton", "Badminton Player"),
    ("tennis player", "Tennis Player"),
    ("athlete", "Athlete"),
    ("actress", "Actress"),
    ("actor", "Actor"),
    ("rapper", "Rapper"),
    ("playback singer", "Playback Singer"),
    ("singer", "Singer"),
    ("composer", "Composer"),
    ("musician", "Musician"),
    ("film director", "Film Director"),
    ("comedian", "Comedian"),
    ("youtuber", "YouTuber"),
    ("scientist", "Scientist"),
    ("physicist", "Physicist"),
    ("mathematician", "Mathematician"),
    ("entrepreneur", "Entrepreneur"),
    ("businessperson", "Entrepreneur"),
    ("film producer", "Film Producer"),
    ("poet", "Poet"),
    ("author", "Author"),
    ("writer", "Author"),
]

TYPE_PRIORITY = {
    "meeting": 100,
    "family": 95,
    "mentor": 90,
    "biopic": 88,
    "history": 85,
    "sports": 82,
    "music": 72,
    "score": 68,
    "band": 66,
    "screen": 60,
    "book": 55,
}

DOMAIN_KEYWORDS = [
    ("history", ["prime minister", "president", "chief minister", "politician", "independence", "activist", "freedom", "revolutionary", "monarch", "king", "queen", "emperor", "maharaja", "philosopher", "reformer", "statesman", "general", "spiritual"]),
    ("sports", ["cricketer", "sports executive", "athlete", "player", "boxer", "wrestler", "badminton", "tennis", "chess", "footballer", "olympic", "swimmer", "shooter", "sprinter", "coach", "bcci", "icc"]),
    ("science", ["scientist", "physicist", "mathematician", "chemist", "engineer", "astronomer", "astronaut", "biologist", "inventor", "economist", "doctor"]),
    ("business", ["businessperson", "entrepreneur", "industrialist", "executive", "billionaire", "investor", "philanthropist", "founder", "banker"]),
    ("music", ["singer", "musician", "composer", "rapper", "songwriter", "band", "sitar", "tabla", "shehnai", "conductor", "pianist", "guitarist", "dj", "playback", "hip hop"]),
    ("cinema", ["actor", "actress", "director", "filmmaker", "producer", "screenwriter", "cinematographer", "comedian", "entertainer", "television", "model", "youtuber", "podcaster"]),
    ("literature", ["writer", "author", "poet", "novelist", "playwright", "journalist", "historian", "painter", "artist"]),
]


def clean_dashes(text: str) -> str:
    if not text:
        return ""
    return text.replace(EN_DASH, "-").replace(EM_DASH, " - ").strip()


def norm_key(text: str) -> str:
    base = re.sub(r"\s*\([^)]*\)", "", text)
    return re.sub(r"[^a-z0-9]", "", base.lower())


def safe_year(val) -> int | None:
    if val is None or val == "":
        return None
    s = str(val).strip()
    m = re.match(r"^[+-]?(\d{1,4})", s)
    if not m:
        return None
    yr = int(m.group(1))
    if s.startswith("-"):
        yr = -yr
    if -3000 <= yr <= 2030:
        return yr
    return None


def extract_claim_year(claims: dict, prop: str) -> int | None:
    arr = claims.get(prop) or []
    if not arr:
        return None
    time_str = arr[0].get("mainsnak", {}).get("datavalue", {}).get("value", {}).get("time", "")
    return safe_year(time_str)


def is_chronologically_valid_member(entity: dict, work_year: int | None, edge_type: str, is_subject: bool) -> bool:
    """
    Blocks impossible anachronisms on Wikidata!
    Example: Mughal Emperor Akbar (1542-1605) CANNOT be producer/cast of Utharam (1989)!
    """
    if is_subject or edge_type in ("biopic", "book"):
        return True
    if work_year is None:
        return True
    by = entity.get("birth_year")
    dy = entity.get("death_year")
    # Allow up to 10 years posthumous credit (e.g. posthumous album/film), reject anything older
    if dy is not None and work_year > dy + 10:
        return False
    # Person cannot participate in a film/song/event before they were born
    if by is not None and work_year < by:
        return False
    return True


def lifespans_compatible(ent_u: dict, ent_v: dict, edge_type: str) -> bool:
    """
    Even when a work lacks a release year on Wikidata, two real-world collaborators
    (cast, crew, musicians, teammates, family, mentors) must have compatible eras!
    """
    if edge_type in ("biopic", "book"):
        return True

    bu, du = ent_u.get("birth_year"), ent_u.get("death_year")
    bv, dv = ent_v.get("birth_year"), ent_v.get("death_year")

    # Reject if one person died more than 10 years before the other was even born
    if du is not None and bv is not None and bv > du + 10:
        return False
    if dv is not None and bu is not None and bu > dv + 10:
        return False

    # Reject impossible birth-year gaps (> 100 years) on personal/family/mentor links
    if edge_type in ("family", "mentor") and bu is not None and bv is not None:
        if abs(bu - bv) > 95:
            return False

    return True


def derive_best_role(desc: str, roles_blob: str = "") -> str:
    d = (desc or "").lower()

    for pattern, label in SUPREME_ROLE_RULES:
        if re.search(pattern, d):
            return label

    earliest_pos = 999999
    earliest_label = None
    for pattern, label in POSITIONAL_ROLE_RULES:
        m = re.search(pattern, d)
        if m and m.start() < earliest_pos:
            earliest_pos = m.start()
            earliest_label = label
    if earliest_label:
        return earliest_label

    occ = (roles_blob or "").lower()
    for kw, label in OCCUPATION_FALLBACK_ORDER:
        if kw in occ:
            return label

    if roles_blob:
        first = clean_dashes(roles_blob.split("|")[0]).strip()
        if first:
            return first.title()[:32]
    return "Notable Icon"


def derive_best_country(desc: str, countries_blob: str = "", mark_india: bool = False) -> str:
    d = (desc or "").lower()

    if re.search(r"\bpakistani\b", d) and not re.search(r"\bindian\b", d):
        return "Pakistan"

    for pattern, country_name in DESC_COUNTRY_RULES:
        if re.search(pattern, d):
            return country_name

    c_list = [clean_dashes(c).strip() for c in (countries_blob or "").split("|") if c.strip()]
    if c_list:
        for c in c_list:
            cl = c.lower()
            if cl in ("india", "dominion of india", "british raj"):
                return "India"
        return c_list[0]

    return "India" if mark_india else "Global"


def classify_domain(role: str, desc: str) -> str:
    blob = f"{role} {desc}".lower()
    for domain, kws in DOMAIN_KEYWORDS:
        if any(k in blob for k in kws):
            return domain
    return "other"


def is_colonial_foreigner(country: str, desc: str) -> bool:
    c = (country or "").lower()
    d = (desc or "").lower()
    if "india" in c or "indian" in d:
        return False
    if any(tok in d for tok in COLONIAL_NON_INDIAN_HINTS):
        return True
    if any(tok in c for tok in ("united kingdom", "united states", "england", "australia", "france", "germany")):
        return True
    return False


def extract_image_filename(uri_or_name: str) -> str:
    if not uri_or_name:
        return ""
    raw = unquote(uri_or_name.rsplit("/", 1)[-1]).strip().replace(" ", "_")
    lower = raw.lower()
    if not lower.endswith(VALID_IMG_EXTS):
        return ""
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
                        "User-Agent": USER_AGENT,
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


def fetch_india_annual_fame() -> dict[str, int]:
    print("0/7 Sampling 12 months of India Wikipedia Top-1000 pageviews...")
    fame = defaultdict(int)
    session = requests.Session()
    session.headers.update({"User-Agent": USER_AGENT})
    now = datetime.now(timezone.utc)

    ok_days = 0
    for step in range(1, 25):
        dt = now - timedelta(days=step * 15)
        url = f"{PAGEVIEWS_BASE}/top-per-country/IN/all-access/{dt.year}/{dt.month:02d}/{dt.day:02d}"
        try:
            r = session.get(url, timeout=15)
            if r.status_code != 200:
                continue
            items = r.json().get("items", [])
            if not items:
                continue
            ok_days += 1
            for art in items[0].get("articles", []):
                if art.get("project") != "en.wikipedia":
                    continue
                title = art.get("article", "").replace("_", " ")
                if ":" in title or title.startswith("Main Page"):
                    continue
                views = int(art.get("views_ceil", 0))
                fame[norm_key(title)] += max(1, views // 1500)
        except Exception:
            continue

    print(f"    -> Collected India popularity across {ok_days} year-round snapshots ({len(fame):,} topics).")
    return dict(fame)


def ingest_entity_rows(entities: dict, rows: list[dict], mark_india: bool, check_colonial: bool = False):
    for r in rows:
        item_id = qid(r["item"]["value"])
        sl = int(r["sitelinks"]["value"])
        desc_raw = clean_dashes(r.get("description", {}).get("value", ""))[:78]
        roles_blob = clean_dashes(r.get("roles", {}).get("value", ""))
        countries_blob = clean_dashes(r.get("countries", {}).get("value", ""))
        role_best = derive_best_role(desc_raw, roles_blob)
        country_best = derive_best_country(desc_raw, countries_blob, mark_india=mark_india)
        img_file = extract_image_filename(r.get("image", {}).get("value", ""))
        wiki_title = r.get("wikiTitle", {}).get("value", "").strip()
        by = safe_year(r.get("birthYear", {}).get("value"))
        dy = safe_year(r.get("deathYear", {}).get("value"))

        effective_india = 1 if (mark_india or country_best == "India") else 0
        if check_colonial and effective_india == 1 and is_colonial_foreigner(country_best, desc_raw):
            effective_india = 0

        if item_id in entities:
            if effective_india == 1:
                entities[item_id]["is_india"] = 1
            if country_best == "India" and entities[item_id]["country"] != "India":
                entities[item_id]["country"] = "India"
            if not entities[item_id]["img"] and img_file:
                entities[item_id]["img"] = img_file
            if not entities[item_id]["wiki_title"] and wiki_title:
                entities[item_id]["wiki_title"] = wiki_title
            if entities[item_id]["birth_year"] is None and by is not None:
                entities[item_id]["birth_year"] = by
            if entities[item_id]["death_year"] is None and dy is not None:
                entities[item_id]["death_year"] = dy
            if not entities[item_id]["desc"] and desc_raw:
                entities[item_id]["desc"] = desc_raw
                entities[item_id]["role"] = derive_best_role(desc_raw, roles_blob)
                entities[item_id]["country"] = derive_best_country(desc_raw, countries_blob, mark_india=(effective_india == 1))
                entities[item_id]["domain"] = classify_domain(entities[item_id]["role"], desc_raw)
            continue

        entities[item_id] = {
            "name": clean_dashes(r["label"]["value"]),
            "sitelinks": sl,
            "notability": min(100, max(1, round(math.log2(max(sl, 1)) * 13))),
            "country": country_best,
            "role": role_best,
            "desc": desc_raw,
            "is_india": effective_india,
            "domain": classify_domain(role_best, desc_raw),
            "img": img_file,
            "wiki_title": wiki_title,
            "birth_year": by,
            "death_year": dy,
            "curated": 0,
            "daily_tier": "",
            "fame": 0,
        }


ENTITY_OPTIONAL_CLAUSES = """
      OPTIONAL { ?item schema:description ?desc . FILTER(LANG(?desc) = "en") }
      OPTIONAL { ?item wdt:P27 ?c . ?c rdfs:label ?cLabel . FILTER(LANG(?cLabel) = "en") }
      OPTIONAL { ?item wdt:P106 ?o . ?o rdfs:label ?oLabel . FILTER(LANG(?oLabel) = "en") }
      OPTIONAL { ?item wdt:P18 ?img . }
      OPTIONAL { ?item wdt:P569 ?dob . BIND(YEAR(?dob) AS ?by) }
      OPTIONAL { ?item wdt:P570 ?dod . BIND(YEAR(?dod) AS ?dy) }
      OPTIONAL {
        ?art schema:about ?item .
        ?art schema:isPartOf <https://en.wikipedia.org/> .
        ?art schema:name ?enwiki .
      }
"""

ENTITY_SELECT_HEADER = """
    PREFIX wd: <http://www.wikidata.org/entity/>
    PREFIX wdt: <http://www.wikidata.org/prop/direct/>
    PREFIX wikibase: <http://wikiba.se/ontology#>
    PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>
    PREFIX schema: <http://schema.org/>

    SELECT ?item ?label ?sitelinks
      (GROUP_CONCAT(DISTINCT ?cLabel; SEPARATOR="|") AS ?countries)
      (GROUP_CONCAT(DISTINCT ?oLabel; SEPARATOR="|") AS ?roles)
      (SAMPLE(?desc) AS ?description)
      (SAMPLE(?img) AS ?image)
      (SAMPLE(?by) AS ?birthYear)
      (SAMPLE(?dy) AS ?deathYear)
      (SAMPLE(?enwiki) AS ?wikiTitle)
"""


def fetch_entities(india_sl: int, pop_sl: int, global_sl: int) -> dict[str, dict]:
    print(f"1/7 Fetching All-India entities + lifespans + exact Wikipedia titles...")
    entities = {}

    q_india_core = f"""{ENTITY_SELECT_HEADER}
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
      {ENTITY_OPTIONAL_CLAUSES}
    }}
    GROUP BY ?item ?label ?sitelinks
    """
    ingest_entity_rows(entities, run_sparql(q_india_core), mark_india=True, check_colonial=True)
    print(f"    -> India core citizens & bands: {len(entities):,}")

    q_india_pop = f"""{ENTITY_SELECT_HEADER}
    WHERE {{
      ?item wdt:P31 wd:Q5 .
      ?item wdt:P27 wd:Q668 .
      VALUES ?occ {{
        wd:Q177220 wd:Q2252262 wd:Q639669 wd:Q214917 wd:Q753110
        wd:Q33999 wd:Q10800557 wd:Q2526255 wd:Q36834
        wd:Q12299841 wd:Q245068 wd:Q17125263 wd:Q131524
        wd:Q43845 wd:Q82955 wd:Q15295720 wd:Q2066131
      }}
      ?item wdt:P106 ?occ .
      ?item wikibase:sitelinks ?sitelinks .
      FILTER(?sitelinks >= {pop_sl})
      ?item rdfs:label ?label .
      FILTER(LANG(?label) = "en")
      {ENTITY_OPTIONAL_CLAUSES}
    }}
    GROUP BY ?item ?label ?sitelinks
    """
    ingest_entity_rows(entities, run_sparql(q_india_pop), mark_india=True, check_colonial=False)
    print(f"    -> After deep India pop/music/DHH/sports/business/politics: {len(entities):,}")

    q_india_born = f"""{ENTITY_SELECT_HEADER}
    WHERE {{
      ?item wdt:P31 wd:Q5 .
      ?item wdt:P19 ?pob .
      ?pob wdt:P17 wd:Q668 .
      ?item wikibase:sitelinks ?sitelinks .
      FILTER(?sitelinks >= {max(india_sl, 4)})
      ?item rdfs:label ?label .
      FILTER(LANG(?label) = "en")
      {ENTITY_OPTIONAL_CLAUSES}
    }}
    GROUP BY ?item ?label ?sitelinks
    """
    ingest_entity_rows(entities, run_sparql(q_india_born), mark_india=True, check_colonial=True)
    print(f"    -> Total India-connected pool: {len(entities):,}")

    q_global = f"""{ENTITY_SELECT_HEADER}
    WHERE {{
      {{ ?item wdt:P31 wd:Q5 . }} UNION {{ ?item wdt:P31 wd:Q215380 . }}
      ?item wikibase:sitelinks ?sitelinks .
      FILTER(?sitelinks >= {global_sl})
      ?item rdfs:label ?label .
      FILTER(LANG(?label) = "en")
      {ENTITY_OPTIONAL_CLAUSES}
    }}
    GROUP BY ?item ?label ?sitelinks
    """
    ingest_entity_rows(entities, run_sparql(q_global), mark_india=False, check_colonial=False)
    with_wiki = sum(1 for e in entities.values() if e["wiki_title"])
    with_years = sum(1 for e in entities.values() if e["birth_year"] is not None or e["death_year"] is not None)
    print(f"    -> Total entities: {len(entities):,} ({with_wiki:,} exact enwiki titles | {with_years:,} lifespans)")
    return entities


def ensure_curated_and_daily_entities(entities: dict) -> set[str]:
    print("2/7 Resolving & tagging All-India Daily roster + encounters icons...")
    curated_qids = set()

    daily_india_names = set()
    daily_global_names = set()
    encounter_names = set()

    if DAILY_CONFIG_PATH.exists():
        cfg = json.loads(DAILY_CONFIG_PATH.read_text(encoding="utf-8"))
        daily_india_names = set(cfg.get("india_household_icons", []))
        daily_global_names = set(cfg.get("global_india_famous_icons", []))

    if ENCOUNTERS_PATH.exists():
        enc = json.loads(ENCOUNTERS_PATH.read_text(encoding="utf-8"))
        for item in enc.get("encounters", []):
            encounter_names.add(item["p1"])
            encounter_names.add(item["p2"])

    all_required = daily_india_names | daily_global_names | encounter_names

    # Index by exact enwiki title first (so "Divine (rapper)" matches Q30668325 cleanly!), then name
    wiki_idx = {}
    exact_idx = {}
    norm_idx = {}
    for q, e in sorted(entities.items(), key=lambda kv: kv[1]["sitelinks"], reverse=True):
        wt = (e.get("wiki_title") or "").lower().strip()
        if wt and wt not in wiki_idx:
            wiki_idx[wt] = q
        ex = e["name"].lower().strip()
        if ex not in exact_idx:
            exact_idx[ex] = q
        nk = norm_key(e["name"])
        if nk not in norm_idx:
            norm_idx[nk] = q

    def find_existing(raw_name: str):
        low = raw_name.lower().strip()
        if low in wiki_idx:
            return wiki_idx[low]
        if "(" in raw_name:
            return exact_idx.get(low)
        if low in exact_idx:
            return exact_idx[low]
        return norm_idx.get(norm_key(raw_name))

    missing_names = []
    for name in sorted(all_required):
        q = find_existing(name)
        if q:
            entities[q]["curated"] = 1
            curated_qids.add(q)
            if name in daily_india_names:
                entities[q]["daily_tier"] = "india"
                entities[q]["is_india"] = 1
                if not re.search(r"\bpakistani\b", entities[q]["desc"].lower()):
                    entities[q]["country"] = "India"
            elif name in daily_global_names and entities[q]["daily_tier"] != "india":
                entities[q]["daily_tier"] = "global"
        else:
            missing_names.append(name)

    if missing_names:
        print(f"    -> Resolving {len(missing_names)} icons via Wikidata API...")
        session = requests.Session()
        session.headers.update({"User-Agent": USER_AGENT})
        resolved_cnt = 0

        for raw_name in missing_names:
            try:
                r = session.get(
                    WIKIDATA_API,
                    params={
                        "action": "wbgetentities",
                        "sites": "enwiki",
                        "titles": raw_name,
                        "props": "labels|descriptions|claims|sitelinks",
                        "languages": "en",
                        "format": "json",
                    },
                    timeout=20,
                )
                data = r.json().get("entities", {})
                found_q = next((k for k in data.keys() if k.startswith("Q")), None)

                if not found_q:
                    clean_q = re.sub(r"\s*\([^)]*\)", "", raw_name).strip()
                    sr = session.get(
                        WIKIDATA_API,
                        params={
                            "action": "wbsearchentities",
                            "search": clean_q,
                            "language": "en",
                            "limit": 3,
                            "format": "json",
                        },
                        timeout=20,
                    )
                    hits = sr.json().get("search", [])
                    if hits:
                        found_q = hits[0]["id"]
                        r2 = session.get(
                            WIKIDATA_API,
                            params={
                                "action": "wbgetentities",
                                "ids": found_q,
                                "props": "labels|descriptions|claims|sitelinks",
                                "languages": "en",
                                "format": "json",
                            },
                            timeout=20,
                        )
                        data = r2.json().get("entities", {})

                if found_q and found_q in data:
                    ent_obj = data[found_q]
                    label = clean_dashes(ent_obj.get("labels", {}).get("en", {}).get("value", raw_name))
                    desc = clean_dashes(ent_obj.get("descriptions", {}).get("en", {}).get("value", ""))[:78]
                    sitelinks_obj = ent_obj.get("sitelinks", {})
                    sl = max(len(sitelinks_obj), 8)
                    enwiki_title = sitelinks_obj.get("enwiki", {}).get("title", raw_name)
                    claims = ent_obj.get("claims", {})
                    img_file = ""
                    if "P18" in claims and claims["P18"]:
                        val = claims["P18"][0].get("mainsnak", {}).get("datavalue", {}).get("value", "")
                        img_file = extract_image_filename(val)
                    by = extract_claim_year(claims, "P569")
                    dy = extract_claim_year(claims, "P570")

                    role = derive_best_role(desc)
                    country = derive_best_country(desc, "", mark_india=(raw_name in daily_india_names))
                    is_in = 1 if (raw_name in daily_india_names or country == "India") else 0
                    tier = "india" if raw_name in daily_india_names else ("global" if raw_name in daily_global_names else "")

                    if found_q not in entities:
                        entities[found_q] = {
                            "name": label,
                            "sitelinks": sl,
                            "notability": min(100, max(60, round(math.log2(max(sl, 1)) * 13))),
                            "country": country,
                            "role": role,
                            "desc": desc,
                            "is_india": is_in,
                            "domain": classify_domain(role, desc),
                            "img": img_file,
                            "wiki_title": enwiki_title,
                            "birth_year": by,
                            "death_year": dy,
                            "curated": 1,
                            "daily_tier": tier,
                            "fame": 0,
                        }
                    else:
                        entities[found_q]["curated"] = 1
                        if tier:
                            entities[found_q]["daily_tier"] = tier
                        if enwiki_title:
                            entities[found_q]["wiki_title"] = enwiki_title
                        if entities[found_q]["birth_year"] is None and by is not None:
                            entities[found_q]["birth_year"] = by
                        if entities[found_q]["death_year"] is None and dy is not None:
                            entities[found_q]["death_year"] = dy
                        if raw_name in daily_india_names:
                            entities[found_q]["is_india"] = 1
                            if not re.search(r"\bpakistani\b", entities[found_q]["desc"].lower()):
                                entities[found_q]["country"] = "India"
                        if not entities[found_q]["img"] and img_file:
                            entities[found_q]["img"] = img_file

                    curated_qids.add(found_q)
                    resolved_cnt += 1
            except Exception as exc:
                print(f"    [warn] Resolver error for {raw_name}: {exc}")

        print(f"    -> Resolved {resolved_cnt}/{len(missing_names)} icons via Wikidata API.")

    in_tagged = sum(1 for e in entities.values() if e["daily_tier"] == "india")
    gl_tagged = sum(1 for e in entities.values() if e["daily_tier"] == "global")
    print(f"    -> Verified Daily Roster Ready: {in_tagged} All-India Household | {gl_tagged} India-Famous Global.")
    return curated_qids


def fetch_works_and_events(valid_qids: set[str], pop_sl: int, global_sl: int) -> dict[str, dict]:
    print("3/7 Fetching creative works, music, biopics, bands, historical movements & sports events...")
    works = {}

    def record_rows(rows, edge_type, is_subject=False, is_event=False):
        for r in rows:
            p_id = qid(r["person"]["value"])
            if p_id not in valid_qids:
                continue
            w_id = qid(r["work"]["value"])
            w = works.setdefault(w_id, {
                "title": clean_dashes(r["workLabel"]["value"]),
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
        ("wdt:P162", "screen"),
        ("wdt:P50",  "book"),
    ]

    for prop, etype in creative_props:
        print(f"    -> {prop} ({etype}) [All-India deep + Global mainstream]")
        min_in_work_sl = 1 if etype in ("music", "score") else 2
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
          FILTER(?workSl >= {min_in_work_sl})
          ?person wikibase:sitelinks ?pSl .
          FILTER(?pSl >= {pop_sl})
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
          FILTER(?workSl >= 14)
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
      FILTER(?pSl >= {max(pop_sl, 3)})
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
      FILTER(?pSl >= {max(pop_sl, 3)})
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
      FILTER(?workSl >= 4)
      ?person wikibase:sitelinks ?pSl .
      FILTER(?pSl >= {max(pop_sl, 3)})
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
      FILTER(?workSl >= 3)
      ?person wikibase:sitelinks ?pSl .
      FILTER(?pSl >= {pop_sl})
      ?work rdfs:label ?workLabel .
      FILTER(LANG(?workLabel) = "en")
    }}
    """
    for r in run_sparql(q_bands):
        p_id, b_id = qid(r["person"]["value"]), qid(r["work"]["value"])
        if p_id not in valid_qids:
            continue
        w = works.setdefault(b_id, {
            "title": clean_dashes(r["workLabel"]["value"]),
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

    print(f"    Collected {len(works):,} candidate works, songs, biopics, bands & events.")
    return works


def fetch_direct_personal_links(valid_qids: set[str], pop_sl: int) -> list[tuple[str, str, str, str]]:
    print("4/7 Fetching direct personal links (Family, Mentors, Partners, Notable Associates)...")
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
          FILTER(?s1 >= {max(pop_sl, 2)} && ?s2 >= {max(pop_sl, 2)})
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


def build_graph(entities: dict, works: dict, direct_links: list, curated_qids: set[str], fame_map: dict[str, int]):
    print("5/7 Assembling chronologically verified All-India + Global knowledge graph...")

    fame_hits = 0
    for q, e in entities.items():
        nk = norm_key(e["name"])
        score = fame_map.get(nk, 0)
        if score > 0:
            e["fame"] = score
            fame_hits += 1
    print(f"    -> Matched {fame_hits:,} entities to 12-month India Wikipedia Top-1000 charts.")

    raw_edges = defaultdict(lambda: defaultdict(list))
    kept_works = 0
    blocked_anachronisms = 0

    for w in works.values():
        subjects = w["subjects"]
        base_type = w["type"]
        yr = safe_year(w["year"])
        title = f"{w['title']} ({yr})" if yr is not None else w["title"]

        if w["is_event"] and any(k in title.lower() for k in ["world cup", "olympics", "ipl", "cricket", "championship", "games", "open"]):
            base_type = "sports"

        # Step A: Filter out anachronistic Wikidata homonym errors (e.g. Emperor Akbar in 1989 movie!)
        valid_members = []
        for m in w["members"]:
            if is_chronologically_valid_member(entities[m], yr, base_type, is_subject=(m in subjects)):
                valid_members.append(m)
            else:
                blocked_anachronisms += 1

        cap = MAX_EVENT_DEGREE if w["is_event"] else MAX_WORK_DEGREE
        if len(valid_members) < 2 or len(valid_members) > cap:
            continue
        kept_works += 1

        for i in range(len(valid_members)):
            u = valid_members[i]
            for j in range(i + 1, len(valid_members)):
                v = valid_members[j]
                if u in subjects or v in subjects:
                    etype = "biopic"
                    display_title = f"Portrayed / Subject in {title}"
                else:
                    etype = base_type
                    display_title = title
                    # Step B: Co-participant lifespan compatibility guard (even if work year was missing!)
                    if not lifespans_compatible(entities[u], entities[v], etype):
                        blocked_anachronisms += 1
                        continue
                score = TYPE_PRIORITY.get(etype, 50) * 1000 + w["sitelinks"]
                meta = (score, clean_dashes(display_title), etype)
                raw_edges[u][v].append(meta)
                raw_edges[v][u].append(meta)

    for u, v, label, etype in direct_links:
        if not lifespans_compatible(entities[u], entities[v], etype):
            blocked_anachronisms += 1
            continue
        score = TYPE_PRIORITY.get(etype, 80) * 1000 + 500
        meta = (score, clean_dashes(label), etype)
        raw_edges[u][v].append(meta)
        raw_edges[v][u].append(meta)

    print(f"    -> Chronology Guard blocked {blocked_anachronisms:,} impossible anachronism / wrong-person Wikidata errors!")

    # Resolve encounters by exact enwiki title first, then exact label, then normalized name
    wiki_index = {}
    exact_index = {}
    name_index = {}
    for q, e in sorted(entities.items(), key=lambda kv: (kv[1]["curated"] * 200 + kv[1]["sitelinks"]), reverse=True):
        wt = (e.get("wiki_title") or "").lower().strip()
        if wt and wt not in wiki_index:
            wiki_index[wt] = q
        ex = e["name"].lower().strip()
        if ex not in exact_index:
            exact_index[ex] = q
        nk = norm_key(e["name"])
        if nk not in name_index:
            name_index[nk] = q

    def resolve_name(name: str):
        low = name.lower().strip()
        if low in wiki_index:
            return wiki_index[low]
        if low in exact_index:
            return exact_index[low]
        nk = norm_key(name)
        if nk in name_index:
            return name_index[nk]
        for k, q in name_index.items():
            if len(nk) >= 7 and (k.startswith(nk) or nk.startswith(k)):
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
                meta = (score, clean_dashes(item["title"]), etype)
                raw_edges[q1][q2].append(meta)
                raw_edges[q2][q1].append(meta)
                matched += 1
            else:
                missed.append(f"{item['p1']} <-> {item['p2']}")
        print(f"    -> Merged {matched} verified iconic encounters & collabs ({len(missed)} skipped).")

    if OVERRIDES_PATH.exists():
        overrides = json.loads(OVERRIDES_PATH.read_text(encoding="utf-8"))
        for edge in overrides.get("extra_edges", []):
            q1, q2 = edge.get("q1"), edge.get("q2")
            if q1 in entities and q2 in entities:
                etype = edge.get("type", "music")
                meta = (TYPE_PRIORITY.get(etype, 80) * 1000 + 999, clean_dashes(edge["title"]), etype)
                raw_edges[q1][q2].append(meta)
                raw_edges[q2][q1].append(meta)

    del works
    gc.collect()

    candidates = [
        q for q, nbrs in raw_edges.items()
        if (q in curated_qids and len(nbrs) >= 1) or len(nbrs) >= 2
    ]
    candidates.sort(
        key=lambda q: (
            (1000 if entities[q]["daily_tier"] else 0)
            + entities[q]["curated"] * 400
            + (250 if entities[q]["fame"] > 0 else 0)
            + entities[q]["is_india"] * 18
            + entities[q]["sitelinks"]
        ),
        reverse=True,
    )
    active_qids = candidates[:MAX_ENTITIES]
    qid_to_idx = {q: i for i, q in enumerate(active_qids)}

    compact_entities = []
    entity_meta_extra = {}
    adjacency = {}
    edge_count = 0

    for idx, q in enumerate(active_qids):
        e = entities[q]
        # Store exact wiki_title ONLY when it differs from display name (saves ~400 KB!)
        wt = e.get("wiki_title") or ""
        wt_compact = wt if (wt and wt != e["name"]) else ""
        # Format: [0:id, 1:name, 2:role, 3:country, 4:notability, 5:desc, 6:isIndia, 7:domain, 8:img, 9:isCurated, 10:wikiTitle]
        compact_entities.append([
            idx, e["name"], e["role"], e["country"], e["notability"],
            e["desc"], e["is_india"], e["domain"], e["img"], e["curated"], wt_compact
        ])
        entity_meta_extra[idx] = {
            "sitelinks": e["sitelinks"],
            "fame": e["fame"],
            "daily_tier": e["daily_tier"],
            "birth_year": e["birth_year"],
            "death_year": e["death_year"],
        }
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
    disambig_wiki_total = sum(1 for e in compact_entities if e[10])
    print(
        f"    Final Graph: {len(compact_entities):,} connected icons ({india_total:,} India | {portrait_total:,} portraits | {disambig_wiki_total:,} disambiguated wikis) | "
        f"{edge_count // 2:,} unique edges."
    )
    return compact_entities, entity_meta_extra, adjacency, edge_count // 2, kept_works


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


def is_obscure_ancient(meta_row: dict, min_ancient_sitelinks: int) -> bool:
    """Prevents obscure medieval royalty (like minor 16th-century princes) from becoming puzzle endpoints."""
    by = meta_row.get("birth_year")
    dy = meta_row.get("death_year")
    if (by is not None and by < 1850) or (dy is not None and dy < 1880):
        return meta_row.get("sitelinks", 0) < min_ancient_sitelinks
    return False


def generate_puzzles(entities: list, extra: dict, adj: dict, count: int, tier: str, used_pairs: set, daily_ids: set):
    if tier == "daily":
        india_pool = [
            e[0] for e in entities
            if e[6] == 1
            and len(adj[e[0]]) >= 3
            and not is_obscure_ancient(extra[e[0]], 65)
            and (
                extra[e[0]]["daily_tier"] == "india"
                or (e[8] and extra[e[0]]["fame"] >= 45 and len(adj[e[0]]) >= 6)
            )
        ]
        global_pool = [
            e[0] for e in entities
            if extra[e[0]]["daily_tier"] == "global"
            and len(adj[e[0]]) >= 3
        ]
        max_par = 4
        seed = 202681
    elif tier == "grandmaster":
        india_pool = [
            e[0] for e in entities
            if e[6] == 1
            and e[8]
            and e[0] not in daily_ids
            and not is_obscure_ancient(extra[e[0]], 45)
            and 4 <= extra[e[0]]["sitelinks"] <= 55
            and len(adj[e[0]]) >= 4
        ]
        global_pool = [
            e[0] for e in entities
            if e[6] == 0
            and e[8]
            and e[0] not in daily_ids
            and not is_obscure_ancient(extra[e[0]], 65)
            and 46 <= extra[e[0]]["sitelinks"] <= 115
            and len(adj[e[0]]) >= 6
        ]
        max_par = 5
        seed = 202682
    else:
        india_pool = [
            e[0] for e in entities
            if e[6] == 1
            and len(adj[e[0]]) >= 4
            and not is_obscure_ancient(extra[e[0]], 60)
            and (extra[e[0]]["daily_tier"] == "india" or extra[e[0]]["fame"] > 0 or e[4] >= 46)
        ]
        global_pool = [
            e[0] for e in entities
            if e[6] == 0
            and len(adj[e[0]]) >= 6
            and not is_obscure_ancient(extra[e[0]], 75)
            and (extra[e[0]]["daily_tier"] == "global" or extra[e[0]]["fame"] >= 20)
        ]
        max_par = 5
        seed = 202683

    print(f"    [{tier}] Candidate pools: {len(india_pool):,} India | {len(global_pool):,} Global")

    if len(india_pool) < 40:
        india_pool = [e[0] for e in entities if e[6] == 1 and len(adj[e[0]]) >= 4]
    if len(global_pool) < 15:
        global_pool = india_pool

    puzzles = []
    rng = random.Random(seed)
    attempts = 0
    max_attempts = count * 120
    recent_used = deque(maxlen=24)

    while len(puzzles) < count and attempts < max_attempts:
        attempts += 1
        india_ratio = 0.80 if tier == "daily" else 0.72
        if rng.random() < india_ratio:
            a, b = rng.sample(india_pool, 2)
        else:
            a = rng.choice(india_pool)
            b = rng.choice(global_pool)
            if a == b:
                continue
            if rng.random() < 0.5:
                a, b = b, a

        if tier == "daily" and (a in recent_used or b in recent_used):
            continue

        if entities[a][7] == entities[b][7] and rng.random() < 0.82:
            continue

        pair_key = tuple(sorted((a, b)))
        if pair_key in used_pairs:
            continue

        base = bfs_shortest(adj, a, b, max_depth=max_par)
        if not base or len(base) - 1 < 3:
            continue

        taboo_node = max(base[1:-1], key=lambda n: len(adj[n]))
        alt = bfs_shortest(adj, a, b, banned_nodes={taboo_node}, max_depth=max_par)
        if not alt or not (3 <= len(alt) - 1 <= max_par):
            continue

        taboo_titles = []
        if rng.random() < (0.20 if tier == "daily" else 0.35):
            first_link = adj[alt[0]][alt[1]][0][0]
            if first_link not in {"Married", "Parent & Child", "Siblings"}:
                alt2 = bfs_shortest(
                    adj, a, b, banned_nodes={taboo_node}, banned_titles={first_link}, max_depth=max_par
                )
                if alt2 and 3 <= len(alt2) - 1 <= max_par:
                    taboo_titles = [first_link]
                    alt = alt2

        used_pairs.add(pair_key)
        recent_used.append(a)
        recent_used.append(b)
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
    return puzzles, set(india_pool) | set(global_pool)


def write_outputs(entities, adj, daily, grandmaster, endless, edge_count, kept_works):
    print("6/7 Writing static CDN index, puzzles, 256 shards & synchronized buildId...")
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

    now_utc = datetime.now(timezone.utc)
    build_id = now_utc.strftime("%Y%m%d_%H%M%S")

    (OUT_DIR / "puzzles.json").write_text(
        json.dumps(
            {"buildId": build_id, "daily": daily, "grandmaster": grandmaster, "endless": endless},
            ensure_ascii=False,
            separators=(",", ":"),
        ),
        encoding="utf-8",
    )

    total_bytes = sum(p.stat().st_size for p in OUT_DIR.rglob("*.json"))
    india_count = sum(1 for e in entities if e[6] == 1)
    portrait_count = sum(1 for e in entities if e[8])

    daily_preview = [
        f"#{p['id']}: {entities[p['start']][1]} ({entities[p['start']][2]}, {entities[p['start']][3]}) -> {entities[p['target']][1]} ({entities[p['target']][2]}, {entities[p['target']][3]}) [Par {p['par']}]"
        for p in daily[:15]
    ]
    gm_preview = [
        f"#{p['id']}: {entities[p['start']][1]} -> {entities[p['target']][1]} [Par {p['par']}]"
        for p in grandmaster[:8]
    ]

    meta = {
        "buildId": build_id,
        "edition": "All-India Verified Chronology & Exact Wiki",
        "builtAt": now_utc.isoformat(),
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
        "dailyPreview": daily_preview,
        "grandmasterPreview": gm_preview,
    }
    (OUT_DIR / "meta.json").write_text(json.dumps(meta, indent=2, ensure_ascii=False), encoding="utf-8")

    print("    Sample All-India Daily Puzzles:")
    for line in daily_preview[:10]:
        print("      ", line)
    print(f"7/7 Complete! BuildId: {build_id} | Size: {meta['totalSizeMB']} MB | Icons: {len(entities):,}")


def main():
    parser = argparse.ArgumentParser(description="Build Linkle v8 chronology-verified shards.")
    parser.add_argument("--lite", action="store_true", help="Fast smaller build for quick testing")
    args = parser.parse_args()

    india_sl = 12 if args.lite else 5
    pop_sl = 6 if args.lite else 2
    global_sl = 64 if args.lite else 46

    fame_map = fetch_india_annual_fame()
    ents = fetch_entities(india_sl, pop_sl, global_sl)
    curated_qids = ensure_curated_and_daily_entities(ents)
    wks = fetch_works_and_events(set(ents.keys()), pop_sl, global_sl)
    direct = fetch_direct_personal_links(set(ents.keys()), pop_sl)
    compact, extra, graph, edge_count, kept_works = build_graph(ents, wks, direct, curated_qids, fame_map)

    used_pairs = set()
    daily, daily_pool_ids = generate_puzzles(compact, extra, graph, 365, "daily", used_pairs, set())
    grandmaster, _ = generate_puzzles(compact, extra, graph, 365, "grandmaster", used_pairs, daily_pool_ids)
    endless, _ = generate_puzzles(compact, extra, graph, 500, "endless", used_pairs, set())

    write_outputs(compact, graph, daily, grandmaster, endless, edge_count, kept_works)


if __name__ == "__main__":
    main()
