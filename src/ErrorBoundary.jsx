import React from 'react';

export default class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }

  componentDidCatch(error, errorInfo) {
    console.error("Benedict Library App Error:", error, errorInfo);
  }

  handleClearCache = () => {
    try {
      if ('serviceWorker' in navigator) {
        navigator.serviceWorker.getRegistrations().then((registrations) => {
          for (let registration of registrations) {
            registration.unregister();
          }
        });
      }
      if ('caches' in window) {
        caches.keys().then((names) => {
          for (let name of names) caches.delete(name);
        });
      }
      localStorage.clear();
      sessionStorage.clear();
    } catch (e) {}
    window.location.reload();
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="loadingScreen errorScreen" role="alert">
          <h1 className="loadingTitle">Benedict Library</h1>
          <p className="errorScreenText">Something went wrong and this page could not be shown. Your books are safe.</p>
          <div className="errorScreenActions">
            <button type="button" className="btn btnPrimary" onClick={() => window.location.reload()}>Reload</button>
            <button type="button" className="btn btnQuiet" onClick={this.handleClearCache}>Reset this device and reload</button>
          </div>
          <p className="fieldHint errorScreenText">Resetting clears saved settings and offline files on this device only.</p>
          {this.state.error && (
            <details className="errorScreenDetails">
              <summary>Technical details</summary>
              <pre>{this.state.error.toString()}</pre>
            </details>
          )}
        </div>
      );
    }

    return this.props.children;
  }
}
