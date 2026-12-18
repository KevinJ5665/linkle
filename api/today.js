const LAUNCH_UTC = Date.UTC(2026, 11, 17); // Dec 17, 2026 00:00:00 UTC

export default function handler(req, res) {
  if (req.method !== "GET") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  const nowMs = Date.now();
  const now = new Date(nowMs);
  const utcDate = now.toISOString().slice(0, 10);
  const dayIndex = Math.max(0, Math.floor((nowMs - LAUNCH_UTC) / 86400000));
  const nextResetMs = Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate() + 1,
    0,
    0,
    0
  );

  // Browser always gets fresh global date; Vercel edge caches for 15s to protect free quota
  res.setHeader("Cache-Control", "public, max-age=0, must-revalidate");
  res.setHeader("Vercel-CDN-Cache-Control", "s-maxage=15, stale-while-revalidate=15");

  return res.status(200).json({
    utcDate,
    dayIndex,
    displayNumber: dayIndex + 1,
    serverNowMs: nowMs,
    nextResetMs,
  });
}
