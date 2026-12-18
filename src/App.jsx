import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  Award,
  Ban,
  BookOpen,
  Check,
  ChevronDown,
  ChevronUp,
  Clapperboard,
  Clock,
  Compass,
  Film,
  Flag,
  GraduationCap,
  Handshake,
  Heart,
  HelpCircle,
  Info,
  Landmark,
  Lightbulb,
  Loader2,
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
import BioModal from "./components/BioModal";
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

function collectLiveEntities(leftChain, rightChain) {
  const map = {};
  for (const item of [...leftChain, ...rightChain]) {
    if (graphClient.isLiveId(item.id)) {
      const ent = graphClient.getEntity(item.id);
      if (ent) map[item.id] = ent;
    }
  }
  return map;
}

export default function App() {
  const [bootState, setBootState] = useState("loading");
  const [meta, setMeta] = useState(null);
  const [mode, setMode] = useState("daily");
  const [endlessIdx, setEndlessIdx] = useState(() => Math.floor(Math.random() * 450));

  const [puzzle, setPuzzle] = useState(null);
  const [status, setStatus] = useState("briefing");
  const [startedAt, setStartedAt] = useState(null);
  const [elapsedMs, setElapsedMs] = useState(0);

  const [leftChain, setLeftChain] = useState([]);
  const [rightChain, setRightChain] = useState([]);
  const [closingEdge, setClosingEdge] = useState(null);
  const [activeSide, setActiveSide] = useState("left");

  const [query, setQuery] = useState("");
  const [results, setResults] = useState([]);
  const [liveSearching, setLiveSearching] = useState(false);
  const [verifyingName, setVerifyingName] = useState(null);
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
  const [mobileDetailsOpen, setMobileDetailsOpen] = useState(false);
  const [bioEntity, setBioEntity] = useState(null);
  const [copied, setCopied] = useState(false);
  const [countdown, setCountdown] = useState(() => graphClient.getMidnightCountdown());

  const inputRef = useRef(null);
  const canvasEndRef = useRef(null);

  useEffect(() => {
    let active = true;
    graphClient
      .init()
      .then((m) => {
        if (!active) return;
        setMeta(m);
        setCountdown(graphClient.getMidnightCountdown());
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
    setMobileDetailsOpen(false);
    setVerifyingName(null);

    const isRanked = mode !== "endless";
    const rawCached = isRanked ? getPuzzleRecord(nextPuzzle.cacheKey) : null;
    const cached =
      rawCached &&
      rawCached.start === nextPuzzle.start &&
      rawCached.target === nextPuzzle.target
        ? rawCached
        : null;

    if (cached) {
      if (cached.liveEntities) {
        graphClient.restoreLiveEntities(cached.liveEntities);
      }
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
    const id = setInterval(() => setCountdown(graphClient.getMidnightCountdown()), 1000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    if (status !== "briefing") return;
    const onKey = (e) => {
      if (e.key === "Enter" && !bioEntity && !showHelp) {
        e.preventDefault();
        handleStartPuzzle();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [status, puzzle, mode, soundOn, bioEntity, showHelp]);

  const tabooNodeSet = useMemo(() => new Set(puzzle?.tabooNodes || []), [puzzle]);
  const tabooNameSet = useMemo(() => {
    const s = new Set();
    (puzzle?.tabooNodes || []).forEach((id) => {
      const e = graphClient.getEntity(id);
      if (e?.name) s.add(e.name.toLowerCase());
    });
    return s;
  }, [puzzle]);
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

  // Hybrid Search: Instant local search + automatic 320ms debounced live Wikidata fallback!
  useEffect(() => {
    const trimmed = query.trim();
    if (status !== "playing" || trimmed.length < 2) {
      setResults([]);
      setLiveSearching(false);
      setSelectedIdx(0);
      return;
    }

    const localHits = graphClient.search(trimmed, usedNodeSet, 12);
    setResults(localHits);
    setSelectedIdx(0);

    // If local index has fewer than 5 results (e.g. searching a newer or niche figure), auto-search live!
    if (trimmed.length >= 3 && localHits.length < 5) {
      let cancelled = false;
      setLiveSearching(true);
      const timer = setTimeout(async () => {
        const existingNames = new Set(localHits.map((e) => e.name.toLowerCase()));
        usedNodeSet.forEach((id) => {
          const uEnt = graphClient.getEntity(id);
          if (uEnt?.name) existingNames.add(uEnt.name.toLowerCase());
        });
        const liveHits = await graphClient.searchLive(trimmed, existingNames, usedNodeSet);
        if (!cancelled) {
          setLiveSearching(false);
          if (liveHits.length > 0) {
            setResults([...localHits, ...liveHits].slice(0, 12));
          }
        }
      }, 320);

      return () => {
        cancelled = true;
        clearTimeout(timer);
      };
    } else {
      setLiveSearching(false);
    }
  }, [query, status, usedNodeSet]);

  function openBio(entity, e) {
    if (e) {
      e.stopPropagation();
      e.preventDefault();
    }
    if (!entity) return;
    setBioEntity(entity);
  }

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
    setMobileDetailsOpen(false);
    sfx.start(soundOn);

    if (mode !== "endless") {
      savePuzzleProgress(puzzle.cacheKey, {
        status: "playing",
        start: puzzle.start,
        target: puzzle.target,
        startedAt: now,
        elapsedMs: 0,
        leftChain: initialLeft,
        rightChain: initialRight,
        closingEdge: null,
        hintsUsed: 0,
        liveEntities: {},
      });
    }

    graphClient.getNeighbors(puzzle.start).catch(() => {});
    graphClient.getNeighbors(puzzle.target).catch(() => {});

    if (window.innerWidth >= 1024) {
      setTimeout(() => inputRef.current?.focus(), 60);
    }
  }

  async function completeGame(nextLeft, nextRight, bridgeEdge, finalSteps) {
    const finalMs = Math.max(800, Date.now() - (startedAt || Date.now()));
    setElapsedMs(finalMs);
    setStatus("won");
    setClosingEdge(bridgeEdge);
    setQuery("");
    setResults([]);
    setFeedback(null);
    inputRef.current?.blur();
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
          puzzleKey: puzzle.statsKey || puzzle.cacheKey,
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
        start: puzzle.start,
        target: puzzle.target,
        startedAt,
        elapsedMs: finalMs,
        leftChain: nextLeft,
        rightChain: nextRight,
        closingEdge: bridgeEdge,
        hintsUsed,
        liveStats: apiStats,
        liveEntities: collectLiveEntities(nextLeft, nextRight),
      },
      mode !== "endless"
    );
    setUserStats(updated);
    setTimeout(() => setShowResultModal(true), 420);
  }

  async function handleSelectCandidate(entity) {
    if (!puzzle || status !== "playing" || verifyingName) return;

    if (tabooNodeSet.has(entity.id) || tabooNameSet.has(entity.name.toLowerCase())) {
      flashError(`${entity.name} is Taboo for this puzzle. Route around them!`);
      return;
    }

    const frontierId = activeSide === "left" ? leftFrontierId : rightFrontierId;
    const oppositeId = activeSide === "left" ? rightFrontierId : leftFrontierId;

    if (entity.isLive) {
      graphClient.registerLiveEntity(entity);
    }

    // 1. Instant static shard check first
    let link = await graphClient.getStaticBridge(frontierId, entity.id, tabooTitleSet);

    // 2. If not in static shard, run REALTIME live Wikipedia + Wikidata verification!
    if (!link.connected) {
      setVerifyingName(entity.name);
      setQuery("");
      setResults([]);
      try {
        link = await graphClient.getValidBridge(frontierId, entity.id, tabooTitleSet, true);
      } finally {
        setVerifyingName(null);
      }
    }

    if (!link.connected) {
      const fEnt = graphClient.getEntity(frontierId);
      flashError(`No verified real-world link found between ${fEnt?.name} and ${entity.name}.`);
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

    // 3. Auto-snap check against opposite frontier (static first, then live if candidate is live)
    let snap = await graphClient.getStaticBridge(entity.id, oppositeId, tabooTitleSet);
    if (!snap.connected && (entity.isLive || graphClient.isLiveId(oppositeId))) {
      setVerifyingName("bridge completion");
      try {
        snap = await graphClient.getValidBridge(entity.id, oppositeId, tabooTitleSet, true);
      } finally {
        setVerifyingName(null);
      }
    }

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
      text: link.source && link.source !== "static"
        ? `Verified live: ${link.title}`
        : `Connected via ${link.title}`,
    });
    sfx.link(soundOn);

    if (mode !== "endless") {
      savePuzzleProgress(puzzle.cacheKey, {
        status: "playing",
        start: puzzle.start,
        target: puzzle.target,
        startedAt,
        elapsedMs: Date.now() - startedAt,
        leftChain: nextLeft,
        rightChain: nextRight,
        closingEdge: null,
        hintsUsed,
        liveEntities: collectLiveEntities(nextLeft, nextRight),
      });
    }

    graphClient.getNeighbors(entity.id).catch(() => {});
    setTimeout(() => {
      canvasEndRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
      if (window.innerWidth >= 1024) {
        inputRef.current?.focus();
      }
    }, 40);
  }

  function handleUndo() {
    if (status !== "playing" || verifyingName) return;
    if (activeSide === "left" && leftChain.length > 1) {
      const nextLeft = leftChain.slice(0, -1);
      setLeftChain(nextLeft);
      setFeedback(null);
      if (mode !== "endless") {
        savePuzzleProgress(puzzle.cacheKey, {
          status: "playing",
          start: puzzle.start,
          target: puzzle.target,
          startedAt,
          elapsedMs: Date.now() - startedAt,
          leftChain: nextLeft,
          rightChain,
          closingEdge: null,
          hintsUsed,
          liveEntities: collectLiveEntities(nextLeft, rightChain),
        });
      }
    } else if (activeSide === "right" && rightChain.length > 1) {
      const nextRight = rightChain.slice(0, -1);
      setRightChain(nextRight);
      setFeedback(null);
      if (mode !== "endless") {
        savePuzzleProgress(puzzle.cacheKey, {
          status: "playing",
          start: puzzle.start,
          target: puzzle.target,
          startedAt,
          elapsedMs: Date.now() - startedAt,
          leftChain,
          rightChain: nextRight,
          closingEdge: null,
          hintsUsed,
          liveEntities: collectLiveEntities(leftChain, nextRight),
        });
      }
    }
  }

  async function handleHint() {
    if (status !== "playing" || hintsUsed >= 2 || hintLoading || verifyingName) return;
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
            : `Try ${hint.node.name} (${hint.node.role}): ${hint.bridgeTitle}.`,
        });
        if (mode !== "endless") {
          savePuzzleProgress(puzzle.cacheKey, {
            status: "playing",
            start: puzzle.start,
            target: puzzle.target,
            startedAt,
            elapsedMs: Date.now() - startedAt,
            leftChain,
            rightChain,
            closingEdge: null,
            hintsUsed: nextHints,
            liveEntities: collectLiveEntities(leftChain, rightChain),
          });
        }
      } else {
        flashError("No hint available from this branch. Try undoing one step.");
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
    inputRef.current?.blur();
    graphClient.resolveSamplePathWithEdges(puzzle.samplePath).then(setOptimalPath);

    const updated = finalizePuzzleRecord(
      puzzle.cacheKey,
      {
        status: "gaveup",
        start: puzzle.start,
        target: puzzle.target,
        startedAt,
        elapsedMs: finalMs,
        leftChain,
        rightChain,
        closingEdge: null,
        hintsUsed,
        liveEntities: collectLiveEntities(leftChain, rightChain),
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
        ? `LINKLE DAILY #${puzzle.displayNumber} (${puzzle.dateLabel}) 🇮🇳`
        : mode === "grandmaster"
        ? `LINKLE GRANDMASTER #${puzzle.displayNumber} (${puzzle.dateLabel}) 🏛️`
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
        <h1 className="font-serif-display text-2xl font-semibold text-[#26231F]">Loading Archive...</h1>
        <p className="text-sm text-[#6C655B] mt-1.5">Syncing today's global daily challenge and realtime engine</p>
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
            Run <strong>Actions &gt; Build Linkle Knowledge Graph &gt; Run workflow</strong> on GitHub to compile the All-India database.
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-5 w-full py-2.5 rounded-xl bg-[#3B6B58] text-[#FFFDF9] font-semibold text-sm hover:bg-[#315B4A] transition cursor-pointer touch-manipulation"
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
  const canUndo =
    (activeSide === "left" && leftChain.length > 1) ||
    (activeSide === "right" && rightChain.length > 1);

  const puzzleHeading =
    mode === "daily"
      ? `Daily #${puzzle.displayNumber} (${puzzle.dateLabel})`
      : mode === "grandmaster"
      ? `Grandmaster #${puzzle.displayNumber} (${puzzle.dateLabel})`
      : `Endless #${puzzle.displayNumber}`;

  return (
    <div className="h-[100dvh] w-full flex flex-col bg-[#F6F3EC] text-[#26231F] overflow-hidden">
      {/* RESPONSIVE TOP HEADER */}
      <header className="shrink-0 border-b border-[#E3DDD1] bg-[#FFFDF9]/95 backdrop-blur z-20">
        <div className="h-13 lg:h-14 px-3.5 sm:px-5 lg:px-6 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-[#3B6B58] flex items-center justify-center shrink-0">
              <span className="font-serif-display text-[#FFFDF9] font-bold text-base">L</span>
            </div>
            <div className="flex items-center gap-2 min-w-0">
              <span className="font-serif-display font-bold text-lg tracking-tight">Linkle</span>
              <span className="hidden sm:inline-block text-[11px] font-mono-tech px-2 py-0.5 rounded-full bg-[#EFEAE0] text-[#6C655B]">
                {meta?.entityCount ? `${meta.entityCount.toLocaleString()}+ Live` : "Realtime"}
              </span>
            </div>
          </div>

          <nav className="hidden lg:flex items-center bg-[#EFEAE0] p-1 rounded-xl text-xs font-semibold">
            {[
              { id: "daily", label: "Daily" },
              { id: "grandmaster", label: "Grandmaster" },
              { id: "endless", label: "Endless" },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setMode(tab.id)}
                className={`px-3.5 py-1.5 rounded-lg transition cursor-pointer touch-manipulation ${
                  mode === tab.id
                    ? "bg-[#FFFDF9] text-[#26231F] shadow-xs"
                    : "text-[#6C655B] hover:text-[#26231F]"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </nav>

          <div className="flex items-center gap-1 sm:gap-2">
            <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#EFEAE0] text-xs font-mono-tech text-[#26231F]">
              <Clock className="w-3.5 h-3.5 text-[#3B6B58]" />
              <span>{formatTime(elapsedMs)}</span>
            </div>
            <button
              type="button"
              onClick={toggleSound}
              title={soundOn ? "Mute sound" : "Enable sound"}
              className="p-2 rounded-lg text-[#6C655B] hover:bg-[#EFEAE0] active:bg-[#E5DFD3] hover:text-[#26231F] transition cursor-pointer touch-manipulation"
            >
              {soundOn ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={() => setShowHelp(true)}
              title="How to Play"
              className="p-2 rounded-lg text-[#6C655B] hover:bg-[#EFEAE0] active:bg-[#E5DFD3] hover:text-[#26231F] transition cursor-pointer touch-manipulation"
            >
              <HelpCircle className="w-4 h-4" />
            </button>
            {isFinished && (
              <button
                type="button"
                onClick={() => setShowResultModal(true)}
                className="px-2.5 sm:px-3 py-1.5 rounded-lg bg-[#3B6B58] text-[#FFFDF9] text-xs font-semibold flex items-center gap-1.5 hover:bg-[#315B4A] transition cursor-pointer touch-manipulation"
              >
                <Trophy className="w-3.5 h-3.5" />
                <span className="hidden xs:inline">Results</span>
              </button>
            )}
          </div>
        </div>

        <div className="lg:hidden px-3.5 pb-2">
          <nav className="grid grid-cols-3 bg-[#EFEAE0] p-0.5 rounded-xl text-xs font-semibold">
            {[
              { id: "daily", label: "Daily" },
              { id: "grandmaster", label: "Grandmaster" },
              { id: "endless", label: "Endless" },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setMode(tab.id)}
                className={`py-1.5 rounded-lg transition cursor-pointer touch-manipulation ${
                  mode === tab.id
                    ? "bg-[#FFFDF9] text-[#26231F] shadow-xs"
                    : "text-[#6C655B]"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </nav>
        </div>
      </header>

      {/* MOBILE COMPACT HUD BAR */}
      {status !== "briefing" && (
        <div className="lg:hidden shrink-0 border-b border-[#E3DDD1] bg-[#FFFDF9]/90 px-3.5 py-2 z-10">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className="font-mono-tech text-[11px] font-semibold px-2 py-0.5 rounded-md bg-[#3B6B58]/12 text-[#2B5243] shrink-0">
                PAR {puzzle.par}
              </span>
              <span className="font-mono-tech text-[11px] text-[#6C655B] shrink-0">
                Steps: <strong className="text-[#26231F]">{totalSteps}</strong>
              </span>
              {tabooEntities.length > 0 && (
                <button
                  type="button"
                  onClick={() => openBio(tabooEntities[0])}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#B85840]/12 border border-[#B85840]/25 text-[11px] font-semibold text-[#9A422D] truncate max-w-[140px] touch-manipulation"
                >
                  <Ban className="w-3 h-3 shrink-0" />
                  <span className="truncate">{tabooEntities[0].name}</span>
                </button>
              )}
            </div>

            <div className="flex items-center gap-1 shrink-0">
              {mode === "endless" && (
                <button
                  type="button"
                  onClick={() => setEndlessIdx((n) => n + 1)}
                  className="px-2 py-1 rounded-lg border border-[#D8D0C1] bg-[#FFFDF9] text-[11px] font-semibold text-[#26231F] flex items-center gap-1 touch-manipulation"
                >
                  <RefreshCw className="w-3 h-3" /> New
                </button>
              )}
              <button
                type="button"
                onClick={() => setMobileDetailsOpen((o) => !o)}
                className="px-2 py-1 rounded-lg bg-[#EFEAE0] text-[11px] font-semibold text-[#26231F] flex items-center gap-1 touch-manipulation"
              >
                {mobileDetailsOpen ? "Hide" : "Tools"}
                {mobileDetailsOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              </button>
            </div>
          </div>

          {mobileDetailsOpen && (
            <div className="mt-2.5 pt-2.5 border-t border-[#E3DDD1] space-y-2.5 animate-pop">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[10px] font-bold uppercase tracking-wider text-[#9A422D] mr-1">
                  Taboo:
                </span>
                {tabooEntities.map((ent) => (
                  <button
                    key={ent.id}
                    type="button"
                    onClick={() => openBio(ent)}
                    className="inline-flex items-center gap-1.5 pl-1 pr-2.5 py-1 rounded-full bg-[#FFFDF9] border border-[#B85840]/30 text-xs font-semibold text-[#9A422D] touch-manipulation"
                  >
                    <Portrait entity={ent} size="xs" muted />
                    <span>{ent.name}</span>
                    <Info className="w-3 h-3 opacity-70" />
                  </button>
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

              {status === "playing" && (
                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      handleHint();
                      setMobileDetailsOpen(false);
                    }}
                    disabled={hintsUsed >= 2 || hintLoading}
                    className="py-2 px-2 rounded-xl border border-[#D8D0C1] bg-[#FFFDF9] text-xs font-semibold text-[#26231F] disabled:opacity-45 flex items-center justify-center gap-1 touch-manipulation"
                  >
                    <Lightbulb className="w-3.5 h-3.5 text-[#B07D2B]" />
                    Hint ({2 - hintsUsed})
                  </button>
                  <button
                    type="button"
                    onClick={handleUndo}
                    disabled={!canUndo}
                    className="py-2 px-2 rounded-xl border border-[#D8D0C1] bg-[#FFFDF9] text-xs font-semibold text-[#26231F] disabled:opacity-45 flex items-center justify-center gap-1 touch-manipulation"
                  >
                    <Undo2 className="w-3.5 h-3.5 text-[#6C655B]" /> Undo
                  </button>
                  <button
                    type="button"
                    onClick={handleGiveUp}
                    className="py-2 px-2 rounded-xl border border-[#B85840]/25 bg-[#FFFDF9] text-xs font-semibold text-[#9A422D] flex items-center justify-center gap-1 touch-manipulation"
                  >
                    <Flag className="w-3.5 h-3.5" /> Reveal
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* MAIN STUDIO WORKSPACE */}
      <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
        {/* DESKTOP LEFT SIDEBAR */}
        <aside className="hidden lg:flex shrink-0 w-84 xl:w-92 border-r border-[#E3DDD1] bg-[#FFFDF9]/75 p-5 flex-col gap-3.5 overflow-y-auto">
          <div className="flex items-center justify-between">
            <div>
              <span className="text-[11px] uppercase tracking-wider font-semibold text-[#6C655B]">
                {puzzleHeading}
              </span>
              <div className="flex items-center gap-2 mt-0.5">
                <span className="font-mono-tech text-xs font-semibold px-2 py-0.5 rounded-md bg-[#3B6B58]/12 text-[#2B5243]">
                  PAR {puzzle.par}
                </span>
                <span className="font-mono-tech text-xs text-[#6C655B]">
                  Steps: <strong className="text-[#26231F]">{totalSteps}</strong>
                </span>
              </div>
            </div>
            {mode === "endless" && (
              <button
                type="button"
                onClick={() => setEndlessIdx((n) => n + 1)}
                className="px-2.5 py-1.5 rounded-lg border border-[#D8D0C1] bg-[#FFFDF9] text-xs font-semibold text-[#26231F] hover:bg-[#EFEAE0] flex items-center gap-1.5 transition cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" /> New Pair
              </button>
            )}
          </div>

          <div className="space-y-2.5">
            <button
              type="button"
              disabled={status === "briefing"}
              onClick={() => status !== "briefing" && openBio(startEnt)}
              className={`w-full p-3 rounded-2xl bg-[#F6F3EC] border border-[#E3DDD1] flex items-center gap-3 text-left transition ${
                status !== "briefing" ? "hover:border-[#3B6B58]/50 cursor-pointer group" : "cursor-default"
              }`}
            >
              {status === "briefing" ? (
                <div className="w-11 h-11 rounded-xl bg-[#E5DFD3] border border-[#D8D0C1] shrink-0 flex items-center justify-center text-[#8E867A] font-serif-display font-bold">
                  ?
                </div>
              ) : (
                <Portrait entity={startEnt} size="lg" className="ring-2 ring-[#3B6B58]/20" />
              )}
              <div className="min-w-0 flex-1">
                <div className="text-[10px] font-bold uppercase tracking-wider text-[#3B6B58]">Start From</div>
                {status === "briefing" ? (
                  <div className="mt-0.5 text-sm font-medium text-[#6C655B] blur-[3px] select-none">
                    Hidden Icon
                  </div>
                ) : (
                  <>
                    <div className="font-serif-display font-semibold text-base text-[#26231F] truncate group-hover:text-[#3B6B58] transition">
                      {startEnt?.name}
                    </div>
                    <div className="text-[11px] text-[#6C655B] truncate">
                      {startEnt?.role} | {startEnt?.country}
                    </div>
                  </>
                )}
              </div>
              {status !== "briefing" && (
                <Info className="w-4 h-4 text-[#A39A8E] group-hover:text-[#3B6B58] shrink-0" />
              )}
            </button>

            <button
              type="button"
              disabled={status === "briefing"}
              onClick={() => status !== "briefing" && openBio(targetEnt)}
              className={`w-full p-3 rounded-2xl bg-[#F6F3EC] border border-[#E3DDD1] flex items-center gap-3 text-left transition ${
                status !== "briefing" ? "hover:border-[#456880]/50 cursor-pointer group" : "cursor-default"
              }`}
            >
              {status === "briefing" ? (
                <div className="w-11 h-11 rounded-xl bg-[#E5DFD3] border border-[#D8D0C1] shrink-0 flex items-center justify-center text-[#8E867A] font-serif-display font-bold">
                  ?
                </div>
              ) : (
                <Portrait entity={targetEnt} size="lg" className="ring-2 ring-[#456880]/20" />
              )}
              <div className="min-w-0 flex-1">
                <div className="text-[10px] font-bold uppercase tracking-wider text-[#456880]">Bridge To</div>
                {status === "briefing" ? (
                  <div className="mt-0.5 text-sm font-medium text-[#6C655B] blur-[3px] select-none">
                    Hidden Target
                  </div>
                ) : (
                  <>
                    <div className="font-serif-display font-semibold text-base text-[#26231F] truncate group-hover:text-[#456880] transition">
                      {targetEnt?.name}
                    </div>
                    <div className="text-[11px] text-[#6C655B] truncate">
                      {targetEnt?.role} | {targetEnt?.country}
                    </div>
                  </>
                )}
              </div>
              {status !== "briefing" && (
                <Info className="w-4 h-4 text-[#A39A8E] group-hover:text-[#456880] shrink-0" />
              )}
            </button>
          </div>

          <div className="p-3.5 rounded-2xl bg-[#B85840]/8 border border-[#B85840]/20">
            <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#9A422D]">
              <Ban className="w-3.5 h-3.5" /> Taboo Restrictions
            </div>
            {status === "briefing" ? (
              <p className="text-xs text-[#6C655B] mt-1">Revealed when the timer starts.</p>
            ) : (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {tabooEntities.map((ent) => (
                  <button
                    key={ent.id}
                    type="button"
                    onClick={() => openBio(ent)}
                    title={`View bio for ${ent.name}`}
                    className="inline-flex items-center gap-1.5 pl-1 pr-2.5 py-1 rounded-full bg-[#FFFDF9] border border-[#B85840]/30 text-xs font-semibold text-[#9A422D] hover:bg-[#B85840]/10 transition cursor-pointer"
                  >
                    <Portrait entity={ent} size="xs" muted />
                    <span>{ent.name}</span>
                    <Info className="w-3 h-3 opacity-65" />
                  </button>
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

          <p className="text-[11px] text-[#8E867A] flex items-center gap-1.5 px-1">
            <Info className="w-3.5 h-3.5 shrink-0" /> Realtime Wikipedia verification is active for real-world links.
          </p>

          {status === "playing" && (
            <div className="flex flex-col gap-2 mt-auto">
              <button
                type="button"
                onClick={handleHint}
                disabled={hintsUsed >= 2 || hintLoading}
                className="px-3 py-2 rounded-xl border border-[#D8D0C1] bg-[#FFFDF9] text-xs font-semibold text-[#26231F] hover:bg-[#EFEAE0] disabled:opacity-45 flex items-center justify-between gap-1.5 transition cursor-pointer"
              >
                <span className="flex items-center gap-1.5">
                  <Lightbulb className="w-3.5 h-3.5 text-[#B07D2B]" />
                  {hintLoading ? "Searching..." : "Hint"}
                </span>
                <span className="font-mono-tech text-[11px] text-[#6C655B]">{2 - hintsUsed} left</span>
              </button>

              <button
                type="button"
                onClick={handleUndo}
                disabled={!canUndo}
                className="px-3 py-2 rounded-xl border border-[#D8D0C1] bg-[#FFFDF9] text-xs font-semibold text-[#26231F] hover:bg-[#EFEAE0] disabled:opacity-45 flex items-center justify-between gap-1.5 transition cursor-pointer"
              >
                <span className="flex items-center gap-1.5">
                  <Undo2 className="w-3.5 h-3.5 text-[#6C655B]" /> Undo Step
                </span>
              </button>

              <button
                type="button"
                onClick={handleGiveUp}
                className="px-3 py-2 rounded-xl border border-[#B85840]/25 bg-[#FFFDF9] text-xs font-semibold text-[#9A422D] hover:bg-[#B85840]/10 flex items-center justify-between gap-1.5 transition cursor-pointer"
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
        <main className="flex-1 min-h-0 flex flex-col relative">
          {status === "briefing" ? (
            <div className="flex-1 overflow-y-auto flex items-center justify-center p-4 sm:p-6">
              <div className="max-w-md w-full bg-[#FFFDF9] border border-[#E3DDD1] rounded-3xl p-6 sm:p-7 text-center shadow-xs animate-pop my-auto">
                <div className="w-12 h-12 mx-auto rounded-2xl bg-[#3B6B58]/12 text-[#3B6B58] flex items-center justify-center mb-3.5">
                  <Play className="w-6 h-6 fill-current ml-0.5" />
                </div>
                <h2 className="font-serif-display text-2xl font-semibold text-[#26231F]">
                  {puzzleHeading}
                </h2>
                <p className="text-sm text-[#6C655B] mt-2 leading-relaxed">
                  {mode === "daily" ? (
                    <>
                      Same challenge worldwide today! Bridge two popular icons in{" "}
                      <strong className="text-[#26231F]">Par {puzzle.par} steps</strong> while avoiding the Taboo hub.
                    </>
                  ) : mode === "grandmaster" ? (
                    <>
                      Deep-cut niche challenge for trivia masters. Connect both icons in{" "}
                      <strong className="text-[#26231F]">Par {puzzle.par} steps</strong>.
                    </>
                  ) : (
                    <>
                      Unlimited practice across the full archive. Connect both icons in{" "}
                      <strong className="text-[#26231F]">Par {puzzle.par} steps</strong>.
                    </>
                  )}
                </p>

                <div className="mt-4 flex flex-wrap items-center justify-center gap-1.5 text-[11px] font-medium text-[#524B42]">
                  {["🤝 Meetings", "🏛️ History & Politics", "🎭 Biopics", "🏏 Sports", "🎬 Cinema", "🎵 Music & DHH", "💍 Family"].map((tag) => (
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
                      <Lock className="w-3.5 h-3.5 text-[#B07D2B]" /> Same global puzzle
                    </span>
                  )}
                </div>

                <button
                  type="button"
                  onClick={handleStartPuzzle}
                  className="mt-5 w-full py-3.5 rounded-2xl bg-[#3B6B58] text-[#FFFDF9] font-semibold text-base sm:text-sm hover:bg-[#315B4A] active:scale-[0.98] transition flex items-center justify-center gap-2 shadow-xs cursor-pointer touch-manipulation"
                >
                  <Play className="w-4 h-4 fill-current" /> Start Puzzle & Timer
                </button>
              </div>
            </div>
          ) : (
            <>
              <div className="flex-1 min-h-0 overflow-y-auto px-3.5 sm:px-8 py-4 sm:py-6">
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
                            <div className="w-px h-3.5 bg-[#CFC7B8]" />
                            <div
                              className={`px-3 py-1 rounded-full border text-xs font-medium flex items-center gap-1.5 text-center max-w-md ${edgeMeta.badge}`}
                            >
                              <edgeMeta.Icon className="w-3.5 h-3.5 shrink-0" />
                              <span>{item.edgeFromPrev.title}</span>
                            </div>
                            <div className="w-px h-3.5 bg-[#CFC7B8]" />
                          </div>
                        )}
                        <div
                          role="button"
                          tabIndex={0}
                          onClick={() => (isFrontier ? setActiveSide("left") : openBio(ent))}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" || e.key === " ") {
                              e.preventDefault();
                              isFrontier ? setActiveSide("left") : openBio(ent);
                            }
                          }}
                          className={`w-full max-w-md p-2.5 sm:p-3 rounded-2xl border text-left transition animate-pop cursor-pointer touch-manipulation ${
                            isFrontier && activeSide === "left"
                              ? "bg-[#FFFDF9] border-[#3B6B58] ring-2 ring-[#3B6B58]/20 shadow-xs"
                              : "bg-[#FFFDF9] border-[#E3DDD1] hover:border-[#CFC7B8]"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2.5">
                            <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1">
                              <button
                                type="button"
                                onClick={(e) => openBio(ent, e)}
                                title={`Learn about ${ent?.name}`}
                                className="relative group shrink-0 cursor-pointer touch-manipulation rounded-2xl focus:outline-none focus:ring-2 focus:ring-[#3B6B58]"
                              >
                                <Portrait entity={ent} size="xl" />
                                <span className="absolute -bottom-1 -right-1 w-5 h-5 rounded-full bg-[#FFFDF9] border border-[#D8D0C1] flex items-center justify-center text-[#3B6B58] shadow-2xs group-hover:scale-110 transition">
                                  <Info className="w-3 h-3" />
                                </span>
                              </button>
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-1.5">
                                  {i === 0 && (
                                    <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-[#3B6B58]/15 text-[#2B5243] shrink-0">
                                      Start
                                    </span>
                                  )}
                                  <button
                                    type="button"
                                    onClick={(e) => openBio(ent, e)}
                                    className="font-serif-display font-semibold text-sm sm:text-base text-[#26231F] hover:text-[#3B6B58] truncate text-left cursor-pointer touch-manipulation"
                                  >
                                    {ent?.name}
                                  </button>
                                </div>
                                <div className="text-[11px] sm:text-xs text-[#6C655B] truncate mt-0.5">
                                  {ent?.role} | {ent?.country}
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
                                {activeSide === "left" ? "Active →" : "Build"}
                              </span>
                            )}
                          </div>
                        </div>
                      </React.Fragment>
                    );
                  })}

                  {/* CENTER GAP OR CLOSING BRIDGE */}
                  {closingEdge ? (
                    <div className="flex flex-col items-center my-1 animate-pop">
                      <div className="w-px h-4 bg-[#3B6B58]" />
                      <div className="px-3.5 py-1.5 rounded-full bg-[#3B6B58] text-[#FFFDF9] text-xs font-semibold flex items-center gap-1.5 shadow-xs text-center max-w-md">
                        <Check className="w-3.5 h-3.5 shrink-0" />
                        <span>{closingEdge.title}</span>
                      </div>
                      <div className="w-px h-4 bg-[#3B6B58]" />
                    </div>
                  ) : (
                    <div className="my-3 flex flex-col items-center gap-1">
                      <div className="h-4 sm:h-6 border-l-2 border-dashed border-[#C7BEB0]" />
                      <div className="px-3 py-1 rounded-full bg-[#EFEAE0] text-[11px] font-semibold text-[#6C655B] flex items-center gap-1.5">
                        {verifyingName ? (
                          <>
                            <Loader2 className="w-3.5 h-3.5 animate-spin text-[#3B6B58]" />
                            <span>Verifying {verifyingName} in live archives...</span>
                          </>
                        ) : status === "gaveup" ? (
                          "Bridge Incomplete"
                        ) : (
                          "Tap any photo for bio, or link from either end"
                        )}
                      </div>
                      <div className="h-4 sm:h-6 border-l-2 border-dashed border-[#C7BEB0]" />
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
                        <div
                          role="button"
                          tabIndex={0}
                          onClick={() => (isFrontier ? setActiveSide("right") : openBio(ent))}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" || e.key === " ") {
                              e.preventDefault();
                              isFrontier ? setActiveSide("right") : openBio(ent);
                            }
                          }}
                          className={`w-full max-w-md p-2.5 sm:p-3 rounded-2xl border text-left transition animate-pop cursor-pointer touch-manipulation ${
                            isFrontier && activeSide === "right"
                              ? "bg-[#FFFDF9] border-[#456880] ring-2 ring-[#456880]/20 shadow-xs"
                              : "bg-[#FFFDF9] border-[#E3DDD1] hover:border-[#CFC7B8]"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2.5">
                            <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1">
                              <button
                                type="button"
                                onClick={(e) => openBio(ent, e)}
                                title={`Learn about ${ent?.name}`}
                                className="relative group shrink-0 cursor-pointer touch-manipulation rounded-2xl focus:outline-none focus:ring-2 focus:ring-[#456880]"
                              >
                                <Portrait entity={ent} size="xl" />
                                <span className="absolute -bottom-1 -right-1 w-5 h-5 rounded-full bg-[#FFFDF9] border border-[#D8D0C1] flex items-center justify-center text-[#456880] shadow-2xs group-hover:scale-110 transition">
                                  <Info className="w-3 h-3" />
                                </span>
                              </button>
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-1.5">
                                  {isTarget && (
                                    <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-[#456880]/15 text-[#335166] shrink-0">
                                      Target
                                    </span>
                                  )}
                                  <button
                                    type="button"
                                    onClick={(e) => openBio(ent, e)}
                                    className="font-serif-display font-semibold text-sm sm:text-base text-[#26231F] hover:text-[#456880] truncate text-left cursor-pointer touch-manipulation"
                                  >
                                    {ent?.name}
                                  </button>
                                </div>
                                <div className="text-[11px] sm:text-xs text-[#6C655B] truncate mt-0.5">
                                  {ent?.role} | {ent?.country}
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
                                {activeSide === "right" ? "← Active" : "Build"}
                              </span>
                            )}
                          </div>
                        </div>
                        {item.edgeToNext && (
                          <div className="flex flex-col items-center my-1">
                            <div className="w-px h-3.5 bg-[#CFC7B8]" />
                            <div
                              className={`px-3 py-1 rounded-full border text-xs font-medium flex items-center gap-1.5 text-center max-w-md ${edgeMeta.badge}`}
                            >
                              <edgeMeta.Icon className="w-3.5 h-3.5 shrink-0" />
                              <span>{item.edgeToNext.title}</span>
                            </div>
                            <div className="w-px h-3.5 bg-[#CFC7B8]" />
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
                <div className="shrink-0 border-t border-[#E3DDD1] bg-[#FFFDF9] px-3 sm:px-6 pt-2.5 pb-[calc(0.75rem+env(safe-area-inset-bottom))] relative z-30">
                  <div className="max-w-2xl mx-auto relative">
                    {(results.length > 0 || liveSearching) && (
                      <div className="absolute bottom-full left-0 right-0 mb-2 bg-[#FFFDF9] border border-[#D8D0C1] rounded-2xl shadow-xl max-h-[42dvh] sm:max-h-72 overflow-y-auto z-50 divide-y divide-[#EFEAE0]">
                        {results.map((ent, idx) => {
                          const isTaboo = tabooNodeSet.has(ent.id) || tabooNameSet.has(ent.name.toLowerCase());
                          return (
                            <div
                              key={ent.id}
                              onMouseEnter={() => setSelectedIdx(idx)}
                              className={`w-full px-3 py-2 flex items-center justify-between gap-2 transition ${
                                idx === selectedIdx ? "bg-[#F6F3EC]" : "bg-[#FFFDF9]"
                              }`}
                            >
                              <button
                                type="button"
                                onMouseDown={(e) => e.preventDefault()}
                                onClick={() => handleSelectCandidate(ent)}
                                className="flex-1 min-w-0 flex items-center gap-2.5 text-left py-1 cursor-pointer touch-manipulation"
                              >
                                <Portrait entity={ent} size="md" muted={isTaboo} />
                                <div className="min-w-0 flex-1">
                                  <div className="font-semibold text-sm text-[#26231F] flex items-center gap-1.5">
                                    <span className="truncate">{ent.name}</span>
                                    {ent.isLive && (
                                      <span className="text-[9px] font-bold uppercase px-1.5 py-0.5 rounded bg-[#3B6B58]/12 text-[#2B5243] shrink-0">
                                        Live
                                      </span>
                                    )}
                                    {isTaboo && (
                                      <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-[#B85840]/15 text-[#9A422D] shrink-0">
                                        TABOO
                                      </span>
                                    )}
                                  </div>
                                  <div className="text-xs text-[#6C655B] truncate">
                                    {ent.role} | {ent.country}
                                    {ent.desc ? `: ${ent.desc}` : ""}
                                  </div>
                                </div>
                              </button>

                              <div className="flex items-center gap-1 shrink-0">
                                <button
                                  type="button"
                                  onMouseDown={(e) => e.preventDefault()}
                                  onClick={(e) => openBio(ent, e)}
                                  title={`Read bio for ${ent.name}`}
                                  className="p-2 rounded-xl text-[#6C655B] hover:bg-[#EFEAE0] hover:text-[#3B6B58] cursor-pointer touch-manipulation"
                                >
                                  <Info className="w-4 h-4" />
                                </button>
                                <button
                                  type="button"
                                  onMouseDown={(e) => e.preventDefault()}
                                  onClick={() => handleSelectCandidate(ent)}
                                  aria-label={`Select ${ent.name}`}
                                  className="p-2 rounded-xl text-[#3B6B58] hover:bg-[#3B6B58]/10 cursor-pointer touch-manipulation"
                                >
                                  <ArrowRight className="w-4 h-4" />
                                </button>
                              </div>
                            </div>
                          );
                        })}

                        {liveSearching && (
                          <div className="px-3.5 py-2.5 text-xs text-[#6C655B] flex items-center gap-2 bg-[#F6F3EC]/60">
                            <Loader2 className="w-3.5 h-3.5 animate-spin text-[#3B6B58]" />
                            <span>Searching live global archive for "{query.trim()}"...</span>
                          </div>
                        )}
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
                          type="button"
                          onClick={() => setFeedback(null)}
                          className="ml-2 p-1 opacity-70 hover:opacity-100 cursor-pointer touch-manipulation"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}

                    <div
                      className={`flex items-center gap-2 bg-[#F6F3EC] border rounded-2xl px-3 py-2 transition ${
                        activeSide === "left"
                          ? "border-[#3B6B58]/50 focus-within:border-[#3B6B58]"
                          : "border-[#456880]/50 focus-within:border-[#456880]"
                      } ${shake ? "animate-shake" : ""}`}
                    >
                      {verifyingName ? (
                        <Loader2 className="w-4 h-4 text-[#3B6B58] animate-spin shrink-0" />
                      ) : (
                        <Search className="w-4 h-4 text-[#6C655B] shrink-0" />
                      )}
                      <input
                        ref={inputRef}
                        type="text"
                        disabled={Boolean(verifyingName)}
                        enterKeyHint="search"
                        autoComplete="off"
                        autoCorrect="off"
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
                        placeholder={
                          verifyingName
                            ? `Verifying ${verifyingName}...`
                            : `Link from ${activeFrontierEnt?.name || ""}...`
                        }
                        className="flex-1 min-w-0 bg-transparent text-base sm:text-sm text-[#26231F] placeholder:text-[#8E867A] focus:outline-none disabled:opacity-60"
                      />
                      {query && !verifyingName && (
                        <button
                          type="button"
                          onClick={() => setQuery("")}
                          aria-label="Clear search"
                          className="p-1.5 text-[#8E867A] hover:text-[#26231F] cursor-pointer touch-manipulation"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={Boolean(verifyingName)}
                        onClick={() => setActiveSide((s) => (s === "left" ? "right" : "left"))}
                        className="shrink-0 text-[11px] font-semibold px-2.5 py-1.5 rounded-xl bg-[#FFFDF9] border border-[#D8D0C1] text-[#26231F] hover:bg-[#EFEAE0] active:bg-[#E5DFD3] transition cursor-pointer touch-manipulation disabled:opacity-50"
                      >
                        Switch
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
        <div className="fixed inset-0 z-50 bg-[#26231F]/45 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
          <div className="bg-[#FFFDF9] border border-[#E3DDD1] rounded-3xl max-w-lg w-full max-h-[90dvh] overflow-y-auto p-5 sm:p-6 shadow-xl animate-pop">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="flex items-center -space-x-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => openBio(startEnt)}
                    className="rounded-xl cursor-pointer touch-manipulation hover:scale-105 transition"
                  >
                    <Portrait entity={startEnt} size="lg" className="ring-2 ring-[#FFFDF9]" />
                  </button>
                  <button
                    type="button"
                    onClick={() => openBio(targetEnt)}
                    className="rounded-xl cursor-pointer touch-manipulation hover:scale-105 transition"
                  >
                    <Portrait entity={targetEnt} size="lg" className="ring-2 ring-[#FFFDF9]" />
                  </button>
                </div>
                <div className="min-w-0">
                  <span className="text-xs font-bold uppercase tracking-wider text-[#3B6B58]">
                    {status === "won" ? "Bridge Complete" : "Solution Revealed"}
                  </span>
                  <h3 className="font-serif-display text-lg sm:text-xl font-bold text-[#26231F] leading-snug">
                    {startEnt?.name} ➔ {targetEnt?.name}
                  </h3>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowResultModal(false)}
                className="p-2 rounded-lg text-[#6C655B] hover:bg-[#EFEAE0] cursor-pointer shrink-0 touch-manipulation"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-3 gap-2.5 mt-4">
              <div className="p-3 rounded-2xl bg-[#F6F3EC] text-center">
                <div className="text-[11px] text-[#6C655B]">Steps</div>
                <div className="font-mono-tech text-xl font-bold text-[#26231F]">
                  {status === "won" ? totalSteps : "-"}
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
                <div className="flex items-center justify-between mb-2.5">
                  <span className="text-xs font-bold uppercase tracking-wider text-[#6C655B]">
                    Optimal Par {puzzle.par} Bridge
                  </span>
                  <span className="text-[11px] text-[#8E867A]">Tap any icon for bio</span>
                </div>
                <div className="space-y-1.5 text-sm">
                  {optimalPath.map((step, i) => (
                    <div key={i} className="flex flex-col">
                      <button
                        type="button"
                        onClick={() => openBio(step.entity)}
                        className="flex items-center gap-2 text-left hover:text-[#3B6B58] transition cursor-pointer touch-manipulation py-0.5 group"
                      >
                        <Portrait entity={step.entity} size="sm" />
                        <span className="font-semibold text-[#26231F] group-hover:text-[#3B6B58]">
                          {step.entity?.name}
                        </span>
                        <Info className="w-3.5 h-3.5 text-[#A39A8E] group-hover:text-[#3B6B58]" />
                      </button>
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
                type="button"
                onClick={handleCopyShare}
                className="flex-1 py-3 px-4 rounded-xl bg-[#3B6B58] text-[#FFFDF9] font-semibold text-sm hover:bg-[#315B4A] transition flex items-center justify-center gap-2 cursor-pointer touch-manipulation"
              >
                {copied ? <Check className="w-4 h-4" /> : <Share2 className="w-4 h-4" />}
                {copied ? "Copied Share Card!" : "Share Result"}
              </button>
              {mode === "endless" ? (
                <button
                  type="button"
                  onClick={() => {
                    setShowResultModal(false);
                    setEndlessIdx((n) => n + 1);
                  }}
                  className="py-3 px-4 rounded-xl border border-[#D8D0C1] bg-[#FFFDF9] font-semibold text-sm text-[#26231F] hover:bg-[#EFEAE0] transition flex items-center justify-center gap-1.5 cursor-pointer touch-manipulation"
                >
                  <RefreshCw className="w-4 h-4" /> Next Pair
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setShowResultModal(false);
                    setMode(mode === "daily" ? "grandmaster" : "endless");
                  }}
                  className="py-3 px-4 rounded-xl border border-[#D8D0C1] bg-[#FFFDF9] font-semibold text-sm text-[#26231F] hover:bg-[#EFEAE0] transition cursor-pointer touch-manipulation"
                >
                  {mode === "daily" ? "Try Grandmaster →" : "Play Endless →"}
                </button>
              )}
            </div>

            {mode !== "endless" && (
              <div className="mt-4 text-center text-xs text-[#6C655B] font-mono-tech">
                Next Global Daily resets in {countdown}
              </div>
            )}
          </div>
        </div>
      )}

      {/* HOW TO PLAY MODAL */}
      {showHelp && (
        <div className="fixed inset-0 z-50 bg-[#26231F]/45 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[#FFFDF9] border border-[#E3DDD1] rounded-3xl max-w-md w-full max-h-[88dvh] overflow-y-auto p-6 shadow-xl animate-pop">
            <div className="flex items-center justify-between mb-3">
              <h3 className="font-serif-display text-xl font-bold text-[#26231F]">How to Play Linkle</h3>
              <button
                type="button"
                onClick={() => setShowHelp(false)}
                className="p-2 rounded-lg text-[#6C655B] hover:bg-[#EFEAE0] cursor-pointer touch-manipulation"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <ul className="space-y-2.5 text-sm text-[#4A453E] leading-relaxed">
              <li>
                <strong>Global Daily vs Grandmaster:</strong> Everyone worldwide gets the exact same <strong>Daily</strong> puzzle featuring popular icons. Switch to <strong>Grandmaster</strong> for niche deep cuts!
              </li>
              <li>
                <strong>Realtime Verification:</strong> Beyond our 35,000+ indexed archive, Linkle checks Wikipedia and Wikidata live for real-world politics, sports, business, podcast, and family links!
              </li>
              <li>
                <strong>Tap Any Person to Learn:</strong> Tap any photo, name, or info icon anywhere in the game to pop up a clear portrait and a quick bio paragraph.
              </li>
              <li>
                <strong>What Counts as a Link?</strong>
                <ul className="mt-1.5 space-y-1 text-xs text-[#5A5349] pl-3">
                  <li>🤝 <strong>Meetings & Podcasts:</strong> Iconic real-life meetings, interviews, concerts and dialogues.</li>
                  <li>🏛️ <strong>History, Cabinets & Mentors:</strong> Political allies, freedom movements, co-founders and mentors.</li>
                  <li>🎭 <strong>Biopics & Portrayals:</strong> Historical figures linked to the actors and directors who portrayed them.</li>
                  <li>🏏 <strong>Cricket & Sports:</strong> World Cup teammates, BCCI/IPL leadership, rivals and Olympic pairs.</li>
                  <li>💍 <strong>Family & Dynasties:</strong> Spouses, parents and siblings bridging worlds.</li>
                  <li>🎵 <strong>Cinema, Music, DHH & Creators:</strong> Bollywood, South cinema, Punjabi music, Desi Hip-Hop, bands and creators.</li>
                </ul>
              </li>
              <li>
                <strong>Taboos:</strong> Red Taboo figures and works are blocked for the day. Find a clever detour!
              </li>
            </ul>
            <p className="mt-4 text-[11px] text-[#8E867A] text-center">
              Knowledge graph, realtime verification, bios and portraits sourced via Wikidata and Wikipedia.
            </p>
            <button
              type="button"
              onClick={() => setShowHelp(false)}
              className="mt-3 w-full py-2.5 rounded-xl bg-[#3B6B58] text-[#FFFDF9] font-semibold text-sm hover:bg-[#315B4A] transition cursor-pointer touch-manipulation"
            >
              Got It
            </button>
          </div>
        </div>
      )}

      {/* CHARACTER BIO POPUP MODAL */}
      <BioModal entity={bioEntity} onClose={() => setBioEntity(null)} />
    </div>
  );
}
