import { getToday } from "@/lib/dal/today";
import { TodayDashboard } from "@/components/dashboard/today/today-dashboard";

export default async function AppPage() {
  const data = await getToday();
  if (!data) return <p className="text-sm text-muted-foreground">No hay una organización activa.</p>;
  return <TodayDashboard data={data} />;
}
