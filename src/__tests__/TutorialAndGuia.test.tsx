import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { OnboardingModal } from "../components/OnboardingModal";
import {
  hasSeenOnboarding,
  markOnboardingSeen,
  ONBOARDING_STORAGE_KEY,
  shouldAutoOpenOnboarding,
} from "../lib/onboarding";

function createMemoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      map.set(k, v);
    },
  };
}

describe("onboarding storage helper", () => {
  it("tracks seen state safely and skips auto-open in test mode unless forced", () => {
    const mem = createMemoryStorage();
    expect(hasSeenOnboarding(mem)).toBe(false);
    expect(shouldAutoOpenOnboarding(false, mem)).toBe(false);
    expect(shouldAutoOpenOnboarding(true, mem)).toBe(true);

    markOnboardingSeen(mem);
    expect(mem.getItem(ONBOARDING_STORAGE_KEY)).toBe("1");
    expect(hasSeenOnboarding(mem)).toBe(true);
    expect(shouldAutoOpenOnboarding(true, mem)).toBe(false);
  });

  it("handles throwing storage without crashing", () => {
    const throwingStorage = {
      getItem: () => {
        throw new Error("QuotaExceeded");
      },
      setItem: () => {
        throw new Error("QuotaExceeded");
      },
    };

    expect(() => hasSeenOnboarding(throwingStorage)).not.toThrow();
    expect(hasSeenOnboarding(throwingStorage)).toBe(false);
    expect(() => markOnboardingSeen(throwingStorage)).not.toThrow();
  });
});

describe("OnboardingModal", () => {
  it("navigates 4 steps via buttons and arrow keys, supports Pular/Esc, and resets to step 1 on reopen", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    const onOpenGuia = vi.fn();

    const { rerender } = render(
      <OnboardingModal
        open={true}
        onClose={onClose}
        onOpenGuia={onOpenGuia}
      />
    );

    // Step 1/4
    expect(screen.getByText(/1\/4/)).toBeInTheDocument();
    expect(screen.getByText(/descubra sem ruído/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /anterior/i })).toBeDisabled();

    // Advance via button -> step 2/4
    await user.click(screen.getByRole("button", { name: /próximo/i }));
    expect(screen.getByText(/2\/4/)).toBeInTheDocument();
    expect(screen.getByText(/raio-x, comparativo e ia/i)).toBeInTheDocument();

    // Advance via ArrowRight -> step 3/4, retreat via ArrowLeft -> 2/4, advance to 4/4
    fireEvent.keyDown(window, { key: "ArrowRight" });
    expect(screen.getByText(/3\/4/)).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "ArrowLeft" });
    expect(screen.getByText(/2\/4/)).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "ArrowRight" });
    fireEvent.keyDown(window, { key: "ArrowRight" });
    expect(screen.getByText(/4\/4/)).toBeInTheDocument();
    expect(screen.getByText(/radares vigias/i)).toBeInTheDocument();

    // Step 4 actions
    await user.click(
      screen.getByRole("button", { name: /abrir guia completo/i })
    );
    expect(onOpenGuia).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole("button", { name: /começar no radar/i }));
    expect(onClose).toHaveBeenCalledTimes(1);

    // Close and reopen -> must reset to step 1/4
    rerender(
      <OnboardingModal
        open={false}
        onClose={onClose}
        onOpenGuia={onOpenGuia}
      />
    );
    rerender(
      <OnboardingModal
        open={true}
        onClose={onClose}
        onOpenGuia={onOpenGuia}
      />
    );
    expect(screen.getByText(/1\/4/)).toBeInTheDocument();

    // Pular and Escape call onClose
    await user.click(screen.getByRole("button", { name: /pular/i }));
    expect(onClose).toHaveBeenCalledTimes(2);

    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(3);
  });
});
