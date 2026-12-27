import React from "react";

/** The one-colour mark that the website uses. */
export const BuzzardMark: React.FC<{ size?: number }> = ({ size = 28 }) => (
  <svg width={size} height={size} viewBox="140 135 225 230" fill="currentColor" aria-hidden="true">
    <path d="M156 150 274 212 304 266 254 246 174 192Z" />
    <path d="M174 192 254 246 242 312 182 350 238 274Z" opacity=".72" />
    <path d="M254 246 304 266 294 308 242 312Z" opacity=".5" />
    <path d="M304 266 338 238 352 248 348 260 334 264 308 296 294 308Z" />
  </svg>
);

/** The app's icon, as on the taskbar. */
export const AppIcon: React.FC<{ size: number }> = ({ size }) => (
  <span className="appicon" aria-hidden="true" style={{ width: size, height: size }}><BuzzardMark size={size * 0.72} /></span>
);
