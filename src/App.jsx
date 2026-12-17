import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  Ban,
  BookOpen,
  Check,
  Clock,
  Compass,
  Film,
  Flag,
  HelpCircle,
  Lightbulb,
  Lock,
  Music,
  Play,
  RefreshCw,
  Search,
  Share2,
  Sparkles,
  Trophy,
  Undo2,
  Users,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { graphClient } from "./engine/graphClient";
import { sfx } from "./engine/audio";
import {
  finalizePuzzleRecord,
  getPuzzleRecord,
  getSoundPref,
  getUserStats,
  savePuzzleProgress,
  setSoundPref,
} from "./engine/storage";

const EDGE_META = {
  screen: { label: "Cinema / TV", Icon: Film, badge: "bg-[#456880]/12 text-[#335166] border-[#456880]/25" },
  music: { label: "Music", Icon: Music, badge: "bg-[#3B6B58]/12 text-[#2B5243] border-[#3B6B58]/25" },
  score: { label: "Score", Icon: Music, badge: "bg-[#B07D2B]/14 text-[#7D5618] border-[#B07D2B]/25" },
  band: { label: "Band", Icon: Users, badge: "bg-[#3B6B58]/12 text-[#2B5243] border-[#3B6B58]/25" },
  book: { label: "Literature", Icon: BookOpen, badge: "bg-[#8C5B3E]/12 text-[#6B4229] border-[#8C5B3E]/25" },
};

function formatTime(ms) {
  const safe = Math.max(0, Math.floor(ms || 0));
  const totalSec = Math.floor(safe / 1000);
  const mins = String(Math.floor(totalSec / 60)).padStart(2, "0");
  const secs = String(totalSec % 60).padStart(2, "0");
  const tenths = Math.floor((safe % 1000) / 100);
  return `${mins}:${secs}.${tenths}`;
}

function getMidnightCountdown() {
  const now = new Date();
  const next = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1, 0, 0, 0);
  const diff = Math.max(0, next - now.getTime());
  const h = String(Math.floor(diff / 3600000)).padStart(2, "0");
  const m = String(Math.floor((diff % 3600000) / 60000)).padStart(2, "0");
  const s = String(Math.floor((diff % 60000) / 1000)).padStart(2, "0");
  return `${h}:${m}:${s}`;
}

export default function App() {
  const [bootState, setBootState] = useState("loading"); // loading | ready | missing_data | error
  const [meta, setMeta] = useState(null);
  const [mode, setMode] = useState("daily"); // daily | grandmaster | endless
  const [endlessIdx, setEndlessIdx] = useState(() => Math.floor(Math.random() * 450));

  const [puzzle, setPuzzle] = useState(null);
  const [status, setStatus] = useState("briefing"); // briefing | playing | won | gaveup
  const [startedAt, setStartedAt] = useState(null);
  const [elapsedMs, setElapsedMs] = useState(0);

  // Bidirectional chains:
  // leftChain: [{ id, edgeFromPrev }] starting at puzzle.start
  // rightChain: [{ id, edgeToNext }] starting at puzzle.target (stored from target inward)
  const [leftChain, setLeftChain] = useState([]);
  const [rightChain, setRightChain] = useState([]);
  const [closingEdge, setClosingEdge] = useState(null);
  const [activeSide, setActiveSide] = useState("left"); // left | right

  const [query, setQuery] = useState("");
  const [results, setResults] = useState([]);
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [feedback, setFeedback] = useState(null); // { type: 'error'|'info'|'hint', text }
  const [shake, setShake] = useState(false);

  const [hintsUsed, setHintsUsed] = useState(0);
  const [hintLoading, setHintLoading] = useState(false);
  const [liveStats, setLiveStats] = useState(null);
  const [optimalPath, setOptimalPath] = useState([]);

  const [soundOn, setSoundOn] = useState(() => getSoundPref());
  const [userStats, setUserStats] = useState(() => getUserStats());
  const [showHelp, setShowHelp] = useState(false);
  const [showResultModal, setShowResultModal] = useState(false);
  const [copied, setCopied] = useState(false);
  const [countdown, setCountdown] = useState(getMidnightCountdown());

  const inputRef = useRef(null);
  const canvasEndRef = useRef(null);

  // 1. Initialize global sharded graph engine
  useEffect(() => {
    let active = true;
    graphClient
      .init()
      .then((m) => {
        if (!active) return;
        setMeta(m);
        setBootState("ready");
      })
      .catch((err) => {
        if (!active) return;
        setBootState(err.code === "DATA_NOT_BUILT" ? "missing_data" : "error");
      });
    return () => {
      active = false;
    };
  }, []);

  // 2. Load puzzle when mode or endlessIdx changes
  useEffect(() => {
    if (bootState !== "ready") return;
    const nextPuzzle = graphClient.getPuzzleForMode(mode, endlessIdx);
    if (!nextPuzzle) return;

    setPuzzle(nextPuzzle);
    setQuery("");
    setResults([]);
    setFeedback(null);
    setOptimalPath([]);
    setCopied(false);

    const isRanked = mode !== "endless";
    const cached = isRanked ? getPuzzleRecord(nextPuzzle.cacheKey) : null;

    if (cached) {
      setStatus(cached.status);
      setStartedAt(cached.startedAt);
      setElapsedMs(
        cached.status === "playing" ? Date.now() - cached.startedAt : cached.elapsedMs
      );
      setLeftChain(cached.leftChain || [{ id: nextPuzzle.start, edgeFromPrev: null }]);
      setRightChain(cached.rightChain || [{ id: nextPuzzle.target, edgeToNext: null }]);
      setClosingEdge(cached.closingEdge || null);
      setHintsUsed(cached.hintsUsed || 0);
      setLiveStats(cached.liveStats || null);
      setActiveSide("left");

      if (cached.status === "won" || cached.status === "gaveup") {
        setShowResultModal(true);
        graphClient.resolveSamplePathWithEdges(nextPuzzle.samplePath).then(setOptimalPath);
      } else {
        setShowResultModal(false);
        // Pre-warm start & target shards in background
        graphClient.getNeighbors(nextPuzzle.start).catch(() => {});
        graphClient.getNeighbors(nextPuzzle.target).catch(() => {});
      }
    } else {
      setStatus("briefing");
      setStartedAt(null);
      setElapsedMs(0);
      setLeftChain([{ id: nextPuzzle.start, edgeFromPrev: null }]);
      setRightChain([{ id: nextPuzzle.target, edgeToNext: null }]);
      setClosingEdge(null);
      setHintsUsed(0);
      setLiveStats(null);
      setActiveSide("left");
      setShowResultModal(false);
    }
  }, [bootState, mode, endlessIdx]);

  // 3. Wall-clock precision timer (anti-cheat: always derived from startedAt)
  useEffect(() => {
    if (status !== "playing" || !startedAt) return;
    const id = setInterval(() => {
      setElapsedMs(Date.now() - startedAt);
    }, 100);
    return () => clearInterval(id);
  }, [status, startedAt]);

  // 4. Midnight UTC countdown & Enter-to-start shortcut
  useEffect(() => {
    const id = setInterval(() => setCountdown(getMidnightCountdown()), 1000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    if (status !== "briefing") return;
    const onKey = (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        handleStartPuzzle();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [status, puzzle, mode, soundOn]);

  const tabooNodeSet = useMemo(() => new Set(puzzle?.tabooNodes || []), [puzzle]);
  const tabooTitleSet = useMemo(() => new Set(puzzle?.tabooTitles || []), [puzzle]);

  const usedNodeSet = useMemo(() => {
    const s = new Set();
    leftChain.forEach((n) => s.add(n.id));
    rightChain.forEach((n) => s.add(n.id));
    return s;
  }, [leftChain, rightChain]);

  const leftFrontierId = leftChain.length ? leftChain[leftChain.length - 1].id : null;
  const rightFrontierId = rightChain.length ? rightChain[rightChain.length - 1].id : null;

  // Steps taken = edges placed so far
  const totalSteps = useMemo(() => {
    const placed = Math.max(0, leftChain.length - 1) + Math.max(0, rightChain.length - 1);
    return closingEdge ? placed + 1 : placed;
  }, [leftChain, rightChain, closingEdge]);

  // 5. Instant offline client search across 35k-50k+ global entities
  useEffect(() => {
    if (status !== "playing" || query.trim().length < 2) {
      setResults([]);
      setSelectedIdx(0);
      return;
    }
    const hits = graphClient.search(query, usedNodeSet, 12);
    setResults(hits);
    setSelectedIdx(0);
  }, [query, status, usedNodeSet]);

  function flashError(text) {
    sfx.error(soundOn);
    setFeedback({ type: "error", text });
    setShake(true);
    setTimeout(() => setShake(false), 340);
  }

  function handleStartPuzzle() {
    if (!puzzle) return;
    const now = Date.now();
    const initialLeft = [{ id: puzzle.start, edgeFromPrev: null }];
    const initialRight = [{ id: puzzle.target, edgeToNext: null }];

    setStatus("playing");
    setStartedAt(now);
    setElapsedMs(0);
    setLeftChain(initialLeft);
    setRightChain(initialRight);
    setClosingEdge(null);
    sfx.start(soundOn);

    if (mode !== "endless") {
      savePuzzleProgress(puzzle.cacheKey, {
        status: "playing",
        startedAt: now,
        elapsedMs: 0,
        leftChain: initialLeft,
        rightChain: initialRight,
        closingEdge: null,
        hintsUsed: 0,
      });
    }

    // Pre-fetch boundary shards for instant first link
    graphClient.getNeighbors(puzzle.start).catch(() => {});
    graphClient.getNeighbors(puzzle.target).catch(() => {});
    setTimeout(() => inputRef.current?.focus(), 60);
  }

  async function completeGame(nextLeft, nextRight, bridgeEdge, finalSteps) {
    const finalMs = Math.max(800, Date.now() - (startedAt || Date.now()));
    setElapsedMs(finalMs);
    setStatus("won");
    setClosingEdge(bridgeEdge);
    setQuery("");
    setResults([]);
    setFeedback(null);
    sfx.win(soundOn);

    // Intermediate bridge nodes (excluding Start and Target)
    const middleNodes = [
      ...nextLeft.slice(1).map((n) => n.id),
      ...[...nextRight].reverse().slice(0, -1).map((n) => n.id),
    ];

    graphClient.resolveSamplePathWithEdges(puzzle.samplePath).then(setOptimalPath);

    let apiStats = null;
    try {
      const resp = await fetch("/api/complete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          puzzleKey: puzzle.cacheKey,
          steps: finalSteps,
          elapsedMs: finalMs,
          bridgeNodeIds: middleNodes,
        }),
      });
      if (resp.ok) apiStats = await resp.json();
    } catch {
      // Offline / local dev fallback
    }

    setLiveStats(apiStats);
    const updated = finalizePuzzleRecord(
      puzzle.cacheKey,
      {
        status: "won",
        startedAt,
        elapsedMs: finalMs,
        leftChain: nextLeft,
        rightChain: nextRight,
        closingEdge: bridgeEdge,
        hintsUsed,
        liveStats: apiStats,
      },
      mode !== "endless"
    );
    setUserStats(updated);
    setTimeout(() => setShowResultModal(true), 420);
  }

  async function handleSelectCandidate(entity) {
    if (!puzzle || status !== "playing") return;

    // 1. Taboo Person check
    if (tabooNodeSet.has(entity.id)) {
      flashError(`${entity.name} is Taboo for this puzzle. Route around them!`);
      return;
    }

    const frontierId = activeSide === "left" ? leftFrontierId : rightFrontierId;
    const oppositeId = activeSide === "left" ? rightFrontierId : leftFrontierId;

    // 2. Validate edge from active frontier -> candidate
    const link = await graphClient.getValidBridge(frontierId, entity.id, tabooTitleSet);
    if (!link.connected) {
      const fEnt = graphClient.getEntity(frontierId);
      flashError(`No verified credit connects ${fEnt?.name} and ${entity.name}.`);
      return;
    }
    if (link.blockedByTabooTitle) {
      flashError(`Their link "${link.blockedByTabooTitle}" is Taboo today!`);
      return;
    }

    let nextLeft = leftChain;
    let nextRight = rightChain;
    if (activeSide === "left") {
      nextLeft = [...leftChain, { id: entity.id, edgeFromPrev: { title: link.title, type: link.type } }];
    } else {
      nextRight = [...rightChain, { id: entity.id, edgeToNext: { title: link.title, type: link.type } }];
    }

    // 3. Check if the new node touches the opposite frontier (AUTO-SNAP VICTORY!)
    const snap = await graphClient.getValidBridge(entity.id, oppositeId, tabooTitleSet);
    if (snap.connected && !snap.blockedByTabooTitle) {
      setLeftChain(nextLeft);
      setRightChain(nextRight);
      const finalSteps = nextLeft.length - 1 + (nextRight.length - 1) + 1;
      await completeGame(nextLeft, nextRight, { title: snap.title, type: snap.type }, finalSteps);
      return;
    }

    // 4. Commit intermediate step
    setLeftChain(nextLeft);
    setRightChain(nextRight);
    setQuery("");
    setResults([]);
    setFeedback({
      type: "info",
      text: `Linked via ${link.title}`,
    });
    sfx.link(soundOn);

    if (mode !== "endless") {
      savePuzzleProgress(puzzle.cacheKey, {
        status: "playing",
        startedAt,
        elapsedMs: Date.now() - startedAt,
        leftChain: nextLeft,
        rightChain: nextRight,
        closingEdge: null,
        hintsUsed,
      });
    }

    // Pre-fetch candidate's shard for snappy next hop
    graphClient.getNeighbors(entity.id).catch(() => {});
    setTimeout(() => {
      canvasEndRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
      inputRef.current?.focus();
    }, 40);
  }

  function handleUndo() {
    if (status !== "playing") return;
    if (activeSide === "left" && leftChain.length > 1) {
      const nextLeft = leftChain.slice(0, -1);
      setLeftChain(nextLeft);
      setFeedback(null);
      if (mode !== "endless") {
        savePuzzleProgress(puzzle.cacheKey, {
          status: "playing",
          startedAt,
          elapsedMs: Date.now() - startedAt,
          leftChain: nextLeft,
          rightChain,
          closingEdge: null,
          hintsUsed,
        });
      }
    } else if (activeSide === "right" && rightChain.length > 1) {
      const nextRight = rightChain.slice(0, -1);
      setRightChain(nextRight);
      setFeedback(null);
      if (mode !== "endless") {
        savePuzzleProgress(puzzle.cacheKey, {
          status: "playing",
          startedAt,
          elapsedMs: Date.now() - startedAt,
          leftChain,
          rightChain: nextRight,
          closingEdge: null,
          hintsUsed,
        });
      }
    }
  }

  async function handleHint() {
    if (status !== "playing" || hintsUsed >= 2 || hintLoading) return;
    setHintLoading(true);
    try {
      const fromId = activeSide === "left" ? leftFrontierId : rightFrontierId;
      const oppId = activeSide === "left" ? rightFrontierId : leftFrontierId;
      const hint = await graphClient.getSmartHint(
        fromId,
        oppId,
        tabooNodeSet,
        tabooTitleSet,
        usedNodeSet,
        puzzle.samplePath
      );
      if (hint && hint.node) {
        const nextHints = hintsUsed + 1;
        setHintsUsed(nextHints);
        sfx.hint(soundOn);
        setFeedback({
          type: "hint",
          text: hint.directWin
            ? `Direct bridge open! Connect straight to ${hint.node.name} via "${hint.bridgeTitle}".`
            : `Try ${hint.node.name} (${hint.node.role}, ${hint.node.country}) via "${hint.bridgeTitle}".`,
        });
        if (mode !== "endless") {
          savePuzzleProgress(puzzle.cacheKey, {
            status: "playing",
            startedAt,
            elapsedMs: Date.now() - startedAt,
            leftChain,
            rightChain,
            closingEdge: null,
            hintsUsed: nextHints,
          });
        }
      } else {
        flashError("No hint available from this branch — try undoing one step.");
      }
    } finally {
      setHintLoading(false);
    }
  }

  function handleGiveUp() {
    if (status !== "playing" || !puzzle) return;
    const finalMs = Date.now() - (startedAt || Date.now());
    setElapsedMs(finalMs);
    setStatus("gaveup");
    graphClient.resolveSamplePathWithEdges(puzzle.samplePath).then(setOptimalPath);

    const updated = finalizePuzzleRecord(
      puzzle.cacheKey,
      {
        status: "gaveup",
        startedAt,
        elapsedMs: finalMs,
        leftChain,
        rightChain,
        closingEdge: null,
        hintsUsed,
      },
      mode !== "endless"
    );
    setUserStats(updated);
    setShowResultModal(true);
  }

  function buildShareText() {
    if (!puzzle) return "";
    const startEnt = graphClient.getEntity(puzzle.start);
    const targetEnt = graphClient.getEntity(puzzle.target);
    const modeLabel =
      mode === "daily"
        ? `LINKLE #${puzzle.displayNumber} 🌍`
        : mode === "grandmaster"
        ? `LINKLE GRANDMASTER #${puzzle.displayNumber} 🏛️`
        : `LINKLE ENDLESS #${puzzle.displayNumber} ∞`;

    if (status === "gaveup") {
      return `${modeLabel}
${startEnt?.name} ➔ ${targetEnt?.name}
🏳️ Revealed (Par ${puzzle.par})
Play at ${window.location.origin}`;
    }

    const icons = [];
    leftChain.slice(1).forEach((n) => icons.push(n.edgeFromPrev?.type === "music" || n.edgeFromPrev?.type === "band" ? "🎵" : n.edgeFromPrev?.type === "book" ? "📚" : "🎬"));
    if (closingEdge) icons.push(closingEdge.type === "music" || closingEdge.type === "band" ? "🎵" : closingEdge.type === "book" ? "📚" : "🎬");
    [...rightChain].reverse().slice(0, -1).forEach((n) => icons.push(n.edgeToNext?.type === "music" || n.edgeToNext?.type === "band" ? "🎵" : n.edgeToNext?.type === "book" ? "📚" : "🎬"));

    const parTag = totalSteps <= puzzle.par ? "PAR!" : `+${totalSteps - puzzle.par}`;
    const rarityLine =
      liveStats?.mode === "live" && liveStats.rarestPct !== null
        ? ` | 💎 Rarest Link: ${liveStats.rarestPct}% | ⚡ Faster than ${liveStats.fasterThanPct}%`
        : "";

    return `${modeLabel}
${startEnt?.name} ➔ ${targetEnt?.name}
${totalSteps} Steps (${parTag}) • ⏱️ ${formatTime(elapsedMs)}${rarityLine}
${icons.join(" ➔ ")}
Can you beat my bridge? ${window.location.origin}`;
  }

  function handleCopyShare() {
    navigator.clipboard.writeText(buildShareText()).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2200);
    });
  }

  function toggleSound() {
    const next = !soundOn;
    setSoundOn(next);
    setSoundPref(next);
  }

  // --- BOOT / DIAGNOSTIC SCREENS ---
  if (bootState === "loading") {
    return (
      <div className="h-[100dvh] w-full flex flex-col items-center justify-center bg-[#F6F3EC] px-6 text-center">
        <div className="w-11 h-11 rounded-2xl bg-[#3B6B58] flex items-center justify-center mb-4 shadow-sm animate-pulse">
          <Compass className="w-6 h-6 text-[#FFFDF9]" />
        </div>
        <h1 className="font-serif-display text-2xl font-semibold text-[#26231F]">Loading Global Archive…</h1>
        <p className="text-sm text-[#6C655B] mt-1.5">Indexing cinema, music, bands & literature</p>
      </div>
    );
  }

  if (bootState === "missing_data" || bootState === "error") {
    return (
      <div className="min-h-[100dvh] w-full flex items-center justify-center bg-[#F6F3EC] p-6">
        <div className="max-w-lg w-full bg-[#FFFDF9] border border-[#E3DDD1] rounded-3xl p-7 shadow-sm">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#B07D2B]/15 text-[#7D5618] text-xs font-semibold mb-4">
            <Sparkles className="w-3.5 h-3.5" /> First-Time Setup Required
          </div>
          <h1 className="font-serif-display text-2xl font-semibold text-[#26231F]">
            Knowledge Graph Shards Not Found Yet
          </h1>
          <p className="text-sm text-[#6C655B] mt-2 leading-relaxed">
            Linkle uses zero hardcoded data. Run the free cloud builder once on GitHub Actions to generate all 35,000+ global artists and 256 CDN shards:
          </p>
          <ol className="mt-4 space-y-2.5 text-sm text-[#26231F] list-decimal list-inside bg-[#F6F3EC] rounded-2xl p-4 border border-[#E3DDD1]">
            <li>Double-click <code className="font-mono-tech font-semibold">3_PUBLISH_TO_GITHUB.bat</code> to push this repo to GitHub.</li>
            <li>Open your GitHub repo → <strong>Actions</strong> tab → <strong>Build Linkle Knowledge Graph</strong> → click <strong>Run workflow</strong>.</li>
            <li>Wait ~2 minutes for the green checkmark. Vercel deploys automatically!</li>
            <li>To play locally on your PC, double-click <code className="font-mono-tech font-semibold">4_SYNC_CLOUD_DATA.bat</code> and refresh this page.</li>
          </ol>
          <button
            onClick={() => window.location.reload()}
            className="mt-5 w-full py-2.5 rounded-xl bg-[#3B6B58] text-[#FFFDF9] font-semibold text-sm hover:bg-[#315B4A] transition cursor-pointer"
          >
            Check Again
          </button>
        </div>
      </div>
    );
  }

  if (!puzzle) return null;

  const startEnt = graphClient.getEntity(puzzle.start);
  const targetEnt = graphClient.getEntity(puzzle.target);
  const tabooEntities = (puzzle.tabooNodes || []).map((id) => graphClient.getEntity(id)).filter(Boolean);
  const activeFrontierEnt = graphClient.getEntity(activeSide === "left" ? leftFrontierId : rightFrontierId);
  const isFinished = status === "won" || status === "gaveup";

  // Build visual ordered bridge list: Left chain -> [Gap or Closing Edge] -> Reversed Right chain
  const reversedRight = [...rightChain].reverse();

  return (
    <div className="h-[100dvh] w-full flex flex-col bg-[#F6F3EC] text-[#26231F] overflow-hidden">
      {/* TOP BAR */}
      <header className="shrink-0 h-14 px-4 lg:px-6 border-b border-[#E3DDD1] bg-[#FFFDF9]/90 backdrop-blur flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-[#3B6B58] flex items-center justify-center shrink-0">
            <span className="font-serif-display text-[#FFFDF9] font-bold text-base">L</span>
          </div>
          <div className="leading-tight">
            <div className="flex items-center gap-2">
              <span className="font-serif-display font-bold text-lg tracking-tight">Linkle</span>
              <span className="hidden sm:inline-block text-[11px] font-mono-tech px-2 py-0.5 rounded-full bg-[#EFEAE0] text-[#6C655B]">
                {meta?.entityCount ? `${meta.entityCount.toLocaleString()} Icons` : "Global"}
              </span>
            </div>
          </div>
        </div>

        {/* MODE SWITCHER */}
        <nav className="flex items-center bg-[#EFEAE0] p-1 rounded-xl text-xs font-semibold">
          {[
            { id: "daily", label: "Daily" },
            { id: "grandmaster", label: "Grandmaster" },
            { id: "endless", label: "Endless" },
          ].map((tab) => (
            <button
              key={tab.id}
              onClick={() => setMode(tab.id)}
              className={`px-3 py-1.5 rounded-lg transition cursor-pointer ${
                mode === tab.id
                  ? "bg-[#FFFDF9] text-[#26231F] shadow-xs"
                  : "text-[#6C655B] hover:text-[#26231F]"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </nav>

        {/* UTILITIES */}
        <div className="flex items-center gap-1.5 sm:gap-2">
          <div className="hidden md:flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#EFEAE0] text-xs font-mono-tech text-[#26231F]">
            <Clock className="w-3.5 h-3.5 text-[#3B6B58]" />
            <span>{formatTime(elapsedMs)}</span>
          </div>
          <button
            onClick={toggleSound}
            title={soundOn ? "Mute sound" : "Enable sound"}
            className="p-2 rounded-lg text-[#6C655B] hover:bg-[#EFEAE0] hover:text-[#26231F] transition cursor-pointer"
          >
            {soundOn ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
          </button>
          <button
            onClick={() => setShowHelp(true)}
            title="How to Play"
            className="p-2 rounded-lg text-[#6C655B] hover:bg-[#EFEAE0] hover:text-[#26231F] transition cursor-pointer"
          >
            <HelpCircle className="w-4 h-4" />
          </button>
          {isFinished && (
            <button
              onClick={() => setShowResultModal(true)}
              className="px-3 py-1.5 rounded-lg bg-[#3B6B58] text-[#FFFDF9] text-xs font-semibold flex items-center gap-1.5 hover:bg-[#315B4A] transition cursor-pointer"
            >
              <Trophy className="w-3.5 h-3.5" /> Results
            </button>
          )}
        </div>
      </header>

      {/* MAIN STUDIO WORKSPACE */}
      <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
        {/* LEFT SIDEBAR: MISSION BRIEFING, TABOOS, LIFELINES */}
        <aside className="shrink-0 lg:w-80 xl:w-88 border-b lg:border-b-0 lg:border-r border-[#E3DDD1] bg-[#FFFDF9]/75 p-4 lg:p-5 flex flex-col gap-3.5 overflow-y-auto">
          <div className="flex items-center justify-between">
            <div>
              <span className="text-[11px] uppercase tracking-wider font-semibold text-[#6C655B]">
                {mode === "daily"
                  ? `Daily Global #${puzzle.displayNumber}`
                  : mode === "grandmaster"
                  ? `Grandmaster #${puzzle.displayNumber}`
                  : `Endless Roll #${puzzle.displayNumber}`}
              </span>
              <div className="flex items-center gap-2 mt-0.5">
                <span className="font-mono-tech text-xs font-semibold px-2 py-0.5 rounded-md bg-[#3B6B58]/12 text-[#2B5243]">
                  PAR {puzzle.par}
                </span>
                <span className="font-mono-tech text-xs text-[#6C655B]">
                  Steps: <strong className="text-[#26231F]">{totalSteps}</strong>
                </span>
                <span className="md:hidden font-mono-tech text-xs text-[#6C655B]">
                  • {formatTime(elapsedMs)}
                </span>
              </div>
            </div>
            {mode === "endless" && (
              <button
                onClick={() => setEndlessIdx((n) => n + 1)}
                className="px-2.5 py-1.5 rounded-lg border border-[#D8D0C1] bg-[#FFFDF9] text-xs font-semibold text-[#26231F] hover:bg-[#EFEAE0] flex items-center gap-1.5 transition cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" /> New Pair
              </button>
            )}
          </div>

          {/* MISSION PAIR */}
          <div className="grid grid-cols-2 lg:grid-cols-1 gap-2.5">
            <div className="p-3 rounded-2xl bg-[#F6F3EC] border border-[#E3DDD1]">
              <div className="text-[10px] font-bold uppercase tracking-wider text-[#3B6B58]">Start From</div>
              {status === "briefing" ? (
                <div className="mt-1 flex items-center gap-1.5 text-sm font-medium text-[#6C655B] blur-[3px] select-none">
                  Hidden Global Icon
                </div>
              ) : (
                <>
                  <div className="font-serif-display font-semibold text-base text-[#26231F] mt-0.5 truncate">
                    {startEnt?.name}
                  </div>
                  <div className="text-[11px] text-[#6C655B] truncate">
                    {startEnt?.role} • {startEnt?.country}
                  </div>
                </>
              )}
            </div>

            <div className="p-3 rounded-2xl bg-[#F6F3EC] border border-[#E3DDD1]">
              <div className="text-[10px] font-bold uppercase tracking-wider text-[#456880]">Bridge To</div>
              {status === "briefing" ? (
                <div className="mt-1 flex items-center gap-1.5 text-sm font-medium text-[#6C655B] blur-[3px] select-none">
                  Hidden Target Icon
                </div>
              ) : (
                <>
                  <div className="font-serif-display font-semibold text-base text-[#26231F] mt-0.5 truncate">
                    {targetEnt?.name}
                  </div>
                  <div className="text-[11px] text-[#6C655B] truncate">
                    {targetEnt?.role} • {targetEnt?.country}
                  </div>
                </>
              )}
            </div>
          </div>

          {/* TABOO SHIELD */}
          <div className="p-3.5 rounded-2xl bg-[#B85840]/8 border border-[#B85840]/20">
            <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#9A422D]">
              <Ban className="w-3.5 h-3.5" /> Taboo Restrictions
            </div>
            {status === "briefing" ? (
              <p className="text-xs text-[#6C655B] mt-1">Revealed when the timer starts.</p>
            ) : (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {tabooEntities.map((ent) => (
                  <span
                    key={ent.id}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#FFFDF9] border border-[#B85840]/30 text-xs font-semibold text-[#9A422D]"
                  >
                    ✕ {ent.name}
                  </span>
                ))}
                {(puzzle.tabooTitles || []).map((title) => (
                  <span
                    key={title}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#FFFDF9] border border-[#B85840]/30 text-xs font-medium text-[#9A422D]"
                  >
                    ✕ {title}
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* ACTION CONTROLS */}
          {status === "playing" && (
            <div className="grid grid-cols-3 lg:grid-cols-1 gap-2 mt-auto">
              <button
                onClick={handleHint}
                disabled={hintsUsed >= 2 || hintLoading}
                className="px-3 py-2 rounded-xl border border-[#D8D0C1] bg-[#FFFDF9] text-xs font-semibold text-[#26231F] hover:bg-[#EFEAE0] disabled:opacity-45 flex items-center justify-center lg:justify-between gap-1.5 transition cursor-pointer"
              >
                <span className="flex items-center gap-1.5">
                  <Lightbulb className="w-3.5 h-3.5 text-[#B07D2B]" />
                  {hintLoading ? "Searching…" : "Hint"}
                </span>
                <span className="font-mono-tech text-[11px] text-[#6C655B]">{2 - hintsUsed} left</span>
              </button>

              <button
                onClick={handleUndo}
                disabled={
                  (activeSide === "left" && leftChain.length <= 1) ||
                  (activeSide === "right" && rightChain.length <= 1)
                }
                className="px-3 py-2 rounded-xl border border-[#D8D0C1] bg-[#FFFDF9] text-xs font-semibold text-[#26231F] hover:bg-[#EFEAE0] disabled:opacity-45 flex items-center justify-center lg:justify-between gap-1.5 transition cursor-pointer"
              >
                <span className="flex items-center gap-1.5">
                  <Undo2 className="w-3.5 h-3.5 text-[#6C655B]" /> Undo Step
                </span>
              </button>

              <button
                onClick={handleGiveUp}
                className="px-3 py-2 rounded-xl border border-[#B85840]/25 bg-[#FFFDF9] text-xs font-semibold text-[#9A422D] hover:bg-[#B85840]/10 flex items-center justify-center lg:justify-between gap-1.5 transition cursor-pointer"
              >
                <span className="flex items-center gap-1.5">
                  <Flag className="w-3.5 h-3.5" /> Reveal Solution
                </span>
              </button>
            </div>
          )}

          {/* LOCKED NOTICE FOR DAILY/GM */}
          {isFinished && mode !== "endless" && (
            <div className="mt-auto p-3 rounded-2xl bg-[#EFEAE0] border border-[#E3DDD1] text-xs text-[#6C655B] flex items-center justify-between">
              <span className="flex items-center gap-1.5 font-medium text-[#26231F]">
                <Lock className="w-3.5 h-3.5 text-[#3B6B58]" /> Locked for today
              </span>
              <span className="font-mono-tech">{countdown}</span>
            </div>
          )}
        </aside>

        {/* RIGHT MAIN AREA: INTERACTIVE BRIDGE CANVAS + COMMAND SEARCH */}
        <main className="flex-1 min-h-0 flex flex-col relative overflow-hidden">
          {status === "briefing" ? (
            /* START BRIEFING OVERLAY */
            <div className="flex-1 flex items-center justify-center p-6">
              <div className="max-w-md w-full bg-[#FFFDF9] border border-[#E3DDD1] rounded-3xl p-7 text-center shadow-xs animate-pop">
                <div className="w-12 h-12 mx-auto rounded-2xl bg-[#3B6B58]/12 text-[#3B6B58] flex items-center justify-center mb-4">
                  <Play className="w-6 h-6 fill-current ml-0.5" />
                </div>
                <h2 className="font-serif-display text-2xl font-semibold text-[#26231F]">
                  {mode === "daily"
                    ? `Daily Global #${puzzle.displayNumber}`
                    : mode === "grandmaster"
                    ? `Grandmaster #${puzzle.displayNumber}`
                    : `Endless Global #${puzzle.displayNumber}`}
                </h2>
                <p className="text-sm text-[#6C655B] mt-2 leading-relaxed">
                  Connect two global icons through shared films, music, scores, bands, or books in{" "}
                  <strong className="text-[#26231F]">Par {puzzle.par} steps</strong> — while steering clear of the Taboo hubs.
                </p>
                <div className="mt-4 flex items-center justify-center gap-4 text-xs text-[#6C655B]">
                  <span className="flex items-center gap-1">
                    <Clock className="w-3.5 h-3.5 text-[#3B6B58]" /> Speed tie-breaker
                  </span>
                  {mode !== "endless" && (
                    <span className="flex items-center gap-1">
                      <Lock className="w-3.5 h-3.5 text-[#B07D2B]" /> One shot per day
                    </span>
                  )}
                </div>
                <button
                  onClick={handleStartPuzzle}
                  className="mt-6 w-full py-3 rounded-2xl bg-[#3B6B58] text-[#FFFDF9] font-semibold text-sm hover:bg-[#315B4A] active:scale-[0.99] transition flex items-center justify-center gap-2 shadow-xs cursor-pointer"
                >
                  <Play className="w-4 h-4 fill-current" /> Start Puzzle & Timer
                </button>
              </div>
            </div>
          ) : (
            <>
              {/* VISUAL BRIDGE CANVAS */}
              <div className="flex-1 overflow-y-auto px-4 sm:px-8 py-6">
                <div className="max-w-2xl mx-auto flex flex-col items-center">
                  {/* LEFT CHAIN (Start -> Forward) */}
                  {leftChain.map((item, i) => {
                    const ent = graphClient.getEntity(item.id);
                    const isFrontier = i === leftChain.length - 1 && !isFinished;
                    const edgeMeta = item.edgeFromPrev
                      ? EDGE_META[item.edgeFromPrev.type] || EDGE_META.screen
                      : null;

                    return (
                      <React.Fragment key={`L-${item.id}-${i}`}>
                        {item.edgeFromPrev && (
                          <div className="flex flex-col items-center my-1">
                            <div className="w-px h-4 bg-[#CFC7B8]" />
                            <div
                              className={`px-3 py-1 rounded-full border text-xs font-medium flex items-center gap-1.5 ${edgeMeta.badge}`}
                            >
                              <edgeMeta.Icon className="w-3.5 h-3.5" />
                              <span>{item.edgeFromPrev.title}</span>
                            </div>
                            <div className="w-px h-4 bg-[#CFC7B8]" />
                          </div>
                        )}
                        <button
                          type="button"
                          disabled={isFinished || !isFrontier}
                          onClick={() => isFrontier && setActiveSide("left")}
                          className={`w-full max-w-md p-3.5 rounded-2xl border text-left transition animate-pop ${
                            isFrontier && activeSide === "left"
                              ? "bg-[#FFFDF9] border-[#3B6B58] ring-2 ring-[#3B6B58]/20 shadow-xs"
                              : "bg-[#FFFDF9] border-[#E3DDD1]"
                          } ${isFrontier ? "cursor-pointer" : "cursor-default"}`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                {i === 0 && (
                                  <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-[#3B6B58]/15 text-[#2B5243]">
                                    Start
                                  </span>
                                )}
                                <span className="font-serif-display font-semibold text-base text-[#26231F] truncate">
                                  {ent?.name}
                                </span>
                              </div>
                              <div className="text-xs text-[#6C655B] truncate mt-0.5">
                                {ent?.role} • {ent?.country}
                              </div>
                            </div>
                            {isFrontier && (
                              <span
                                className={`shrink-0 text-[10px] font-bold uppercase tracking-wider px-2 py-1 rounded-lg ${
                                  activeSide === "left"
                                    ? "bg-[#3B6B58] text-[#FFFDF9]"
                                    : "bg-[#EFEAE0] text-[#6C655B]"
                                }`}
                              >
                                {activeSide === "left" ? "Building →" : "Select"}
                              </span>
                            )}
                          </div>
                        </button>
                      </React.Fragment>
                    );
                  })}

                  {/* CENTER GAP OR CLOSING BRIDGE */}
                  {closingEdge ? (
                    <div className="flex flex-col items-center my-1 animate-pop">
                      <div className="w-px h-5 bg-[#3B6B58]" />
                      <div className="px-3.5 py-1.5 rounded-full bg-[#3B6B58] text-[#FFFDF9] text-xs font-semibold flex items-center gap-1.5 shadow-xs">
                        <Check className="w-3.5 h-3.5" />
                        <span>{closingEdge.title}</span>
                      </div>
                      <div className="w-px h-5 bg-[#3B6B58]" />
                    </div>
                  ) : (
                    <div className="my-4 flex flex-col items-center gap-1.5">
                      <div className="h-6 border-l-2 border-dashed border-[#C7BEB0]" />
                      <div className="px-3 py-1 rounded-full bg-[#EFEAE0] text-[11px] font-semibold text-[#6C655B]">
                        {status === "gaveup" ? "Bridge Incomplete" : "Link from either end"}
                      </div>
                      <div className="h-6 border-l-2 border-dashed border-[#C7BEB0]" />
                    </div>
                  )}

                  {/* RIGHT CHAIN (Reversed: Frontier -> Target) */}
                  {reversedRight.map((item, i) => {
                    const ent = graphClient.getEntity(item.id);
                    const isFrontier = i === 0 && !isFinished;
                    const isTarget = i === reversedRight.length - 1;
                    const edgeMeta = item.edgeToNext
                      ? EDGE_META[item.edgeToNext.type] || EDGE_META.screen
                      : null;

                    return (
                      <React.Fragment key={`R-${item.id}-${i}`}>
                        <button
                          type="button"
                          disabled={isFinished || !isFrontier}
                          onClick={() => isFrontier && setActiveSide("right")}
                          className={`w-full max-w-md p-3.5 rounded-2xl border text-left transition animate-pop ${
                            isFrontier && activeSide === "right"
                              ? "bg-[#FFFDF9] border-[#456880] ring-2 ring-[#456880]/20 shadow-xs"
                              : "bg-[#FFFDF9] border-[#E3DDD1]"
                          } ${isFrontier ? "cursor-pointer" : "cursor-default"}`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                {isTarget && (
                                  <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-[#456880]/15 text-[#335166]">
                                    Target
                                  </span>
                                )}
                                <span className="font-serif-display font-semibold text-base text-[#26231F] truncate">
                                  {ent?.name}
                                </span>
                              </div>
                              <div className="text-xs text-[#6C655B] truncate mt-0.5">
                                {ent?.role} • {ent?.country}
                              </div>
                            </div>
                            {isFrontier && (
                              <span
                                className={`shrink-0 text-[10px] font-bold uppercase tracking-wider px-2 py-1 rounded-lg ${
                                  activeSide === "right"
                                    ? "bg-[#456880] text-[#FFFDF9]"
                                    : "bg-[#EFEAE0] text-[#6C655B]"
                                }`}
                              >
                                {activeSide === "right" ? "← Building" : "Select"}
                              </span>
                            )}
                          </div>
                        </button>
                        {item.edgeToNext && (
                          <div className="flex flex-col items-center my-1">
                            <div className="w-px h-4 bg-[#CFC7B8]" />
                            <div
                              className={`px-3 py-1 rounded-full border text-xs font-medium flex items-center gap-1.5 ${edgeMeta.badge}`}
                            >
                              <edgeMeta.Icon className="w-3.5 h-3.5" />
                              <span>{item.edgeToNext.title}</span>
                            </div>
                            <div className="w-px h-4 bg-[#CFC7B8]" />
                          </div>
                        )}
                      </React.Fragment>
                    );
                  })}
                  <div ref={canvasEndRef} className="h-4" />
                </div>
              </div>

              {/* BOTTOM COMMAND SEARCH DOCK */}
              {status === "playing" && (
                <div className="shrink-0 border-t border-[#E3DDD1] bg-[#FFFDF9] px-4 sm:px-6 py-3.5 relative">
                  <div className="max-w-2xl mx-auto relative">
                    {/* UPWARD AUTOCOMPLETE POPOVER */}
                    {results.length > 0 && (
                      <div className="absolute bottom-full left-0 right-0 mb-2 bg-[#FFFDF9] border border-[#D8D0C1] rounded-2xl shadow-lg max-h-64 overflow-y-auto z-30 divide-y divide-[#EFEAE0]">
                        {results.map((ent, idx) => {
                          const isTaboo = tabooNodeSet.has(ent.id);
                          return (
                            <button
                              key={ent.id}
                              type="button"
                              onClick={() => handleSelectCandidate(ent)}
                              onMouseEnter={() => setSelectedIdx(idx)}
                              className={`w-full px-4 py-2.5 text-left flex items-center justify-between gap-3 transition cursor-pointer ${
                                idx === selectedIdx ? "bg-[#F6F3EC]" : "bg-[#FFFDF9]"
                              }`}
                            >
                              <div className="min-w-0">
                                <div className="font-semibold text-sm text-[#26231F] flex items-center gap-2">
                                  <span className="truncate">{ent.name}</span>
                                  {isTaboo && (
                                    <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-[#B85840]/15 text-[#9A422D]">
                                      TABOO
                                    </span>
                                  )}
                                </div>
                                <div className="text-xs text-[#6C655B] truncate">
                                  {ent.role} • {ent.country}
                                  {ent.desc ? ` — ${ent.desc}` : ""}
                                </div>
                              </div>
                              <ArrowRight className="w-4 h-4 text-[#A39A8E] shrink-0" />
                            </button>
                          );
                        })}
                      </div>
                    )}

                    {/* FEEDBACK BANNER */}
                    {feedback && (
                      <div
                        className={`mb-2 px-3 py-1.5 rounded-xl text-xs font-medium flex items-center justify-between ${
                          feedback.type === "error"
                            ? "bg-[#B85840]/12 text-[#9A422D]"
                            : feedback.type === "hint"
                            ? "bg-[#B07D2B]/14 text-[#7D5618]"
                            : "bg-[#3B6B58]/12 text-[#2B5243]"
                        }`}
                      >
                        <span>{feedback.text}</span>
                        <button
                          onClick={() => setFeedback(null)}
                          className="ml-2 opacity-60 hover:opacity-100 cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}

                    {/* SEARCH INPUT BAR */}
                    <div
                      className={`flex items-center gap-2.5 bg-[#F6F3EC] border rounded-2xl px-3.5 py-2.5 transition ${
                        activeSide === "left"
                          ? "border-[#3B6B58]/45 focus-within:border-[#3B6B58]"
                          : "border-[#456880]/45 focus-within:border-[#456880]"
                      } ${shake ? "animate-shake" : ""}`}
                    >
                      <Search className="w-4 h-4 text-[#6C655B] shrink-0" />
                      <input
                        ref={inputRef}
                        type="text"
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "ArrowDown") {
                            e.preventDefault();
                            setSelectedIdx((i) => Math.min(results.length - 1, i + 1));
                          } else if (e.key === "ArrowUp") {
                            e.preventDefault();
                            setSelectedIdx((i) => Math.max(0, i - 1));
                          } else if (e.key === "Enter" && results[selectedIdx]) {
                            e.preventDefault();
                            handleSelectCandidate(results[selectedIdx]);
                          }
                        }}
                        placeholder={`Link from ${activeFrontierEnt?.name || ""} (actor, musician, director, band, author)…`}
                        className="flex-1 bg-transparent text-sm text-[#26231F] placeholder:text-[#8E867A] focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => setActiveSide((s) => (s === "left" ? "right" : "left"))}
                        className="shrink-0 text-[11px] font-semibold px-2.5 py-1 rounded-lg bg-[#FFFDF9] border border-[#D8D0C1] text-[#26231F] hover:bg-[#EFEAE0] transition cursor-pointer"
                      >
                        Switch End
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </>
          )}
        </main>
      </div>

      {/* VICTORY / RESULTS MODAL */}
      {showResultModal && isFinished && (
        <div className="fixed inset-0 z-50 bg-[#26231F]/45 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[#FFFDF9] border border-[#E3DDD1] rounded-3xl max-w-lg w-full max-h-[90dvh] overflow-y-auto p-6 shadow-xl animate-pop">
            <div className="flex items-start justify-between gap-3">
              <div>
                <span className="text-xs font-bold uppercase tracking-wider text-[#3B6B58]">
                  {status === "won" ? "Bridge Complete" : "Solution Revealed"}
                </span>
                <h3 className="font-serif-display text-2xl font-bold text-[#26231F] mt-0.5">
                  {startEnt?.name} ➔ {targetEnt?.name}
                </h3>
              </div>
              <button
                onClick={() => setShowResultModal(false)}
                className="p-1.5 rounded-lg text-[#6C655B] hover:bg-[#EFEAE0] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* SCORE METRICS */}
            <div className="grid grid-cols-3 gap-2.5 mt-4">
              <div className="p-3 rounded-2xl bg-[#F6F3EC] text-center">
                <div className="text-[11px] text-[#6C655B]">Steps</div>
                <div className="font-mono-tech text-xl font-bold text-[#26231F]">
                  {status === "won" ? totalSteps : "—"}
                </div>
                <div className="text-[11px] text-[#3B6B58] font-semibold">Par {puzzle.par}</div>
              </div>
              <div className="p-3 rounded-2xl bg-[#F6F3EC] text-center">
                <div className="text-[11px] text-[#6C655B]">Time</div>
                <div className="font-mono-tech text-xl font-bold text-[#26231F]">
                  {formatTime(elapsedMs)}
                </div>
                <div className="text-[11px] text-[#6C655B]">
                  {liveStats?.mode === "live" && liveStats.fasterThanPct
                    ? `Faster than ${liveStats.fasterThanPct}%`
                    : "Speed Clock"}
                </div>
              </div>
              <div className="p-3 rounded-2xl bg-[#F6F3EC] text-center">
                <div className="text-[11px] text-[#6C655B]">
                  {liveStats?.mode === "live" ? "Rarest Link" : "Streak"}
                </div>
                <div className="font-mono-tech text-xl font-bold text-[#26231F]">
                  {liveStats?.mode === "live" && liveStats.rarestPct !== null
                    ? `${liveStats.rarestPct}%`
                    : userStats.streak}
                </div>
                <div className="text-[11px] text-[#B07D2B] font-semibold">
                  {liveStats?.mode === "live"
                    ? `${liveStats.totalPlays} global plays`
                    : `Best: ${userStats.maxStreak}`}
                </div>
              </div>
            </div>

            {/* OPTIMAL PAR ROUTE */}
            {optimalPath.length > 0 && (
              <div className="mt-5 p-4 rounded-2xl bg-[#F6F3EC] border border-[#E3DDD1]">
                <div className="text-xs font-bold uppercase tracking-wider text-[#6C655B] mb-2.5">
                  Optimal Par {puzzle.par} Bridge
                </div>
                <div className="space-y-1.5 text-sm">
                  {optimalPath.map((step, i) => (
                    <div key={i} className="flex flex-col">
                      <span className="font-semibold text-[#26231F]">{step.entity?.name}</span>
                      {step.edgeToNext && (
                        <span className="text-xs text-[#3B6B58] pl-3 border-l-2 border-[#3B6B58]/30 my-0.5">
                          ↳ {step.edgeToNext.title}
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* SHARE & NEXT ACTIONS */}
            <div className="mt-5 flex flex-col sm:flex-row gap-2.5">
              <button
                onClick={handleCopyShare}
                className="flex-1 py-2.5 px-4 rounded-xl bg-[#3B6B58] text-[#FFFDF9] font-semibold text-sm hover:bg-[#315B4A] transition flex items-center justify-center gap-2 cursor-pointer"
              >
                {copied ? <Check className="w-4 h-4" /> : <Share2 className="w-4 h-4" />}
                {copied ? "Copied Share Card!" : "Share Result"}
              </button>
              {mode === "endless" ? (
                <button
                  onClick={() => {
                    setShowResultModal(false);
                    setEndlessIdx((n) => n + 1);
                  }}
                  className="py-2.5 px-4 rounded-xl border border-[#D8D0C1] bg-[#FFFDF9] font-semibold text-sm text-[#26231F] hover:bg-[#EFEAE0] transition flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <RefreshCw className="w-4 h-4" /> Next Pair
                </button>
              ) : (
                <button
                  onClick={() => {
                    setShowResultModal(false);
                    setMode(mode === "daily" ? "grandmaster" : "endless");
                  }}
                  className="py-2.5 px-4 rounded-xl border border-[#D8D0C1] bg-[#FFFDF9] font-semibold text-sm text-[#26231F] hover:bg-[#EFEAE0] transition cursor-pointer"
                >
                  {mode === "daily" ? "Try Grandmaster →" : "Play Endless →"}
                </button>
              )}
            </div>

            {mode !== "endless" && (
              <div className="mt-4 text-center text-xs text-[#6C655B] font-mono-tech">
                Next Daily Global puzzle in {countdown} UTC
              </div>
            )}
          </div>
        </div>
      )}

      {/* HOW TO PLAY MODAL */}
      {showHelp && (
        <div className="fixed inset-0 z-50 bg-[#26231F]/45 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[#FFFDF9] border border-[#E3DDD1] rounded-3xl max-w-md w-full p-6 shadow-xl animate-pop">
            <div className="flex items-center justify-between mb-3">
              <h3 className="font-serif-display text-xl font-bold text-[#26231F]">How to Play Linkle</h3>
              <button
                onClick={() => setShowHelp(false)}
                className="p-1.5 rounded-lg text-[#6C655B] hover:bg-[#EFEAE0] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <ul className="space-y-2.5 text-sm text-[#4A453E] leading-relaxed">
              <li>
                <strong>Goal:</strong> Connect the <strong>Start</strong> icon to the <strong>Target</strong> icon in the fewest steps and fastest time.
              </li>
              <li>
                <strong>Valid Links:</strong> Shared credits across <strong>Cinema & TV</strong> (cast, directors, writers, cinematographers), <strong>Music & Scores</strong> (performers, composers, lyricists), <strong>Bands</strong>, and <strong>Books/Manga</strong>.
              </li>
              <li>
                <strong>Build Either Way:</strong> Click either frontier card (or <em>Switch End</em>) to build forward from Start or backward from Target. Touching ends snap together automatically!
              </li>
              <li>
                <strong>Taboos:</strong> Red Taboo stars and titles are banned for the day—find a smarter detour.
              </li>
              <li>
                <strong>Fair Play:</strong> Daily & Grandmaster puzzles lock once completed so everyone gets one true run per day.
              </li>
            </ul>
            <button
              onClick={() => setShowHelp(false)}
              className="mt-5 w-full py-2.5 rounded-xl bg-[#3B6B58] text-[#FFFDF9] font-semibold text-sm hover:bg-[#315B4A] transition cursor-pointer"
            >
              Got It
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
