import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App.jsx';
import SharedFilePage from './pages/SharedFilePage.jsx';
import { registerServiceWorker, watchForServiceWorkerUpdates } from './lib/register-sw.js';
import './index.css';

/**
 * Step 9 — `/s/<token>` is a public share link. It must render without the app
 * shell: a visitor has no account, no session and no business seeing the
 * sign-in screen or any listing.
 */
const shareMatch = window.location.pathname.match(/^\/s\/([A-Za-z0-9_-]+)\/?$/);

class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  render() {
    if (this.state.error) {
      return (
        <div className="min-h-screen bg-[#0e0e10] text-white flex items-center justify-center p-6">
          <div className="max-w-md w-full rounded-3xl bg-[#18181b] border border-white/10 p-6 text-center space-y-3">
            <h2 className="text-[18px] font-bold">Something went wrong</h2>
            <p className="text-[12.5px] text-white/65 break-words">
              {this.state.error?.message || 'Unexpected render error'}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="h-10 px-5 rounded-full bg-white text-[#111113] text-[13px] font-semibold cursor-pointer"
            >
              Reload Tale Cloud
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

// Step 15: the app shell is cached so Tale Cloud opens without a network.
// Registration is skipped in dev; see lib/register-sw.js for why.
watchForServiceWorkerUpdates();
registerServiceWorker();

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <ErrorBoundary>
      {shareMatch ? <SharedFilePage token={shareMatch[1]} /> : <App />}
    </ErrorBoundary>
  </React.StrictMode>
);
