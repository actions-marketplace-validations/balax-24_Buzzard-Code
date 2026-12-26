import React from "react";
import ReactDOM from "react-dom/client";
import { App } from "./App";
import { applyPrefs } from "./prefs";
import { ErrorBoundary } from "./components/ErrorBoundary";
import "./styles/index.css";

applyPrefs();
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
