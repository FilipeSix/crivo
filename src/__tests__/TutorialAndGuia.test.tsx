import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import App from "../App";
import { GuiaView } from "../components/GuiaView";
import { OnboardingModal } from "../components/OnboardingModal";
import { Sidebar } from "../components/Sidebar";
import {
  hasSeenOnboarding,
  markOnboardingSeen,
  ONBOARDING_STORAGE_KEY,
  shouldAutoOpenOnboarding,
} from "../lib/onboarding";

const invokeMock = vi.fn();

vi.mock("@tauri-apps/api/core", () => ({
  invoke: (...args: unknown[]) => invokeMock(...args),
}));

vi.mock("@tauri-apps/api/event", () => ({
  listen: vi.fn().mockResolvedValue(() => {}),
}));

vi.mock("@tauri-apps/plugin-clipboard-manager", () => ({
  writeText: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@tauri-apps/plugin-opener", () => ({
  openUrl: vi.fn().mockResolvedValue(undefined),
}));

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

    // Drag starting inside dialog card and releasing on backdrop must NOT close
    const dialog = screen.getByRole("dialog", { name: /bem-vindo ao crivo/i });
    const heading = screen.getByText(/descubra sem ruído/i);
    fireEvent.mouseDown(heading);
    fireEvent.click(dialog);
    expect(onClose).toHaveBeenCalledTimes(3);

    // Direct press & click on backdrop closes modal
    fireEvent.mouseDown(dialog);
    fireEvent.click(dialog);
    expect(onClose).toHaveBeenCalledTimes(4);

    // Step indicator carries aria-current="step"
    expect(
      screen.getByRole("button", { name: /ir para passo 1/i })
    ).toHaveAttribute("aria-current", "step");
  });
});

describe("Sidebar Guia nav item & GuiaView", () => {
  it("renders Guia 4th tab with shortcut 4, positions rail at 120px, and selects guia on click", async () => {
    const user = userEvent.setup();
    const onSelectView = vi.fn();

    const { container } = render(
      <Sidebar
        activeView="guia"
        onSelectView={onSelectView}
        shelfCount={0}
        scanning={false}
      />
    );

    const guiaBtn = screen.getByRole("button", { name: /guia/i });
    expect(guiaBtn).toBeInTheDocument();
    expect(guiaBtn).toHaveTextContent("4");
    const rail = container.querySelector(".selection-rail-indicator");
    expect(rail).toHaveStyle({ transform: "translateY(120px)" });

    await user.click(guiaBtn);
    expect(onSelectView).toHaveBeenCalledWith("guia");
  });

  it("renders GuiaView workflow strip, 5 feature cards, shortcuts, and invokes action buttons", async () => {
    const user = userEvent.setup();
    const onStartTour = vi.fn();
    const onGoToRadar = vi.fn();
    const onTrySampleSearch = vi.fn();
    const onGoToEstante = vi.fn();
    const onGoToVigias = vi.fn();
    const onOpenSettings = vi.fn();

    render(
      <GuiaView
        aiConfigured={false}
        onStartTour={onStartTour}
        onGoToRadar={onGoToRadar}
        onTrySampleSearch={onTrySampleSearch}
        onGoToEstante={onGoToEstante}
        onGoToVigias={onGoToVigias}
        onOpenSettings={onOpenSettings}
      />
    );

    expect(screen.getByText(/guia rápido do crivo/i)).toBeInTheDocument();
    expect(screen.getByText(/atalhos de teclado/i)).toBeInTheDocument();

    await user.click(
      screen.getByRole("button", { name: /rever tour inicial/i })
    );
    expect(onStartTour).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole("button", { name: /ir para o radar/i }));
    expect(onGoToRadar).toHaveBeenCalledWith(true);

    await user.click(
      screen.getByRole("button", { name: /testar busca exemplo/i })
    );
    expect(onTrySampleSearch).toHaveBeenCalledTimes(1);

    await user.click(
      screen.getByRole("button", { name: /configurar ia/i })
    );
    expect(onOpenSettings).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole("button", { name: /ir para estante/i }));
    expect(onGoToEstante).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole("button", { name: /ir para vigias/i }));
    expect(onGoToVigias).toHaveBeenCalledTimes(1);
  });
});

describe("App tutorial & Guia integration", () => {
  beforeEach(() => {
    invokeMock.mockReset();
    invokeMock.mockImplementation((cmd: string) => {
      if (cmd === "get_app_settings") {
        return Promise.resolve({
          aiProvider: "none",
          aiBaseUrl: "",
          aiModel: "",
          hasApiKey: false,
          apiKeyMask: null,
          exportDir: "C:\\Crivo-Notas",
          exportStyle: "obsidian",
        });
      }
      if (cmd === "search_materials") {
        return Promise.resolve({
          query: "rust async tokio fundamentos",
          expandedQueries: ["rust async tokio fundamentos"],
          approved: [],
          discarded: [],
          warnings: [],
          elapsedMs: 120,
        });
      }
      return Promise.resolve([]);
    });
  });

  it("opens Guia via shortcut 4 (ignored while typing), reopens tour modal blocking shortcuts, and runs sample search", async () => {
    const user = userEvent.setup();
    render(<App />);

    // Typing '4' in Radar search bar must NOT switch to Guia
    const searchInput = screen.getByPlaceholderText(/o que você quer aprender/i);
    await user.click(searchInput);
    await user.type(searchInput, "4");
    expect(screen.queryByText(/guia rápido do crivo/i)).not.toBeInTheDocument();

    // Blur and press '4' -> switches to Guia
    searchInput.blur();
    fireEvent.keyDown(window, { key: "4" });
    expect(
      await screen.findByText(/guia rápido do crivo/i)
    ).toBeInTheDocument();

    // Reopen tour modal from Guia — focus moves into dialog card
    const tourBtn = screen.getByRole("button", { name: /rever tour inicial/i });
    await user.click(tourBtn);
    const dialog = screen.getByRole("dialog", { name: /bem-vindo ao crivo/i });
    expect(dialog).toBeInTheDocument();
    expect(dialog.contains(document.activeElement)).toBe(true);

    // Pressing '2' while tour modal is open must NOT switch to Estante
    fireEvent.keyDown(window, { key: "2" });
    expect(screen.queryByText(/estante de estudos/i)).not.toBeInTheDocument();

    // Pressing Escape closes tour modal
    fireEvent.keyDown(window, { key: "Escape" });
    expect(
      screen.queryByRole("dialog", { name: /bem-vindo ao crivo/i })
    ).not.toBeInTheDocument();

    // Clicking 'Testar busca exemplo' switches to Radar and invokes search_materials
    await user.click(
      screen.getByRole("button", { name: /testar busca exemplo/i })
    );
    await waitFor(() => {
      expect(invokeMock).toHaveBeenCalledWith(
        "search_materials",
        expect.objectContaining({
          request: expect.objectContaining({
            query: "rust async tokio fundamentos",
          }),
        })
      );
    });
  });
});
