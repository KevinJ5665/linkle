# Linkle — Global Pop Culture Bridge Game

Zero-hardcoding production web game powered by a live CC0 Wikidata global knowledge graph (35,000–50,000+ actors, directors, musicians, composers, bands & authors), sharded into 256 CDN files for Vercel free-tier hosting.

## Quick Start (Windows)

1. Double-click **`1_SETUP.bat`** — installs lightweight frontend dependencies.
2. Create an empty GitHub repo at `https://github.com/new` and double-click **`3_PUBLISH_TO_GITHUB.bat`**.
3. On GitHub, open **Actions → Build Linkle Knowledge Graph → Run workflow** (builds the entire global database in the cloud with 0% load on your PC).
4. Import your GitHub repo on **https://vercel.com/new** and click **Deploy**.
5. *(Optional)* In Vercel Dashboard → **Storage → Upstash Redis (Free Tier)** → Connect to unlock live global Rarity % and Speed Tie-Breaker leaderboards.
6. *(Optional)* Double-click **`4_SYNC_CLOUD_DATA.bat`** then **`2_RUN_LOCAL.bat`** to test on your own PC.
