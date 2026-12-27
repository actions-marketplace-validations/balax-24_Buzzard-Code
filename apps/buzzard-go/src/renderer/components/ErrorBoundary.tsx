import React from "react";

/** Shows a message instead of an empty window when a screen fails. The engine and the project are not affected. */
export class ErrorBoundary extends React.Component<React.PropsWithChildren, { message: string | null }> {
  state = { message: null };

  static getDerivedStateFromError(error: unknown) {
    return { message: error instanceof Error ? error.message : String(error) };
  }

  render() {
    if (this.state.message === null) return this.props.children;
    return (
      <section className="page">
        <div className="dragbar" />
        <h1>This screen failed</h1>
        <p className="lead">Your project is unchanged by this. Reload the window to continue.</p>
        <pre>{this.state.message}</pre>
        <button className="primary" onClick={() => window.location.reload()}>Reload</button>
      </section>
    );
  }
}
