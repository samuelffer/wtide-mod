import React, { useState } from "react";
import { Plane } from "lucide-react";

interface AircraftThumbProps {
  unitId: string;
  name: string;
}

export const AircraftThumb: React.FC<AircraftThumbProps> = ({ unitId, name }) => {
  const slug = unitId.toLowerCase();
  const [sourceIndex, setSourceIndex] = useState<0 | 1 | 2>(0);
  const [loaded, setLoaded] = useState(false);

  const src =
    sourceIndex === 0
      ? `https://static.encyclopedia.warthunder.com/slots/${slug}.png`
      : sourceIndex === 1
      ? `https://encyclopedia.warthunder.com/i/slots/${slug}.png`
      : null;

  return (
    <div className="relative h-10 w-16 shrink-0 rounded-xl bg-white/[0.04] overflow-hidden flex items-center justify-center">
      {(!src || !loaded) && (
        <Plane className="w-4 h-4 text-white/25" strokeWidth={1.75} />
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
            setSourceIndex((prev) => (prev === 0 ? 1 : 2));
          }}
          className={`absolute inset-0 w-full h-full object-contain p-0.5 transition-opacity duration-300 ${
            loaded ? "opacity-100" : "opacity-0"
          }`}
        />
      )}
    </div>
  );
};
