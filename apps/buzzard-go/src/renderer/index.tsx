import React from "react";
import ReactDOM from "react-dom/client";
import { App } from "./App";
import { applyPrefs } from "./prefs";
import { watchUpdates } from "./updates";
import { ErrorBoundary } from "./components/ErrorBoundary";
import "./styles/index.css";

applyPrefs();
watchUpdates();
const rootElement = document.getElementById("root");
if (rootElement) {
  const root = ReactDOM.createRoot(rootElement);
  root.render(
    <React.StrictMode>
      <ErrorBoundary>
        <App />
      </ErrorBoundary>
    </React.StrictMode>
  );
}
