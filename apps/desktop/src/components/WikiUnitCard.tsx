import React, { useEffect, useMemo, useState } from "react";

interface WikiUnitCardProps {
  unitId: string;
  imageSlug?: string;
  displayName: string;
  badgeText?: string;
  variant?: "regular" | "squad" | "prem";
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

export const WikiUnitCard: React.FC<WikiUnitCardProps> = ({
  unitId,
  imageSlug,
  displayName,
  badgeText,
  variant = "regular",
}) => {
  const urls = useMemo(() => {
    const slugs = buildSlugCandidates(unitId, imageSlug);
    const list: string[] = [];
    for (const s of slugs) {
      list.push(`https://static.encyclopedia.warthunder.com/slots/${s}.png`);
    }
    for (const s of slugs) {
      list.push(`https://static.encyclopedia.warthunder.com/images/${s}.png`);
    }
    return list;
  }, [unitId, imageSlug]);

  const [urlIndex, setUrlIndex] = useState(0);

  useEffect(() => {
    setUrlIndex(0);
  }, [unitId, imageSlug]);

  const src = urlIndex < urls.length ? urls[urlIndex] : null;
  const variantClass =
    variant === "squad"
      ? "wt-tree_item--squad"
      : variant === "prem"
      ? "wt-tree_item--prem"
      : "";

  return (
    <div className={`wt-tree_item ${variantClass}`} style={{ borderRadius: "var(--wt-radius)" }}>
      {src && (
        <>
          <img
            src={src}
            alt=""
            style={{ display: "none" }}
            onError={() => setUrlIndex((i) => i + 1)}
          />
          <div
            className="wt-tree_item-icon"
            style={{ backgroundImage: `url("${src}")` }}
          />
        </>
      )}
      <div className="wt-tree_item-text">
        <span>{displayName}</span>
      </div>
      {badgeText && (
        <div
          style={{
            position: "absolute",
            right: "5px",
            bottom: "2px",
            fontSize: "11px",
            color: "rgba(255, 255, 255, 0.78)",
            pointerEvents: "none",
          }}
        >
          {badgeText}
        </div>
      )}
    </div>
  );
};
