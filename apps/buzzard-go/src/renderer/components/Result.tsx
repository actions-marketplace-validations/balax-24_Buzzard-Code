import React, { useEffect, useRef } from "react";

/** The outcome of a check. It scrolls into view when it appears, because the form above it can fill the window. */
export const Result: React.FC<React.PropsWithChildren> = ({ children }) => {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    box.current?.scrollIntoView({ block: "start" }); // no return value: it is a promise, and React would call it
  }, []);
  return <div className="result" ref={box}>{children}</div>;
};
