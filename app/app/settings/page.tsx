import { isActiveOrgOwner, listPaymentAccounts } from "@/lib/dal/payment-accounts";
import { getExclusiveOccupancy } from "@/lib/dal/exclusive-occupancy";
import { exclusiveOccupancyDictionary } from "@/dictionaries/exclusive-occupancy";
import { ExclusiveOccupancy } from "@/components/dashboard/exclusive-occupancy";
import { PaymentAccounts } from "@/components/dashboard/payment-accounts";
import { SettingsHub } from "@/components/dashboard/settings-hub";
import { disabledNavHrefs } from "@/lib/modules";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export default async function SettingsPage() {
  // Payment accounts decide where customers send their money: owner only (the database enforces it as well).
  if (!(await isActiveOrgOwner())) {
    return (
      <div className="space-y-6">
        <SettingsHub hiddenHrefs={disabledNavHrefs()} isOwner={false} />
        <Card>
          <CardHeader><CardTitle>Cuentas de cobro</CardTitle></CardHeader>
          <CardContent>
            <p className="text-sm text-muted-foreground">Solo el dueño puede gestionar las cuentas de cobro. Pídele que lo haga o que cambie tu rol.</p>
          </CardContent>
        </Card>
      </div>
    );
  }
  const [accounts, exclusive] = await Promise.all([listPaymentAccounts(), getExclusiveOccupancy()]);
  return (
    <div className="space-y-6">
      <SettingsHub hiddenHrefs={disabledNavHrefs()} isOwner={true} />
      <section id="exclusive-occupancy" className="scroll-mt-6"><ExclusiveOccupancy enabled={exclusive} text={exclusiveOccupancyDictionary.es} lang="es" /></section>
      <section id="payment-accounts" className="scroll-mt-6"><PaymentAccounts accounts={accounts} /></section>
    </div>
  );
}
