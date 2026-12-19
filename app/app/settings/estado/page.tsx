import Link from "next/link";
import { getSystemStatus } from "@/lib/dal/system-status";
import { STATUS_LABELS, type StatusTone } from "@/lib/domain/system-status";

const DOTS: Record<StatusTone, string> = { green: "bg-green-600", amber: "bg-amber-500", red: "bg-red-600", gray: "bg-gray-400" };
function linkLabel(id: string): string {
  if (id === "feeds" || id.startsWith("feed-")) return "Ver canales";
  if (id === "conflicts") return "Ver conflictos";
  if (id === "payments") return "Ver cuentas de cobro";
  if (id === "site") return "Ver mi web";
  return "Abrir ajustes";
}
export default async function SystemStatusPage() {
  const rows = await getSystemStatus();
  return <div className="space-y-5">
    <h1 className="text-2xl font-semibold">Estado del sistema</h1>
    <p className="text-sm text-muted-foreground">Revisa qué está listo para recibir reservas y qué necesita atención. Se comprueba al abrir esta página; no se realiza un envío de prueba.</p>
    <ul className="space-y-4">{rows.map((row) => <li key={row.id} className="space-y-3 rounded-xl border p-4">
      <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-semibold">{row.title}</h2>
        <span className="inline-flex items-center gap-2 text-sm"><span aria-hidden="true" className={`h-3 w-3 rounded-full ${DOTS[row.tone]}`} />{row.unavailable ? "No se pudo comprobar" : STATUS_LABELS[row.tone]}</span>
      </div>
      <p className="text-sm">{row.meaning}</p>
      <details className="text-sm"><summary className="min-h-11 cursor-pointer py-3 font-medium">Qué hacer</summary><ol className="list-decimal space-y-2 pl-5">{row.steps.map((step) => <li key={step}>{step}</li>)}</ol></details>
      {row.href && <Link href={row.href} className="inline-flex min-h-11 items-center text-sm underline">{linkLabel(row.id)} →</Link>}
    </li>)}</ul>
  </div>;
}
