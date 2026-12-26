import React from "react";

interface BuzzardIconProps {
  size?: number;
  className?: string;
}

/**
 * Official Buzzard Brand Mark (Buzzard Code / Buzzard Go).
 * Ultra-professional geometric origami stealth raptor with cyan glass rim lighting.
 */
export const BuzzardIcon: React.FC<BuzzardIconProps> = ({ size = 24, className }) => {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 512 512"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      style={{ display: "inline-block", verticalAlign: "middle" }}
    >
      <defs>
        <radialGradient id="bz-bg-glow" cx="50%" cy="30%" r="70%" fx="50%" fy="20%">
          <stop offset="0%" stopColor="#162032" />
          <stop offset="60%" stopColor="#0B0F17" />
          <stop offset="100%" stopColor="#06090E" />
        </radialGradient>

        <linearGradient id="bz-rim-glow" x1="0" y1="0" x2="512" y2="512" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#00F2FE" />
          <stop offset="50%" stopColor="#0072FF" />
          <stop offset="100%" stopColor="#00F2FE" stopOpacity="0.4" />
        </linearGradient>

        <linearGradient id="bz-upper-wing" x1="160" y1="140" x2="300" y2="280" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#1E2A3C" />
          <stop offset="100%" stopColor="#0F1724" />
        </linearGradient>

        <linearGradient id="bz-lower-wing" x1="170" y1="190" x2="260" y2="350" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#151E2E" />
          <stop offset="100%" stopColor="#0A0E17" />
        </linearGradient>

        <linearGradient id="bz-body-core" x1="240" y1="240" x2="320" y2="300" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#25354C" />
          <stop offset="100%" stopColor="#141C29" />
        </linearGradient>

        <linearGradient id="bz-head-facet" x1="280" y1="230" x2="350" y2="260" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#2F425E" />
          <stop offset="100%" stopColor="#1A2536" />
        </linearGradient>

        <linearGradient id="bz-cyan-edge" x1="150" y1="140" x2="350" y2="260" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#00F2FE" />
          <stop offset="60%" stopColor="#4FACFE" />
          <stop offset="100%" stopColor="#0072FF" />
        </linearGradient>
      </defs>

      {/* Modern Developer Squircle Tile */}
      <rect x="24" y="24" width="464" height="464" rx="108" fill="url(#bz-bg-glow)" stroke="url(#bz-rim-glow)" strokeWidth="6" />

      {/* Origami Geometric Stealth Raptor */}
      <g>
        <path d="M156 150 L274 212 L304 266 L254 246 L174 192 Z" fill="url(#bz-upper-wing)" stroke="url(#bz-cyan-edge)" strokeWidth="3" strokeLinejoin="round" />
        <path d="M174 192 L254 246 L242 312 L182 350 L238 274 Z" fill="url(#bz-lower-wing)" stroke="url(#bz-cyan-edge)" strokeWidth="2" strokeLinejoin="round" />
        <path d="M254 246 L304 266 L294 308 L242 312 Z" fill="url(#bz-body-core)" stroke="#384D6B" strokeWidth="2" strokeLinejoin="round" />
        <path d="M304 266 L338 238 L352 248 L348 260 L334 264 L308 296 L294 308 Z" fill="url(#bz-head-facet)" stroke="url(#bz-cyan-edge)" strokeWidth="3" strokeLinejoin="round" />
      </g>
    </svg>
  );
};
