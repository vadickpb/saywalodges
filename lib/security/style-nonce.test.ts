import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(async () => {
  const { setNonce } = await import("get-nonce");
  setNonce("");
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe("Radix style nonce initialization", () => {
  it("stamps the document nonce on the actual singleton style before insertion", async () => {
    const attributes = new Map<string, string>();
    const tag = { type: "", setAttribute: (key: string, value: string) => attributes.set(key, value), appendChild: vi.fn() };
    const appendChild = vi.fn(() => {
      expect(attributes.get("nonce")).toBe("DOCUMENT_NONCE");
    });
    vi.stubGlobal("document", {
      // getAttribute('nonce') is hidden by browsers: use HTMLScriptElement.nonce.
      querySelector: vi.fn(() => ({ nonce: "DOCUMENT_NONCE" })),
      createElement: vi.fn(() => tag),
      createTextNode: (css: string) => css,
      head: { appendChild },
    });
    await import("./style-nonce");
    const { stylesheetSingleton } = await import("react-style-singleton");
    stylesheetSingleton().add("body[data-scroll-locked] { overflow: hidden; }");
    expect(appendChild).toHaveBeenCalledWith(tag);
    expect(tag.appendChild).toHaveBeenCalledWith("body[data-scroll-locked] { overflow: hidden; }");
  });

  it("does not require a DOM during server rendering", async () => {
    await expect(import("./style-nonce")).resolves.toBeDefined();
  });

  it("leaves development without a nonce working", async () => {
    vi.stubGlobal("document", { querySelector: () => null });
    await expect(import("./style-nonce")).resolves.toBeDefined();
    const { getNonce } = await import("get-nonce");
    expect(getNonce()).toBeUndefined();
  });
});
