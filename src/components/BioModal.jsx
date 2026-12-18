import React, { useEffect, useState } from "react";
import { ExternalLink, Globe2, Sparkles, X } from "lucide-react";
import Portrait from "./Portrait";
import { graphClient } from "../engine/graphClient";

const DOMAIN_LABEL = {
  history: "History & Leadership",
  sports: "Sports & Cricket",
  science: "Science & Innovation",
  business: "Business & Industry",
  music: "Music & Hip-Hop",
  cinema: "Cinema & Entertainment",
  literature: "Literature & Arts",
  other: "Notable Icon",
};

export default function BioModal({ entity, onClose }) {
  const [bio, setBio] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!entity) return;
    let active = true;
    setLoading(true);
    setBio(null);

    graphClient.fetchBio(entity).then((res) => {
      if (!active) return;
      setBio(res);
      setLoading(false);
    });

    const onKey = (e) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      active = false;
      window.removeEventListener("keydown", onKey);
    };
  }, [entity, onClose]);

  if (!entity) return null;

  return (
    <div
      className="fixed inset-0 z-[70] bg-[#26231F]/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 touch-manipulation"
      onClick={onClose}
    >
      <div
        className="bg-[#FFFDF9] border border-[#E3DDD1] rounded-t-3xl sm:rounded-3xl max-w-md w-full p-5 sm:p-6 shadow-2xl animate-pop max-h-[86dvh] overflow-y-auto pb-[calc(1.25rem+env(safe-area-inset-bottom))]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#EFEAE0] text-[11px] font-semibold text-[#524B42]">
            <Sparkles className="w-3 h-3 text-[#3B6B58]" />
            {DOMAIN_LABEL[entity.domain] || "Notable Icon"}
          </span>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close profile"
            className="p-2 -mr-1 -mt-1 rounded-xl text-[#6C655B] hover:bg-[#EFEAE0] active:bg-[#E5DFD3] cursor-pointer touch-manipulation"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="mt-4 flex flex-col items-center text-center">
          <Portrait
            entity={entity}
            size="hero"
            overrideSrc={bio?.thumbUrl || null}
            className="shadow-sm ring-4 ring-[#F6F3EC]"
          />
          <h3 className="font-serif-display text-2xl font-bold text-[#26231F] mt-3.5 leading-tight">
            {entity.name}
          </h3>
          <div className="mt-1.5 flex flex-wrap items-center justify-center gap-2 text-xs text-[#6C655B]">
            <span className="font-semibold text-[#3B6B58]">{entity.role}</span>
            <span>|</span>
            <span className="inline-flex items-center gap-1">
              <Globe2 className="w-3.5 h-3.5" />
              {entity.country}
            </span>
          </div>
        </div>

        <div className="mt-4 p-4 rounded-2xl bg-[#F6F3EC] border border-[#E3DDD1] text-sm text-[#3A352F] leading-relaxed">
          {loading ? (
            <div className="space-y-2 animate-pulse">
              {entity.desc && (
                <p className="text-[#524B42] font-medium mb-2">{entity.desc}</p>
              )}
              <div className="h-3 bg-[#E3DDD1] rounded w-full" />
              <div className="h-3 bg-[#E3DDD1] rounded w-11/12" />
              <div className="h-3 bg-[#E3DDD1] rounded w-4/5" />
            </div>
          ) : (
            <p>{bio?.summary || entity.desc || `${entity.name} (${entity.role}, ${entity.country}).`}</p>
          )}
        </div>

        <div className="mt-4 flex items-center gap-2.5">
          {bio?.wikiUrl && (
            <a
              href={bio.wikiUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex-1 py-2.5 px-4 rounded-xl border border-[#D8D0C1] bg-[#FFFDF9] text-xs font-semibold text-[#26231F] hover:bg-[#EFEAE0] active:bg-[#E5DFD3] transition flex items-center justify-center gap-1.5 touch-manipulation"
            >
              Read on Wikipedia <ExternalLink className="w-3.5 h-3.5" />
            </a>
          )}
          <button
            type="button"
            onClick={onClose}
            className="flex-1 py-2.5 px-4 rounded-xl bg-[#3B6B58] text-[#FFFDF9] text-xs font-semibold hover:bg-[#315B4A] active:scale-[0.99] transition cursor-pointer touch-manipulation"
          >
            Back to Game
          </button>
        </div>
      </div>
    </div>
  );
}
