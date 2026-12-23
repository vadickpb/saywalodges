/** Header-only routing hint. Each server action still validates the complete CSV. */
export function detectImportFileKind(firstLine: string): "airbnb" | "movements" | "unknown" {
  const headers = new Set(firstLine.split(/[\r\n]/, 1)[0].replace(/^\uFEFF/, "").split(/[,;\t]/).map((h) =>
    h.replace(/^\s*"|"\s*$/g, "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim()));
  if (headers.has("codigo de confirmacion") || headers.has("confirmation code")) return "airbnb";
  if (headers.has("fecha") && headers.has("tipo") && headers.has("monto")) return "movements";
  return "unknown";
}
