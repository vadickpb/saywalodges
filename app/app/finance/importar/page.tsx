import Link from "next/link";
import { notFound } from "next/navigation";
import { listImportUnits } from "@/lib/dal/finance-airbnb-import";
import { getFinanceContext } from "../_lib/context";
import { AirbnbImportForm } from "./import-form";

export default async function AirbnbImportPage() {
  const ctx = await getFinanceContext();
  if (!ctx || !ctx.isOwner) notFound();
  const units = await listImportUnits(ctx.supabase, ctx.orgId);

  return (
    <div className="flex max-w-5xl flex-col gap-5">
      <Link href="/app/finance" className="text-sm underline">← Volver a Finanzas</Link>
      <h1 className="text-xl font-semibold">Importar de Airbnb</h1>
      <p className="text-sm text-muted-foreground">
        Descarga un CSV en Airbnb → Ganancias → Pendientes o Pagados → Descargar CSV.
        Pendientes completa el calendario; Pagados también registra lo depositado en Dinero.
        Puedes volver a importar un archivo para corregir ingresos sin duplicarlos.
        {" "}Si subes dos veces el mismo archivo no se duplica nada.
      </p>
      <AirbnbImportForm units={units} orgId={ctx.orgId} />
      <Link href="/app/finance/importar-movimientos" className="text-sm underline">Importar ingresos y gastos →</Link>
    </div>
  );
}
