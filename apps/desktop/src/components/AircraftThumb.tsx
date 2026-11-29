import React, { useEffect, useMemo, useState } from "react";
import { Plane } from "lucide-react";

interface AircraftThumbProps {
  unitId: string;
  imageSlug?: string;
  name: string;
}

const STRIP_SUFFIXES = [
  "_killstreak",
  "_iaf",
  "_france",
  "_germany",
  "_italy",
  "_japan",
  "_china",
  "_britain",
  "_uk",
  "_usa",
  "_ussr",
  "_sweden",
  "_finland",
  "_israel",
  "_event",
  "_late",
  "_early",
];

function buildSlugCandidates(unitId: string, imageSlug?: string): string[] {
  const candidates: string[] = [];
  const push = (s?: string) => {
    if (!s) return;
    const low = s.toLowerCase();
    if (!candidates.includes(low)) candidates.push(low);
    const hy = low.replace(/_/g, "-");
    if (!candidates.includes(hy)) candidates.push(hy);
    const us = low.replace(/-/g, "_");
    if (!candidates.includes(us)) candidates.push(us);
  };

  push(imageSlug);
  push(unitId);

  let stripped = unitId.toLowerCase();
  for (const suffix of STRIP_SUFFIXES) {
    if (stripped.endsWith(suffix)) {
      stripped = stripped.slice(0, -suffix.length);
      push(stripped);
    }
  }

  const firstUnderscore = unitId.indexOf("_");
  if (firstUnderscore > 0) {
    push(unitId.slice(0, firstUnderscore));
  }

  return candidates;
}

export const AircraftThumb: React.FC<AircraftThumbProps> = ({
  unitId,
  imageSlug,
  name,
}) => {
  const urls = useMemo(() => {
    const slugs = buildSlugCandidates(unitId, imageSlug);
    const list: string[] = [];
    // Prioritize uncropped full studio renders (`images/`) first, then `slots/`
    for (const s of slugs) {
      list.push(`https://static.encyclopedia.warthunder.com/images/${s}.png`);
    }
    for (const s of slugs) {
      list.push(`https://static.encyclopedia.warthunder.com/slots/${s}.png`);
    }
    return list;
  }, [unitId, imageSlug]);

  const [urlIndex, setUrlIndex] = useState(0);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    setUrlIndex(0);
    setLoaded(false);
  }, [unitId, imageSlug]);

  const src = urlIndex < urls.length ? urls[urlIndex] : null;

  return (
    <div className="relative h-12 w-28 shrink-0 flex items-center justify-center">
      {(!src || !loaded) && (
        <Plane className="w-4 h-4 text-white/20" strokeWidth={1.6} />
      )}
      {src && (
        <img
          src={src}
          alt={name}
          loading="lazy"
          decoding="async"
          onLoad={() => setLoaded(true)}
          onError={() => {
            setLoaded(false);
            setUrlIndex((prev) => prev + 1);
          }}
          className={`max-h-full max-w-full w-auto h-auto object-contain transition-opacity duration-200 ${
            loaded ? "opacity-100" : "opacity-0"
          }`}
        />
      )}
    </div>
  );
};
