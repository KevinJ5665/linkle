import { Redis } from "@upstash/redis";

const hasRedis = Boolean(
  process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN
);
const redis = hasRedis ? Redis.fromEnv() : null;

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  try {
    const { puzzleKey, steps, elapsedMs, bridgeNodeIds } = req.body || {};

    if (
      typeof puzzleKey !== "string" ||
      !/^[a-z0-9_-]{3,40}$/i.test(puzzleKey) ||
      !Number.isInteger(steps) ||
      steps < 1 ||
      steps > 20 ||
      !Number.isFinite(elapsedMs) ||
      elapsedMs < 800 ||
      elapsedMs > 7200000 ||
      !Array.isArray(bridgeNodeIds) ||
      bridgeNodeIds.length > 18
    ) {
      return res.status(400).json({ error: "Invalid completion payload" });
    }

    if (!redis) {
      return res.status(200).json({
        mode: "local",
        totalPlays: 1,
        rarestPct: null,
        fasterThanPct: null,
        nodeBreakdown: [],
      });
    }

    const ip = String(req.headers["x-forwarded-for"] || "anon")
      .split(",")[0]
      .trim();
    const rateKey = `rl:${ip}`;
    const hits = await redis.incr(rateKey);
    if (hits === 1) await redis.expire(rateKey, 3600);
    if (hits > 30) {
      return res.status(429).json({ error: "Rate limit exceeded. Try later." });
    }

    const cleanNodes = bridgeNodeIds
      .map((n) => String(n))
      .filter((s) => /^(\d{1,6}|live:Q\d{1,12})$/.test(s));

    const totalKey = `p:${puzzleKey}:total`;
    const nodesKey = `p:${puzzleKey}:nodes`;
    const speedKey = `p:${puzzleKey}:speed:${steps}`;

    const pipe = redis.pipeline();
    pipe.incr(totalKey);
    for (const nodeId of cleanNodes) {
      pipe.hincrby(nodesKey, nodeId, 1);
    }

    const timeBucket = Math.round(elapsedMs / 100) * 100;
    const memberId = `${timeBucket}:${Date.now() % 100000}:${Math.floor(Math.random() * 1000)}`;
    pipe.zadd(speedKey, { score: timeBucket, member: memberId });
    pipe.zrank(speedKey, memberId);
    pipe.zcard(speedKey);
    pipe.hgetall(nodesKey);

    const ttlSeconds = 45 * 86400;
    pipe.expire(totalKey, ttlSeconds);
    pipe.expire(nodesKey, ttlSeconds);
    pipe.expire(speedKey, ttlSeconds);

    const results = await pipe.exec();
    const totalPlays = Number(results[0]) || 1;
    const rankIndex = Number(results[cleanNodes.length + 2]) || 0;
    const sameStepCount = Number(results[cleanNodes.length + 3]) || 1;
    const nodeCounts = results[cleanNodes.length + 4] || {};

    const nodeBreakdown = cleanNodes.map((id) => {
      const count = Number(nodeCounts[id] || 1);
      return { id, pct: Math.max(1, Math.min(100, Math.round((count / totalPlays) * 100))) };
    });

    const rarestPct = nodeBreakdown.length
      ? Math.min(...nodeBreakdown.map((n) => n.pct))
      : 100;

    const fasterThanPct =
      sameStepCount <= 1
        ? 99
        : Math.max(
            1,
            Math.min(99, Math.round(((sameStepCount - 1 - rankIndex) / (sameStepCount - 1)) * 100))
          );

    return res.status(200).json({
      mode: "live",
      totalPlays,
      rarestPct,
      fasterThanPct,
      nodeBreakdown,
    });
  } catch (err) {
    console.error("Completion API error:", err);
    return res.status(200).json({
      mode: "local",
      totalPlays: 1,
      rarestPct: null,
      fasterThanPct: null,
      nodeBreakdown: [],
    });
  }
}
