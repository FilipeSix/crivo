import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { SearchBar } from "../components/SearchBar";
import {
  canonicalizeUrl,
  extractBatchUrls,
  MAX_BATCH_FILE_BYTES,
  summarizeBatchInput,
} from "../lib/batchUrls";

describe("Batch URL extraction & SearchBar Lote panel", () => {
  it("extracts Markdown, HTML bookmarks, and bare URLs while preserving balanced parens and ignoring non-HTTP schemes", () => {
    const raw = `
      Leia [Rust](https://en.wikipedia.org/wiki/Rust_(programming_language)).
      <DT><A HREF="https://doc.rust-lang.org/book/">The Book</A>
      <A HREF="javascript:void(0)">Ignore JS</A>
      <A HREF="chrome://bookmarks">Ignore Chrome</A>
      <A HREF="https://doc.rust-lang.org/book/#ch1">Dup Book</A>
      Veja https://youtu.be/dQw4w9WgXcQ, e (https://arxiv.org/abs/2301.00001)!
      <A HREF="https://www.youtube.com/watch?v=abc&amp;t=45">HTML amp</A>
    `;
    const out = extractBatchUrls(raw);
    expect(out.uniqueUrls).toEqual([
      "https://en.wikipedia.org/wiki/Rust_(programming_language)",
      "https://doc.rust-lang.org/book/",
      "https://youtu.be/dQw4w9WgXcQ",
      "https://arxiv.org/abs/2301.00001",
      "https://www.youtube.com/watch?v=abc&t=45",
    ]);
    expect(out.duplicateCount).toBe(1);
  });

  it("applies skipAlreadySaved before the 30-URL cap for wave triage", () => {
    const raw = Array.from(
      { length: 40 },
      (_, idx) => `https://example.com/article-${idx + 1}`
    ).join("\n");
    const saved = new Set(
      Array.from({ length: 15 }, (_, idx) =>
        canonicalizeUrl(`https://example.com/article-${idx + 1}/`)
      )
    );

    const skipped = summarizeBatchInput(raw, saved, true);
    expect(skipped.totalExtracted).toBe(40);
    expect(skipped.alreadySavedCount).toBe(15);
    expect(skipped.willInspectCount).toBe(25);
    expect(skipped.truncatedCount).toBe(0);

    const all = summarizeBatchInput(raw, saved, false);
    expect(all.alreadySavedCount).toBe(15);
    expect(all.willInspectCount).toBe(30);
    expect(all.truncatedCount).toBe(10);
  });

  it("auto-opens Lote panel when 2+ URLs are pasted into the main command bar", async () => {
    const onInspectBatch = vi.fn();
    render(
      <SearchBar
        loading={false}
        savedUrls={new Set([canonicalizeUrl("https://docs.rs/tokio")])}
        collections={["Rust"]}
        onSearch={vi.fn()}
        onInspectUrl={vi.fn()}
        onInspectBatch={onInspectBatch}
      />
    );

    const mainInput = screen.getByPlaceholderText(/o que você quer aprender/i);
    const pasted =
      "Links bons:\nhttps://docs.rs/tokio\nhttps://doc.rust-lang.org/book/\nhttps://youtu.be/xyz123";

    fireEvent.paste(mainInput, {
      clipboardData: { getData: () => pasted },
    });

    const textarea = await screen.findByPlaceholderText(
      /cole vários links/i
    );
    expect(textarea).toHaveValue(pasted);
    expect(screen.getByText(/3 únicos/i)).toBeInTheDocument();
    expect(screen.getByText(/1 já na Estante/i)).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /passar no crivo \(2\)/i })
    ).toBeEnabled();
  });

  it("imports HTML bookmarks file and rejects files larger than 2 MB", async () => {
    const user = userEvent.setup();
    render(
      <SearchBar
        loading={false}
        savedUrls={new Set()}
        onSearch={vi.fn()}
        onInspectUrl={vi.fn()}
        onInspectBatch={vi.fn()}
      />
    );

    await user.click(screen.getByRole("button", { name: /lote/i }));
    const fileInput = screen.getByTestId("batch-file-input") as HTMLInputElement;

    const bookmarkHtml =
      '<DL><DT><A HREF="https://rust-unofficial.github.io/too-many-lists/">Lists</A><DT><A HREF="https://tokio.rs/tokio/tutorial">Tokio</A></DL>';
    const goodFile = new File([bookmarkHtml], "bookmarks.html", {
      type: "text/html",
    });
    fireEvent.change(fileInput, { target: { files: [goodFile] } });

    await waitFor(() => {
      expect(screen.getByText(/2 únicos/i)).toBeInTheDocument();
    });

    const oversizedFile = new File(["x"], "huge.html", { type: "text/html" });
    Object.defineProperty(oversizedFile, "size", {
      value: MAX_BATCH_FILE_BYTES + 1,
    });
    fireEvent.change(fileInput, { target: { files: [oversizedFile] } });

    expect(
      await screen.findByText(/arquivo muito grande/i)
    ).toBeInTheDocument();
  });

  it("submits BatchInspectRequest with minScore, skipAlreadySaved, and optional autoSaveCollection", async () => {
    const user = userEvent.setup();
    const onInspectBatch = vi.fn();
    render(
      <SearchBar
        loading={false}
        savedUrls={new Set()}
        collections={["Rust", "IA"]}
        onSearch={vi.fn()}
        onInspectUrl={vi.fn()}
        onInspectBatch={onInspectBatch}
      />
    );

    await user.click(screen.getByRole("button", { name: /lote/i }));
    const textarea = screen.getByPlaceholderText(/cole vários links/i);
    fireEvent.change(textarea, {
      target: {
        value: "https://doc.rust-lang.org/book/\nhttps://tokio.rs/tokio/tutorial",
      },
    });

    await user.click(screen.getByRole("button", { name: "75" }));
    await user.click(
      screen.getByRole("checkbox", { name: /auto-salvar aprovados/i })
    );
    const colInput = screen.getByPlaceholderText(/nome da coleção/i);
    await user.clear(colInput);
    await user.type(colInput, "Rust Async");

    await user.click(
      screen.getByRole("button", { name: /passar no crivo \(2\)/i })
    );

    expect(onInspectBatch).toHaveBeenCalledWith({
      rawInput:
        "https://doc.rust-lang.org/book/\nhttps://tokio.rs/tokio/tutorial",
      mustHave: null,
      language: "both",
      level: "any",
      minScore: 75,
      skipAlreadySaved: true,
      autoSaveCollection: "Rust Async",
    });
  });
});
