/**
 * The preview shell is the first-run flow now (Hamza Dec 25-26): it opens
 * directly for every signed-in account, finished setup or not. This gate
 * used to block first paint on a profiles.onboarding_completed query
 * (skeleton, then an error/retry screen when the read failed) even though
 * both outcomes rendered the same children — so the blocking query is
 * gone and children render immediately. Kept as a named wrapper so route
 * definitions stay unchanged if a real gate is ever needed again.
 */
export function OnboardingGate({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
