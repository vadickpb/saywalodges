import Link from "next/link";
import { getSystemStatus } from "@/lib/dal/system-status";
import { redStatusCount } from "@/lib/domain/system-status";

export async function SystemStatusBanner() {
  const count = redStatusCount(await getSystemStatus());
  if (!count) return null;
  return <Link href="/app/settings/estado" className="flex min-h-11 items-center rounded-lg border border-red-300 bg-red-50 p-3 text-sm font-medium text-red-900">Hay {count} {count === 1 ? "cosa" : "cosas"} por configurar → Ver estado</Link>;
}
