import { Component, type ReactNode } from 'react';
import { ErrorState } from './ErrorState.tsx';

/** Keeps the menu usable when one page fails, e.g. the internet drops while it downloads. */
export class PageErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <ErrorState
        title="This page could not open"
        message="Check your internet, then try again."
        // A failed page download is remembered until the app reloads.
        onRetry={() => window.location.reload()}
      />
    );
  }
}
