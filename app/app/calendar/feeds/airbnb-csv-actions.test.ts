import { beforeEach, describe, expect, it, vi } from "vitest";
import { redirect } from "next/navigation";
const { owner, run } = vi.hoisted(() => ({ owner: vi.fn(), run: vi.fn() }));
vi.mock("@/lib/dal/airbnb-csv", () => ({ AIRBNB_IMPORT_ERROR: "No se pudo importar.", requireAirbnbImportOwner: owner, importAirbnbDetails: run }));
import { airbnbCsvAction } from "./airbnb-csv-actions";
const ORG = "22222222-2222-4222-8222-222222222222";
const text = "Tipo,Estado de la reservación,Código de confirmación,Huésped,Contacto,Adultos,Niños,Fecha de inicio,Fecha de finalización\nReservación,Confirmada,HMTEST1234,Persona Sintética,+51 999 000 000,2,1,12/20/2026,12/23/2026";
function form(contents: string | Uint8Array = text, name = "synthetic.csv", mode = "preview") {
  const data = new FormData(); data.set("orgId", ORG); data.set("mode", mode);
  // Copy into an ArrayBuffer-backed Uint8Array for the browser Blob type.
  data.set("file", new File([typeof contents === "string" ? contents : new Uint8Array(contents)], name)); return data;
}
beforeEach(() => { vi.clearAllMocks(); owner.mockResolvedValue({ id: ORG }); run.mockResolvedValue([]); });
describe("airbnbCsvAction", () => {
  it("previews without writes and confirms by reparsing the file", async () => {
    expect(await airbnbCsvAction(form())).toEqual({ rows: [], applied: false });
    expect(run).toHaveBeenLastCalledWith([expect.objectContaining({ status: "valid", guest: expect.objectContaining({ name: "Persona Sintética", party: 3 }) })], ORG, false);
    expect(await airbnbCsvAction(form(text, "synthetic.csv", "apply"))).toEqual({ rows: [], applied: true });
    expect(run).toHaveBeenLastCalledWith(expect.any(Array), ORG, true);
  });
  it("rejects untrusted mode and organization", async () => {
    const data = form(); data.set("orgId", "bad");
    expect(await airbnbCsvAction(data)).toHaveProperty("error");
    expect(await airbnbCsvAction(form(text, "synthetic.csv", "invalid"))).toHaveProperty("error");
    expect(owner).not.toHaveBeenCalled(); expect(run).not.toHaveBeenCalled();
  });
  it("authorizes before examining the file and hides internal errors", async () => {
    owner.mockRejectedValue(new Error("private database message"));
    expect(await airbnbCsvAction(form("bad csv"))).toEqual({ error: "No se pudo importar." });
    expect(run).not.toHaveBeenCalled();
  });
  it("preserves the session redirect instead of turning it into an import error", async () => {
    owner.mockImplementationOnce(async () => redirect("/login"));
    await expect(airbnbCsvAction(form())).rejects.toMatchObject({ digest: expect.stringContaining("NEXT_REDIRECT") });
    expect(run).not.toHaveBeenCalled();
  });
  it("returns actionable safe parser errors", async () => {
    expect((await airbnbCsvAction(form("Tipo\nPayout"))).error).toContain("Código de confirmación");
    expect(run).not.toHaveBeenCalled();
  });
  it("rejects absent, empty, oversized, wrong-extension and invalid UTF-8 files", async () => {
    const absent = form(); absent.delete("file");
    for (const data of [absent, form(""), form("x".repeat(1024 * 1024 + 1)), form(text, "file.txt"), form(new Uint8Array([0xc3, 0x28]))]) {
      expect(await airbnbCsvAction(data)).toHaveProperty("error");
    }
    expect(run).not.toHaveBeenCalled();
  });
});
