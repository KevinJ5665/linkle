import React, { useEffect, useState } from "react";
import { getPortraitUrl } from "../engine/graphClient";

const DOMAIN_PALETTE = {
  history: "bg-[#9E5A3C]/16 text-[#6F3B24] border-[#9E5A3C]/25",
  sports: "bg-[#2C6E73]/16 text-[#1D4E52] border-[#2C6E73]/25",
  science: "bg-[#456880]/16 text-[#2D485A] border-[#456880]/25",
  business: "bg-[#B07D2B]/16 text-[#755015] border-[#B07D2B]/25",
  music: "bg-[#3B6B58]/16 text-[#274B3D] border-[#3B6B58]/25",
  cinema: "bg-[#5C537A]/16 text-[#3F3857] border-[#5C537A]/25",
  literature: "bg-[#8C5B3E]/16 text-[#613C26] border-[#8C5B3E]/25",
  other: "bg-[#EFEAE0] text-[#5A5349] border-[#D8D0C1]",
};

const SIZE_CLASSES = {
  xs: { box: "w-5 h-5 rounded-full text-[9px]", px: 64 },
  sm: { box: "w-7 h-7 rounded-full text-[10px]", px: 96 },
  md: { box: "w-9 h-9 rounded-xl text-xs", px: 120 },
  lg: { box: "w-11 h-11 rounded-xl text-sm", px: 160 },
  xl: { box: "w-12 h-12 rounded-2xl text-sm", px: 180 },
  hero: { box: "w-28 h-28 sm:w-32 sm:h-32 rounded-3xl text-3xl", px: 480 },
};

function getInitials(name = "") {
  const parts = name
    .replace(/[^A-Za-z0-9\s]/g, "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export default function Portrait({
  entity,
  size = "lg",
  muted = false,
  overrideSrc = null,
  className = "",
}) {
  const cfg = SIZE_CLASSES[size] || SIZE_CLASSES.lg;
  const src = overrideSrc || getPortraitUrl(entity, cfg.px);
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setLoaded(false);
    setFailed(false);
  }, [src]);

  const tone = DOMAIN_PALETTE[entity?.domain] || DOMAIN_PALETTE.other;
  const initials = getInitials(entity?.name);

  if (!src || failed) {
    return (
      <div
        aria-hidden="true"
        className={`shrink-0 flex items-center justify-center border font-serif-display font-semibold select-none ${cfg.box} ${tone} ${
          muted ? "grayscale opacity-75" : ""
        } ${className}`}
      >
        {initials}
      </div>
    );
  }

  return (
    <div
      className={`relative shrink-0 overflow-hidden border border-[#E3DDD1] bg-[#EFEAE0] ${cfg.box} ${className}`}
    >
      {!loaded && (
        <div
          className={`absolute inset-0 flex items-center justify-center font-serif-display font-semibold ${tone}`}
        >
          {initials}
        </div>
      )}
      <img
        src={src}
        alt={entity?.name || "Portrait"}
        loading="lazy"
        decoding="async"
        referrerPolicy="no-referrer"
        onLoad={() => setLoaded(true)}
        onError={() => setFailed(true)}
        className={`w-full h-full object-cover object-[50%_20%] transition-opacity duration-300 ${
          loaded ? "opacity-100" : "opacity-0"
        } ${muted ? "grayscale contrast-95" : ""}`}
      />
    </div>
  );
}
