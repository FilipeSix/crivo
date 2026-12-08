export const ONBOARDING_STORAGE_KEY = "crivo:onboarding-seen:v1";

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function resolveStorage(override?: StorageLike | null): StorageLike | null {
  if (override !== undefined) return override;
  try {
    if (
      typeof window !== "undefined" &&
      window.localStorage &&
      typeof window.localStorage.getItem === "function" &&
      typeof window.localStorage.setItem === "function"
    ) {
      return window.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

export function hasSeenOnboarding(storage?: StorageLike | null): boolean {
  try {
    const s = resolveStorage(storage);
    if (!s) return false;
    return s.getItem(ONBOARDING_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

export function markOnboardingSeen(storage?: StorageLike | null): void {
  try {
    const s = resolveStorage(storage);
    if (!s) return;
    s.setItem(ONBOARDING_STORAGE_KEY, "1");
  } catch {
    // Ignore storage errors in restricted environments
  }
}

export function shouldAutoOpenOnboarding(
  forceShow = false,
  storage?: StorageLike | null
): boolean {
  if (hasSeenOnboarding(storage)) return false;
  if (forceShow) return true;
  const mode = (import.meta as unknown as { env?: { MODE?: string } }).env
    ?.MODE;
  if (mode === "test") return false;
  return true;
}
