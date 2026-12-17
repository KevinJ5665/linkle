import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  Award,
  Ban,
  BookOpen,
  Check,
  Clapperboard,
  Clock,
  Compass,
  Film,
  Flag,
  GraduationCap,
  Handshake,
  Heart,
  HelpCircle,
  Landmark,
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
import Portrait from "./components/Portrait";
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
  meeting: {
    label: "Encounter",
    emoji: "🤝",
    Icon: Handshake,
    badge: "bg-[#B07D2B]/14 text-[#7D5618] border-[#B07D2B]/30",
  },
  history: {
    label: "History",
    emoji: "🏛️",
    Icon: Landmark,
    badge: "bg-[#9E5A3C]/12 text-[#763E25] border-[#9E5A3C]/28",
  },
  biopic: {
    label: "Biopic",
    emoji: "🎭",
    Icon: Clapperboard,
    badge: "bg-[#6A5480]/12 text-[#4E3A63] border-[#6A5480]/28",
  },
  family: {
    label: "Family",
    emoji: "💍",
    Icon: Heart,
    badge: "bg-[#B85840]/12 text-[#8F3E2A] border-[#B85840]/28",
  },
  mentor: {
    label: "Mentor",
    emoji: "🎓",
    Icon: GraduationCap,
    badge: "bg-[#3B6B58]/14 text-[#264D3E] border-[#3B6B58]/30",
  },
  sports: {
    label: "Sports",
    emoji: "🏏",
    Icon: Award,
    badge: "bg-[#2C6E73]/12 text-[#1E5054] border-[#2C6E73]/28",
  },
  screen: {
    label: "Cinema / TV",
    emoji: "🎬",
    Icon: Film,
    badge: "bg-[#456880]/12 text-[#335166] border-[#456880]/25",
  },
  music: {
    label: "Music",
    emoji: "🎵",
    Icon: Music,
    badge: "bg-[#3B6B58]/12 text-[#2B5243] border-[#3B6B58]/25",
  },
  score: {
    label: "Score",
    emoji: "🎼",
    Icon: Music,
    badge: "bg-[#B07D2B]/14 text-[#7D5618] border-[#B07D2B]/25",
  },
  band: {
    label: "Band",
    emoji: "🎸",
    Icon: Users,
    badge: "bg-[#3B6B58]/12 text-[#2B5243] border-[#3B6B58]/25",
  },
  book: {
    label: "Literature",
    emoji: "📚",
    Icon: BookOpen,
    badge: "bg-[#8C5B3E]/12 text-[#6B4229] border-[#8C5B3E]/25",
  },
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
  const [bootState, setBootState] = useState("loading");
  const [meta, setMeta] = useState(null);
  const [mode, setMode] = useState("daily"); // daily | grandmaster | endless
  const [endlessIdx, setEndlessIdx] = useState(() => Math.floor(Math.random() * 450));

  const [puzzle, setPuzzle] = useState(null);
  const [status, setStatus] = useState("briefing"); // briefing | playing | won | gaveup
  const [startedAt, setStartedAt] = useState(null);
  const [elapsedMs, setElapsedMs] = useState(0);

  const [leftChain, setLeftChain] = useState([]);
  const [rightChain, setRightChain] = useState([]);
  const [closingEdge, setClosingEdge] = useState(null);
  const [activeSide, setActiveSide] = useState("left");

  const [query, setQuery] = useState("");
  const [results, setResults] = useState([]);
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [feedback, setFeedback] = useState(null);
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

  useEffect(() => {
    if (status !== "playing" || !startedAt) return;
    const id = setInterval(() => {
      setElapsedMs(Date.now() - startedAt);
    }, 100);
    return () => clearInterval(id);
  }, [status, startedAt]);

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

  const totalSteps = useMemo(() => {
    const placed = Math.max(0, leftChain.length - 1) + Math.max(0, rightChain.length - 1);
    return closingEdge ? placed + 1 : placed;
  }, [leftChain, rightChain, closingEdge]);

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
      // Local fallback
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

    if (tabooNodeSet.has(entity.id)) {
      flashError(`${entity.name} is Taboo for this puzzle. Route around them!`);
      return;
    }

    const frontierId = activeSide === "left" ? leftFrontierId : rightFrontierId;
    const oppositeId = activeSide === "left" ? rightFrontierId : leftFrontierId;

    const link = await graphClient.getValidBridge(frontierId, entity.id, tabooTitleSet);
    if (!link.connected) {
      const fEnt = graphClient.getEntity(frontierId);
      flashError(`No verified meeting, film, movement, or link connects ${fEnt?.name} and ${entity.name}.`);
      return;
    }
    if (link.blockedByTabooTitle) {
      flashError(`Their connection "${link.blockedByTabooTitle}" is Taboo today!`);
      return;
    }

    let nextLeft = leftChain;
    let nextRight = rightChain;
    if (activeSide === "left") {
      nextLeft = [...leftChain, { id: entity.id, edgeFromPrev: { title: link.title, type: link.type } }];
    } else {
      nextRight = [...rightChain, { id: entity.id, edgeToNext: { title: link.title, type: link.type } }];
    }

    const snap = await graphClient.getValidBridge(entity.id, oppositeId, tabooTitleSet);
    if (snap.connected && !snap.blockedByTabooTitle) {
      setLeftChain(nextLeft);
      setRightChain(nextRight);
      const finalSteps = nextLeft.length - 1 + (nextRight.length - 1) + 1;
      await completeGame(nextLeft, nextRight, { title: snap.title, type: snap.type }, finalSteps);
      return;
    }

    setLeftChain(nextLeft);
    setRightChain(nextRight);
    setQuery("");
    setResults([]);
    setFeedback({
      type: "info",
      text: `Connected via ${link.title}`,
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
            ? `Direct bridge open! Connect straight to ${hint.node.name} (${hint.bridgeTitle}).`
            : `Try ${hint.node.name} (${hint.node.role}) — ${hint.bridgeTitle}.`,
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

  function edgeEmoji(type) {
    return (EDGE_META[type] || EDGE_META.screen).emoji;
  }

  function buildShareText() {
    if (!puzzle) return "";
    const startEnt = graphClient.getEntity(puzzle.start);
    const targetEnt = graphClient.getEntity(puzzle.target);
    const modeLabel =
      mode === "daily"
        ? `LINKLE INDIA #${puzzle.displayNumber} 🇮🇳`
        : mode === "grandmaster"
        ? `LINKLE GRANDMASTER #${puzzle.displayNumber} 🏛️`
        : `LINKLE ENDLESS #${puzzle.displayNumber} ∞`;

    if (status === "gaveup") {
      return `${modeLabel}\n${startEnt?.name} ➔ ${targetEnt?.name}\n🏳️ Revealed (Par ${puzzle.par})\nPlay at ${window.location.origin}`;
    }

    const icons = [];
    leftChain.slice(1).forEach((n) => icons.push(edgeEmoji(n.edgeFromPrev?.type)));
    if (closingEdge) icons.push(edgeEmoji(closingEdge.type));
    [...rightChain].reverse().slice(0, -1).forEach((n) => icons.push(edgeEmoji(n.edgeToNext?.type)));

    const parTag = totalSteps <= puzzle.par ? "PAR!" : `+${totalSteps - puzzle.par}`;
    const rarityLine =
      liveStats?.mode === "live" && liveStats.rarestPct !== null
        ? ` | 💎 Rarest Link: ${liveStats.rarestPct}% | ⚡ Faster than ${liveStats.fasterThanPct}%`
        : "";

    return `${modeLabel}\n${startEnt?.name} ➔ ${targetEnt?.name}\n${totalSteps} Steps (${parTag}) • ⏱️ ${formatTime(elapsedMs)}${rarityLine}\n${icons.join(" ➔ ")}\nCan you beat my bridge? ${window.location.origin}`;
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

  if (bootState === "loading") {
    return (
      <div className="h-[100dvh] w-full flex flex-col items-center justify-center bg-[#F6F3EC] px-6 text-center">
        <div className="w-11 h-11 rounded-2xl bg-[#3B6B58] flex items-center justify-center mb-4 shadow-sm animate-pulse">
          <Compass className="w-6 h-6 text-[#FFFDF9]" />
        </div>
        <h1 className="font-serif-display text-2xl font-semibold text-[#26231F]">Loading Archive…</h1>
        <p className="text-sm text-[#6C655B] mt-1.5">Indexing history, meetings, portraits, cinema, cricket & science</p>
      </div>
    );
  }

  if (bootState === "missing_data" || bootState === "error") {
    return (
      <div className="min-h-[100dvh] w-full flex items-center justify-center bg-[#F6F3EC] p-6">
        <div className="max-w-lg w-full bg-[#FFFDF9] border border-[#E3DDD1] rounded-3xl p-7 shadow-sm">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#B07D2B]/15 text-[#7D5618] text-xs font-semibold mb-4">
            <Sparkles className="w-3.5 h-3.5" /> Rebuild Required
          </div>
          <h1 className="font-serif-display text-2xl font-semibold text-[#26231F]">
            Knowledge Graph Shards Not Found
          </h1>
          <p className="text-sm text-[#6C655B] mt-2 leading-relaxed">
            Run <strong>Actions → Build Linkle Knowledge Graph → Run workflow</strong> on GitHub to compile the India-first historical & portrait database.
          </p>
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
                {meta?.entityCount ? `${meta.entityCount.toLocaleString()} Icons` : "India & World"}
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
        {/* LEFT SIDEBAR */}
        <aside className="shrink-0 lg:w-84 xl:w-92 border-b lg:border-b-0 lg:border-r border-[#E3DDD1] bg-[#FFFDF9]/75 p-4 lg:p-5 flex flex-col gap-3.5 overflow-y-auto">
          <div className="flex items-center justify-between">
            <div>
              <span className="text-[11px] uppercase tracking-wider font-semibold text-[#6C655B]">
                {mode === "daily"
                  ? `Daily India #${puzzle.displayNumber}`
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

          {/* MISSION PAIR WITH PORTRAITS */}
          <div className="grid grid-cols-2 lg:grid-cols-1 gap-2.5">
            <div className="p-3 rounded-2xl bg-[#F6F3EC] border border-[#E3DDD1] flex items-center gap-3">
              {status === "briefing" ? (
                <div className="w-11 h-11 rounded-xl bg-[#E5DFD3] border border-[#D8D0C1] shrink-0 flex items-center justify-center text-[#8E867A] font-serif-display font-bold">
                  ?
                </div>
              ) : (
                <Portrait entity={startEnt} size="lg" className="ring-2 ring-[#3B6B58]/20" />
              )}
              <div className="min-w-0">
                <div className="text-[10px] font-bold uppercase tracking-wider text-[#3B6B58]">Start From</div>
                {status === "briefing" ? (
                  <div className="mt-0.5 text-sm font-medium text-[#6C655B] blur-[3px] select-none">
                    Hidden Icon
                  </div>
                ) : (
                  <>
                    <div className="font-serif-display font-semibold text-sm sm:text-base text-[#26231F] truncate">
                      {startEnt?.name}
                    </div>
                    <div className="text-[11px] text-[#6C655B] truncate">
                      {startEnt?.role} • {startEnt?.country}
                    </div>
                  </>
                )}
              </div>
            </div>

            <div className="p-3 rounded-2xl bg-[#F6F3EC] border border-[#E3DDD1] flex items-center gap-3">
              {status === "briefing" ? (
                <div className="w-11 h-11 rounded-xl bg-[#E5DFD3] border border-[#D8D0C1] shrink-0 flex items-center justify-center text-[#8E867A] font-serif-display font-bold">
                  ?
                </div>
              ) : (
                <Portrait entity={targetEnt} size="lg" className="ring-2 ring-[#456880]/20" />
              )}
              <div className="min-w-0">
                <div className="text-[10px] font-bold uppercase tracking-wider text-[#456880]">Bridge To</div>
                {status === "briefing" ? (
                  <div className="mt-0.5 text-sm font-medium text-[#6C655B] blur-[3px] select-none">
                    Hidden Target
                  </div>
                ) : (
                  <>
                    <div className="font-serif-display font-semibold text-sm sm:text-base text-[#26231F] truncate">
                      {targetEnt?.name}
                    </div>
                    <div className="text-[11px] text-[#6C655B] truncate">
                      {targetEnt?.role} • {targetEnt?.country}
                    </div>
                  </>
                )}
              </div>
            </div>
          </div>

          {/* TABOO SHIELD WITH MINI PORTRAITS */}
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
                    className="inline-flex items-center gap-1.5 pl-1 pr-2.5 py-1 rounded-full bg-[#FFFDF9] border border-[#B85840]/30 text-xs font-semibold text-[#9A422D]"
                  >
                    <Portrait entity={ent} size="xs" muted />
                    <span>{ent.name}</span>
                    <span className="opacity-70 text-[10px]">✕</span>
                  </span>
                ))}
                {(puzzle.tabooTitles || []).map((title) => (
                  <span
                    key={title}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#FFFDF9] border border-[#B85840]/30 text-xs font-medium text-[#9A422D]"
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

          {isFinished && mode !== "endless" && (
            <div className="mt-auto p-3 rounded-2xl bg-[#EFEAE0] border border-[#E3DDD1] text-xs text-[#6C655B] flex items-center justify-between">
              <span className="flex items-center gap-1.5 font-medium text-[#26231F]">
                <Lock className="w-3.5 h-3.5 text-[#3B6B58]" /> Locked for today
              </span>
              <span className="font-mono-tech">{countdown}</span>
            </div>
          )}
        </aside>

        {/* RIGHT MAIN AREA */}
        <main className="flex-1 min-h-0 flex flex-col relative overflow-hidden">
          {status === "briefing" ? (
            <div className="flex-1 flex items-center justify-center p-6">
              <div className="max-w-md w-full bg-[#FFFDF9] border border-[#E3DDD1] rounded-3xl p-7 text-center shadow-xs animate-pop">
                <div className="w-12 h-12 mx-auto rounded-2xl bg-[#3B6B58]/12 text-[#3B6B58] flex items-center justify-center mb-4">
                  <Play className="w-6 h-6 fill-current ml-0.5" />
                </div>
                <h2 className="font-serif-display text-2xl font-semibold text-[#26231F]">
                  {mode === "daily"
                    ? `Daily India #${puzzle.displayNumber}`
                    : mode === "grandmaster"
                    ? `Grandmaster #${puzzle.displayNumber}`
                    : `Endless Bridge #${puzzle.displayNumber}`}
                </h2>
                <p className="text-sm text-[#6C655B] mt-2 leading-relaxed">
                  Bridge two icons in <strong className="text-[#26231F]">Par {puzzle.par} steps</strong> — from freedom fighters and scientists to cricketers, filmmakers, and global legends.
                </p>

                <div className="mt-4 flex flex-wrap items-center justify-center gap-1.5 text-[11px] font-medium text-[#524B42]">
                  {["🤝 Meetings", "🏛️ History", "🎭 Biopics", "🏏 Sports", "🎬 Cinema", "🎵 Music", "💍 Family"].map((tag) => (
                    <span key={tag} className="px-2.5 py-1 rounded-full bg-[#F6F3EC] border border-[#E3DDD1]">
                      {tag}
                    </span>
                  ))}
                </div>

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
              {/* VISUAL BRIDGE CANVAS WITH PORTRAITS */}
              <div className="flex-1 overflow-y-auto px-4 sm:px-8 py-6">
                <div className="max-w-2xl mx-auto flex flex-col items-center">
                  {/* LEFT CHAIN */}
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
                              className={`px-3 py-1 rounded-full border text-xs font-medium flex items-center gap-1.5 text-center max-w-md ${edgeMeta.badge}`}
                            >
                              <edgeMeta.Icon className="w-3.5 h-3.5 shrink-0" />
                              <span>{item.edgeFromPrev.title}</span>
                            </div>
                            <div className="w-px h-4 bg-[#CFC7B8]" />
                          </div>
                        )}
                        <button
                          type="button"
                          disabled={isFinished || !isFrontier}
                          onClick={() => isFrontier && setActiveSide("left")}
                          className={`w-full max-w-md p-3 rounded-2xl border text-left transition animate-pop ${
                            isFrontier && activeSide === "left"
                              ? "bg-[#FFFDF9] border-[#3B6B58] ring-2 ring-[#3B6B58]/20 shadow-xs"
                              : "bg-[#FFFDF9] border-[#E3DDD1]"
                          } ${isFrontier ? "cursor-pointer" : "cursor-default"}`}
                        >
                          <div className="flex items-center justify-between gap-3">
                            <div className="flex items-center gap-3 min-w-0">
                              <Portrait entity={ent} size="xl" />
                              <div className="min-w-0">
                                <div className="flex items-center gap-2">
                                  {i === 0 && (
                                    <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-[#3B6B58]/15 text-[#2B5243] shrink-0">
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
                      <div className="px-3.5 py-1.5 rounded-full bg-[#3B6B58] text-[#FFFDF9] text-xs font-semibold flex items-center gap-1.5 shadow-xs text-center max-w-md">
                        <Check className="w-3.5 h-3.5 shrink-0" />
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

                  {/* RIGHT CHAIN */}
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
                          className={`w-full max-w-md p-3 rounded-2xl border text-left transition animate-pop ${
                            isFrontier && activeSide === "right"
                              ? "bg-[#FFFDF9] border-[#456880] ring-2 ring-[#456880]/20 shadow-xs"
                              : "bg-[#FFFDF9] border-[#E3DDD1]"
                          } ${isFrontier ? "cursor-pointer" : "cursor-default"}`}
                        >
                          <div className="flex items-center justify-between gap-3">
                            <div className="flex items-center gap-3 min-w-0">
                              <Portrait entity={ent} size="xl" />
                              <div className="min-w-0">
                                <div className="flex items-center gap-2">
                                  {isTarget && (
                                    <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-[#456880]/15 text-[#335166] shrink-0">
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
                              className={`px-3 py-1 rounded-full border text-xs font-medium flex items-center gap-1.5 text-center max-w-md ${edgeMeta.badge}`}
                            >
                              <edgeMeta.Icon className="w-3.5 h-3.5 shrink-0" />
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

              {/* BOTTOM COMMAND SEARCH DOCK WITH PORTRAIT THUMBNAILS */}
              {status === "playing" && (
                <div className="shrink-0 border-t border-[#E3DDD1] bg-[#FFFDF9] px-4 sm:px-6 py-3.5 relative">
                  <div className="max-w-2xl mx-auto relative">
                    {results.length > 0 && (
                      <div className="absolute bottom-full left-0 right-0 mb-2 bg-[#FFFDF9] border border-[#D8D0C1] rounded-2xl shadow-lg max-h-72 overflow-y-auto z-30 divide-y divide-[#EFEAE0]">
                        {results.map((ent, idx) => {
                          const isTaboo = tabooNodeSet.has(ent.id);
                          return (
                            <button
                              key={ent.id}
                              type="button"
                              onClick={() => handleSelectCandidate(ent)}
                              onMouseEnter={() => setSelectedIdx(idx)}
                              className={`w-full px-3.5 py-2.5 text-left flex items-center justify-between gap-3 transition cursor-pointer ${
                                idx === selectedIdx ? "bg-[#F6F3EC]" : "bg-[#FFFDF9]"
                              }`}
                            >
                              <div className="flex items-center gap-3 min-w-0">
                                <Portrait entity={ent} size="md" muted={isTaboo} />
                                <div className="min-w-0">
                                  <div className="font-semibold text-sm text-[#26231F] flex items-center gap-2">
                                    <span className="truncate">{ent.name}</span>
                                    {isTaboo && (
                                      <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-[#B85840]/15 text-[#9A422D] shrink-0">
                                        TABOO
                                      </span>
                                    )}
                                  </div>
                                  <div className="text-xs text-[#6C655B] truncate">
                                    {ent.role} • {ent.country}
                                    {ent.desc ? ` — ${ent.desc}` : ""}
                                  </div>
                                </div>
                              </div>
                              <ArrowRight className="w-4 h-4 text-[#A39A8E] shrink-0" />
                            </button>
                          );
                        })}
                      </div>
                    )}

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
                        placeholder={`Link from ${activeFrontierEnt?.name || ""} (freedom fighter, cricketer, actor, scientist, leader)…`}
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

      {/* VICTORY / RESULTS MODAL WITH PORTRAITS */}
      {showResultModal && isFinished && (
        <div className="fixed inset-0 z-50 bg-[#26231F]/45 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[#FFFDF9] border border-[#E3DDD1] rounded-3xl max-w-lg w-full max-h-[90dvh] overflow-y-auto p-6 shadow-xl animate-pop">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="flex items-center -space-x-2 shrink-0">
                  <Portrait entity={startEnt} size="lg" className="ring-2 ring-[#FFFDF9]" />
                  <Portrait entity={targetEnt} size="lg" className="ring-2 ring-[#FFFDF9]" />
                </div>
                <div className="min-w-0">
                  <span className="text-xs font-bold uppercase tracking-wider text-[#3B6B58]">
                    {status === "won" ? "Bridge Complete" : "Solution Revealed"}
                  </span>
                  <h3 className="font-serif-display text-xl font-bold text-[#26231F] leading-snug">
                    {startEnt?.name} ➔ {targetEnt?.name}
                  </h3>
                </div>
              </div>
              <button
                onClick={() => setShowResultModal(false)}
                className="p-1.5 rounded-lg text-[#6C655B] hover:bg-[#EFEAE0] cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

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
                    ? `${liveStats.totalPlays} plays`
                    : `Best: ${userStats.maxStreak}`}
                </div>
              </div>
            </div>

            {optimalPath.length > 0 && (
              <div className="mt-5 p-4 rounded-2xl bg-[#F6F3EC] border border-[#E3DDD1]">
                <div className="text-xs font-bold uppercase tracking-wider text-[#6C655B] mb-2.5">
                  Optimal Par {puzzle.par} Bridge
                </div>
                <div className="space-y-1.5 text-sm">
                  {optimalPath.map((step, i) => (
                    <div key={i} className="flex flex-col">
                      <div className="flex items-center gap-2">
                        <Portrait entity={step.entity} size="sm" />
                        <span className="font-semibold text-[#26231F]">{step.entity?.name}</span>
                      </div>
                      {step.edgeToNext && (
                        <span className="text-xs text-[#3B6B58] pl-3 ml-3.5 border-l-2 border-[#3B6B58]/30 my-1">
                          ↳ {step.edgeToNext.title}
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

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
                Next Daily India puzzle in {countdown} UTC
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
                <strong>What Counts as a Link?</strong>
                <ul className="mt-1.5 space-y-1 text-xs text-[#5A5349] pl-3">
                  <li>🤝 <strong>Meetings & Conversations:</strong> Iconic real-life meetings, interviews, recitals & dialogues (e.g., <em>Gandhi ↔ Charlie Chaplin</em>, <em>Tagore ↔ Einstein</em>).</li>
                  <li>🏛️ <strong>History & Mentorship:</strong> Freedom movements, treaties, co-founders, teachers & mentors.</li>
                  <li>🎭 <strong>Biopics & Portrayals:</strong> Historical figures connected to the actors, directors & authors who portrayed them.</li>
                  <li>🏏 <strong>Cricket & Sports:</strong> World Cup teammates, rivals & Olympic pairs.</li>
                  <li>💍 <strong>Family & Dynasties:</strong> Spouses, parents & siblings bridging worlds (e.g., <em>Virat Kohli ↔ Anushka Sharma</em>).</li>
                  <li>🎬 <strong>Cinema, Music & Books:</strong> Co-stars, directors, composers, bands & authors.</li>
                </ul>
              </li>
              <li>
                <strong>Build Either Way:</strong> Click either frontier card (or <em>Switch End</em>) to build from both sides until they snap together automatically.
              </li>
              <li>
                <strong>Taboos:</strong> Red Taboo figures and works are blocked for the day—find a clever detour!
              </li>
            </ul>
            <p className="mt-4 text-[11px] text-[#8E867A] text-center">
              Knowledge graph & portraits sourced via Wikidata & Wikimedia Commons.
            </p>
            <button
              onClick={() => setShowHelp(false)}
              className="mt-3 w-full py-2.5 rounded-xl bg-[#3B6B58] text-[#FFFDF9] font-semibold text-sm hover:bg-[#315B4A] transition cursor-pointer"
            >
              Got It
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
