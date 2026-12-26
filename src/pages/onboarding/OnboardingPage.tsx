import { Navigate } from "react-router-dom";

/**
 * Retired Dec 26, 2026: the old profile-name onboarding
 * must never appear again. Hamza's full-preview shell (at "/") is the
 * first-run flow, so any legacy route/import lands there instead.
 */
export default function OnboardingPage() {
  return <Navigate to="/" replace />;
}
