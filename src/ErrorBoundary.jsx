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
        <div style={{
          minHeight: '100vh',
          backgroundColor: '#fbf9f4',
          color: '#2b241e',
          fontFamily: 'Inter, sans-serif',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '24px',
          textAlign: 'center'
        }}>
          <h1 style={{ fontFamily: 'Cormorant Garamond, serif', fontSize: '36px', color: '#2f3d5a', marginBottom: '12px' }}>
            Benedict Library
          </h1>
          <p style={{ color: '#71645a', fontSize: '15px', maxWidth: '400px', marginBottom: '24px' }}>
            An unexpected error occurred while loading the library scriptorium.
          </p>
          <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', justifyContent: 'center' }}>
            <button
              onClick={() => window.location.reload()}
              style={{
                backgroundColor: '#2f3d5a',
                color: '#ffffff',
                border: 'none',
                borderRadius: '999px',
                padding: '12px 24px',
                fontWeight: 'bold',
                cursor: 'pointer'
              }}
            >
              Reload Scriptorium
            </button>
            <button
              onClick={this.handleClearCache}
              style={{
                backgroundColor: 'transparent',
                color: '#a05252',
                border: '1px solid #a05252',
                borderRadius: '999px',
                padding: '12px 24px',
                fontWeight: 'bold',
                cursor: 'pointer'
              }}
            >
              Clear Cache & Reset
            </button>
          </div>
          {this.state.error && (
            <details style={{ marginTop: '30px', textAlign: 'left', maxWidth: '500px', fontSize: '11px', color: '#888' }}>
              <summary style={{ cursor: 'pointer' }}>Technical details</summary>
              <pre style={{ whiteSpace: 'pre-wrap', marginTop: '8px' }}>{this.state.error.toString()}</pre>
            </details>
          )}
        </div>
      );
    }

    return this.props.children;
  }
}
