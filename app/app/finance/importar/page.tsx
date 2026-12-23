import Link from "next/link";
import { notFound } from "next/navigation";
import { listImportUnits } from "@/lib/dal/finance-airbnb-import";
import { getFinanceContext } from "../_lib/context";
import { ImportFilePicker } from "./file-picker";
import { FINANCE_CSV_TEMPLATE } from "@/lib/domain/finance-csv-import";

export default async function AirbnbImportPage() {
  const ctx = await getFinanceContext();
  if (!ctx || !ctx.isOwner) notFound();
  const units = await listImportUnits(ctx.supabase, ctx.orgId);

  return (
    <div className="flex max-w-5xl flex-col gap-5">
      <Link href="/app/finance" className="text-sm underline">← Volver a Finanzas</Link>
      <h1 className="text-xl font-semibold">Importar</h1>
      <p className="text-sm text-muted-foreground">
        Descarga un CSV en Airbnb → Ganancias → Pendientes o Pagados → Descargar CSV.
        Pendientes = por cobrar, no es ingreso; Pagados = ingreso depositado.
        Puedes volver a importar un archivo para corregir ingresos sin duplicarlos.
        {" "}Si subes dos veces el mismo archivo no se duplica nada.
      </p>
      <ImportFilePicker units={units} orgId={ctx.orgId} template={FINANCE_CSV_TEMPLATE} />
      <Link href="/app/finance/importar-movimientos" className="text-sm underline">Usar la plantilla de ingresos y gastos</Link>
    </div>
  );
}
