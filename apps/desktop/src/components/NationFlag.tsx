import React from "react";

interface NationFlagProps {
  nation: string;
  className?: string;
}

const LABELS: Record<string, string> = {
  usa: "USA",
  germany: "Germany",
  ussr: "USSR",
  britain: "Great Britain",
  japan: "Japan",
  china: "China",
  italy: "Italy",
  france: "France",
  sweden: "Sweden",
  israel: "Israel",
  other: "Other",
};

export const NationFlag: React.FC<NationFlagProps> = ({
  nation,
  className,
}) => {
  const title = LABELS[nation] ?? nation.toUpperCase();

  return (
    <span
      title={title}
      className={className}
      style={{
        display: "inline-flex",
        flexShrink: 0,
        width: "24px",
        height: "16px",
        overflow: "hidden",
        borderRadius: "2px",
      }}
    >
      <svg
        viewBox="0 0 24 16"
        style={{ width: "100%", height: "100%", display: "block" }}
        shapeRendering="geometricPrecision"
        aria-label={title}
      >
        {renderFlagSvg(nation)}
      </svg>
    </span>
  );
};

function renderFlagSvg(nation: string) {
  switch (nation) {
    case "usa":
      return (
        <>
          <rect width="24" height="16" fill="#B22234" />
          <rect y="2.3" width="24" height="1.8" fill="#FFFFFF" />
          <rect y="5.8" width="24" height="1.8" fill="#FFFFFF" />
          <rect y="9.4" width="24" height="1.8" fill="#FFFFFF" />
          <rect y="12.9" width="24" height="1.8" fill="#FFFFFF" />
          <rect width="10.5" height="8.5" fill="#3C3B6E" />
          <circle cx="2.5" cy="2.2" r="0.7" fill="#FFFFFF" />
          <circle cx="5.2" cy="2.2" r="0.7" fill="#FFFFFF" />
          <circle cx="7.9" cy="2.2" r="0.7" fill="#FFFFFF" />
          <circle cx="3.8" cy="4.3" r="0.7" fill="#FFFFFF" />
          <circle cx="6.6" cy="4.3" r="0.7" fill="#FFFFFF" />
          <circle cx="2.5" cy="6.4" r="0.7" fill="#FFFFFF" />
          <circle cx="5.2" cy="6.4" r="0.7" fill="#FFFFFF" />
          <circle cx="7.9" cy="6.4" r="0.7" fill="#FFFFFF" />
        </>
      );
    case "germany":
      return (
        <>
          <rect width="24" height="5.34" fill="#18181B" />
          <rect y="5.33" width="24" height="5.34" fill="#DD0000" />
          <rect y="10.66" width="24" height="5.34" fill="#FFCE00" />
        </>
      );
    case "ussr":
      return (
        <>
          <rect width="24" height="16" fill="#B91C1C" />
          <polygon
            points="6,2.2 6.7,4.3 8.9,4.3 7.1,5.6 7.8,7.7 6,6.4 4.2,7.7 4.9,5.6 3.1,4.3 5.3,4.3"
            fill="#FACC15"
          />
        </>
      );
    case "britain":
      return (
        <>
          <rect width="24" height="16" fill="#012169" />
          <path d="M0,0 L24,16 M24,0 L0,16" stroke="#FFFFFF" strokeWidth="3" />
          <path d="M0,0 L24,16 M24,0 L0,16" stroke="#C8102E" strokeWidth="1.4" />
          <rect x="9.5" width="5" height="16" fill="#FFFFFF" />
          <rect y="5.5" width="24" height="5" fill="#FFFFFF" />
          <rect x="10.5" width="3" height="16" fill="#C8102E" />
          <rect y="6.5" width="24" height="3" fill="#C8102E" />
        </>
      );
    case "japan":
      return (
        <>
          <rect width="24" height="16" fill="#F8FAFC" />
          <circle cx="12" cy="8" r="4.5" fill="#BC002D" />
        </>
      );
    case "china":
      return (
        <>
          <rect width="24" height="16" fill="#DE2910" />
          <polygon
            points="5,2.5 5.6,4.3 7.5,4.3 6,5.4 6.5,7.2 5,6.1 3.5,7.2 4,5.4 2.5,4.3 4.4,4.3"
            fill="#FFDE00"
          />
          <circle cx="9.6" cy="2.6" r="0.65" fill="#FFDE00" />
          <circle cx="11" cy="4.2" r="0.65" fill="#FFDE00" />
          <circle cx="10.9" cy="6.3" r="0.65" fill="#FFDE00" />
          <circle cx="9.4" cy="7.8" r="0.65" fill="#FFDE00" />
        </>
      );
    case "italy":
      return (
        <>
          <rect width="8" height="16" fill="#009246" />
          <rect x="8" width="8" height="16" fill="#FFFFFF" />
          <rect x="16" width="8" height="16" fill="#CE2B37" />
        </>
      );
    case "france":
      return (
        <>
          <rect width="8" height="16" fill="#0055A4" />
          <rect x="8" width="8" height="16" fill="#FFFFFF" />
          <rect x="16" width="8" height="16" fill="#EF4135" />
        </>
      );
    case "sweden":
      return (
        <>
          <rect width="24" height="16" fill="#006AA7" />
          <rect x="7" width="3.2" height="16" fill="#FECC00" />
          <rect y="6.4" width="24" height="3.2" fill="#FECC00" />
        </>
      );
    case "israel":
      return (
        <>
          <rect width="24" height="16" fill="#FFFFFF" />
          <rect y="1.6" width="24" height="2.4" fill="#0038B8" />
          <rect y="12" width="24" height="2.4" fill="#0038B8" />
          <polygon
            points="12,4.7 14.8,9.6 9.2,9.6"
            fill="none"
            stroke="#0038B8"
            strokeWidth="0.9"
          />
          <polygon
            points="12,11.3 14.8,6.4 9.2,6.4"
            fill="none"
            stroke="#0038B8"
            strokeWidth="0.9"
          />
        </>
      );
    default:
      return (
        <>
          <rect width="24" height="16" fill="#27272A" />
          <circle cx="12" cy="8" r="3.5" fill="#71717A" />
        </>
      );
  }
}
