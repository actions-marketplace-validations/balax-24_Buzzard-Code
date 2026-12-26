import React, { useEffect, useState } from "react";

/** What a running check is doing now, with a stop button. */
export const Working: React.FC<{ steps: string[]; stopping: boolean; onStop: () => void }> = ({ steps, stopping, onStop }) => {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setSeconds((value) => value + 1), 1000);
    return () => clearInterval(timer);
  }, []);
  const step = steps.at(-1) ?? "Starting";
  return (
    <div className="working" role="status">
      <span className="pulse" aria-hidden />
      <p>{stopping ? "Stopping after this step" : step.includes(": ") ? step : step.charAt(0).toUpperCase() + step.slice(1)}</p>
      <span className="time" aria-hidden>{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}</span>
      <button onClick={onStop} disabled={stopping}>Stop</button>
    </div>
  );
};
