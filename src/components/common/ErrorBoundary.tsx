import { Component, type ReactNode } from "react";
import { useLocation } from "react-router-dom";
import { reportError } from "@/lib/errors";
import { captureAppError } from "@/lib/sentry";
import { isChunkLoadError, recoverFromChunkLoadError } from "@/lib/chunkRecovery";

interface Props {
  children: ReactNode;
  resetKey?: string;
  /** Render nothing on failure (background hosts). */
  silent?: boolean;
  /**
   * Called on every caught error. `reloaded` is true when the boundary
   * already triggered a guarded page reload for a stale chunk, so the
   * caller knows the app is navigating away and need not surface anything.
   */
  onError?: (error: Error, info: { reloaded: boolean }) => void;
}

interface State {
  retryTimer?: ReturnType<typeof setTimeout>;
  hasError: boolean;
  retried?: boolean;
  error?: Error;
}

class ErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error("ErrorBoundary caught:", error, info);
    void reportError(error, {
      source: "react-error-boundary",
      context: { componentStack: info.componentStack?.slice(0, 1500) ?? null },
    });
    captureAppError(error, {
      source: "react-error-boundary",
      componentStack: info.componentStack?.slice(0, 1500) ?? null,
    });

    // React.lazy permanently caches a rejected import. Resetting this boundary
    // only throws the same error again and eventually causes React #185.
    // Recover a stale deploy with one guarded reload instead.
    const reloaded = recoverFromChunkLoadError(error);
    this.props.onError?.(error, { reloaded });
    if (reloaded) return;
    // Transient render errors (stale cache rows mid-sync): retry once silently.
    if (!this.state.retried) {
      const retryTimer = setTimeout(() => this.setState({ hasError: false, error: undefined, retried: true }), 300);
      this.setState({ retryTimer });
    }
  }

  componentDidUpdate(prev: Props) {
    // A new screen (or a new attempt key) always starts clean, even if the
    // previous screen recovered via the silent retry.
    if (prev.resetKey !== this.props.resetKey && (this.state.hasError || this.state.retried)) {
      if (this.state.retryTimer) clearTimeout(this.state.retryTimer);
      this.setState({ hasError: false, error: undefined, retried: false, retryTimer: undefined });
    }
  }

  componentWillUnmount() {
    if (this.state.retryTimer) clearTimeout(this.state.retryTimer);
  }

  private retry = () => {
    if (this.state.retryTimer) clearTimeout(this.state.retryTimer);
    this.setState({ hasError: false, error: undefined, retried: true, retryTimer: undefined });
  };

  render() {
    if (this.state.hasError && (this.props.silent || !this.state.retried)) return null;
    if (this.state.hasError) {
      // Never leak raw technical messages into the UI — they are confusing
      // and non-actionable. The full error is already reported above.
      const chunkFailed = isChunkLoadError(this.state.error);
      const detail = chunkFailed
        ? "الصفحة دي ما اتحملتش. حدّث التطبيق عشان تجيب أحدث نسخة."
        : "حصلت مشكلة في الصفحة دي بس، وباقي التطبيق شغال. جرّب تاني أو ارجع للرئيسية.";
      return (
        <div className="min-h-dvh bg-background text-foreground flex items-center justify-center p-6">
          <div className="text-center max-w-md space-y-4">
            <div className="w-16 h-16 mx-auto rounded-2xl bg-destructive/10 flex items-center justify-center">
              <span className="text-2xl">⚠️</span>
            </div>
            <h2 className="text-xl font-bold text-foreground">حصلت مشكلة</h2>
            <p className="text-sm text-muted-foreground">{detail}</p>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <button
                onClick={this.retry}
                className="min-h-11 px-6 py-2.5 rounded-lg bg-primary text-primary-foreground text-sm font-medium hover:opacity-90 transition-opacity"
              >
                جرّب تاني
              </button>
              <button
                onClick={() => { window.location.assign("/"); }}
                className="min-h-11 px-6 py-2.5 rounded-lg bg-muted text-foreground text-sm font-medium hover:opacity-90 transition-opacity"
              >
                الرئيسية
              </button>
              <button
                onClick={() => { window.location.reload(); }}
                className="min-h-11 px-6 py-2.5 rounded-lg bg-muted text-foreground text-sm font-medium hover:opacity-90 transition-opacity"
              >
                تحديث
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

export default ErrorBoundary;

export function RouteErrorBoundary({ children }: { children: ReactNode }) {
  const loc = useLocation();
  // Include the search string: many screens switch content by query param,
  // and a crash there must not stick when the param changes.
  return <ErrorBoundary resetKey={`${loc.pathname}${loc.search}`}>{children}</ErrorBoundary>;
}
