import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { SettingsModal } from "../components/SettingsModal";
import { Sidebar } from "../components/Sidebar";
import type { AppSettingsView } from "../types/crivo";

const BASE_SETTINGS: AppSettingsView = {
  aiProvider: "none",
  aiBaseUrl: "",
  aiModel: "",
  hasApiKey: false,
  apiKeyMask: null,
  exportDir: "C:\\Users\\Filipe\\Documents\\Crivo-Notas",
  exportStyle: "obsidian",
};

describe("Sidebar settings trigger", () => {
  it("renders Configurações button with active AI status and invokes onOpenSettings", async () => {
    const user = userEvent.setup();
    const onOpenSettings = vi.fn();

    const { rerender } = render(
      <Sidebar
        activeView="radar"
        onSelectView={vi.fn()}
        shelfCount={3}
        scanning={false}
        aiProvider="none"
        onOpenSettings={onOpenSettings}
      />
    );

    const btn = screen.getByRole("button", { name: /configurações/i });
    expect(btn).toBeInTheDocument();
    expect(screen.getByText(/ia:\s*copiar prompt/i)).toBeInTheDocument();

    await user.click(btn);
    expect(onOpenSettings).toHaveBeenCalledTimes(1);

    rerender(
      <Sidebar
        activeView="radar"
        onSelectView={vi.fn()}
        shelfCount={3}
        scanning={false}
        aiProvider="ollama"
        onOpenSettings={onOpenSettings}
      />
    );

    expect(screen.getByText(/ia:\s*ollama/i)).toBeInTheDocument();
  });
});

describe("SettingsModal", () => {
  it("auto-fills defaults on provider switch, tests connection, toggles export style, and saves request", async () => {
    const user = userEvent.setup();
    const onSave = vi.fn().mockResolvedValue({
      ...BASE_SETTINGS,
      aiProvider: "ollama",
      aiBaseUrl: "http://localhost:11434",
      aiModel: "llama3.2",
      exportStyle: "markdown",
    });
    const onTestConnection = vi.fn().mockResolvedValue({
      ok: true,
      message: 'Conectado ao Ollama · modelo "llama3.2" pronto',
      latencyMs: 42,
    });
    const onClose = vi.fn();

    render(
      <SettingsModal
        open={true}
        settings={BASE_SETTINGS}
        onClose={onClose}
        onSave={onSave}
        onTestConnection={onTestConnection}
      />
    );

    // Switch provider to Ollama local
    await user.click(screen.getByRole("button", { name: /ollama local/i }));

    const urlInput = screen.getByLabelText(/url base/i) as HTMLInputElement;
    const modelInput = screen.getByLabelText(/modelo/i) as HTMLInputElement;
    expect(urlInput.value).toBe("http://localhost:11434");
    expect(modelInput.value).toBe("llama3.2");

    // Click Testar conexão
    await user.click(screen.getByRole("button", { name: /testar conexão/i }));
    await waitFor(() => {
      expect(onTestConnection).toHaveBeenCalledWith(
        expect.objectContaining({
          aiProvider: "ollama",
          aiBaseUrl: "http://localhost:11434",
          aiModel: "llama3.2",
        })
      );
    });
    expect(
      await screen.findByText(/conectado ao ollama.*42\s*ms/i)
    ).toBeInTheDocument();

    // Switch export style to Markdown padrão
    await user.click(screen.getByRole("button", { name: /markdown padrão/i }));

    // Save settings
    await user.click(screen.getByRole("button", { name: /salvar/i }));
    await waitFor(() => {
      expect(onSave).toHaveBeenCalledWith(
        expect.objectContaining({
          aiProvider: "ollama",
          aiBaseUrl: "http://localhost:11434",
          aiModel: "llama3.2",
          exportStyle: "markdown",
          clearApiKey: false,
        })
      );
    });
  });

  it("shows masked API key badge and lets user clear saved key for Gemini", async () => {
    const user = userEvent.setup();
    const onSave = vi.fn().mockResolvedValue({
      ...BASE_SETTINGS,
      aiProvider: "gemini",
      aiBaseUrl: "https://generativelanguage.googleapis.com",
      aiModel: "gemini-2.5-flash",
      hasApiKey: false,
      apiKeyMask: null,
    });

    render(
      <SettingsModal
        open={true}
        settings={{
          ...BASE_SETTINGS,
          aiProvider: "gemini",
          aiBaseUrl: "https://generativelanguage.googleapis.com",
          aiModel: "gemini-2.5-flash",
          hasApiKey: true,
          apiKeyMask: "AIza...9999",
        }}
        onClose={vi.fn()}
        onSave={onSave}
        onTestConnection={vi.fn()}
      />
    );

    expect(screen.getByText(/AIza\.\.\.9999/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /limpar chave/i }));
    await user.click(screen.getByRole("button", { name: /salvar/i }));

    await waitFor(() => {
      expect(onSave).toHaveBeenCalledWith(
        expect.objectContaining({
          aiProvider: "gemini",
          clearApiKey: true,
        })
      );
    });
  });
});
