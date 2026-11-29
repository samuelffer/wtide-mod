import React, { useEffect, useMemo, useState } from "react";
import { Plane } from "lucide-react";

interface AircraftThumbProps {
  unitId: string;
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

function buildSlugCandidates(unitId: string): string[] {
  const raw = unitId.toLowerCase();
  const candidates: string[] = [raw];

  let stripped = raw;
  for (const suffix of STRIP_SUFFIXES) {
    if (stripped.endsWith(suffix)) {
      stripped = stripped.slice(0, -suffix.length);
      if (stripped && !candidates.includes(stripped)) {
        candidates.push(stripped);
      }
    }
  }

  // Fallback para a célula base antes do primeiro '_' (ex.: b-17g_iaf -> b-17g, f-16a_mlu -> f-16a)
  const firstUnderscore = raw.indexOf("_");
  if (firstUnderscore > 0) {
    const base = raw.slice(0, firstUnderscore);
    if (!candidates.includes(base)) {
      candidates.push(base);
    }
  }

  return candidates;
}

export const AircraftThumb: React.FC<AircraftThumbProps> = ({ unitId, name }) => {
  const urls = useMemo(() => {
    const slugs = buildSlugCandidates(unitId);
    const list: string[] = [];
    for (const s of slugs) {
      list.push(`https://static.encyclopedia.warthunder.com/slots/${s}.png`);
    }
    for (const s of slugs) {
      list.push(`https://encyclopedia.warthunder.com/i/slots/${s}.png`);
    }
    return list;
  }, [unitId]);

  const [urlIndex, setUrlIndex] = useState(0);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    setUrlIndex(0);
    setLoaded(false);
  }, [unitId]);

  const src = urlIndex < urls.length ? urls[urlIndex] : null;

  return (
    <div className="relative h-11 w-24 shrink-0 rounded-md bg-white/[0.03] overflow-hidden flex items-center justify-center p-1.5">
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
          className={`max-w-full max-h-full w-auto h-auto object-contain transition-opacity duration-200 ${
            loaded ? "opacity-100" : "opacity-0"
          }`}
        />
      )}
    </div>
  );
};
