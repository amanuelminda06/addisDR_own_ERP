import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth";
import { getSalesOverview } from "@/lib/sales";
import { formatCurrency } from "@/lib/currency";
import { PageHeader } from "@/components/ui/PageHeader";
import { Card, CardBody, CardHeader } from "@/components/ui/Card";
import { buttonClasses } from "@/components/ui/Button";
import { UnpaidSalesList } from "@/components/sales/UnpaidSalesList";

export const metadata = { title: "Sales" };
export const dynamic = "force-dynamic";

export default async function SalesPage() {
  await requireUser();
  const { totalUnpaid, patientCount, lines } = await getSalesOverview(prisma);

  return (
    <div className="space-y-6">
      <PageHeader title="Sales" description="Record sales and settle outstanding balances." />
      <div className="flex gap-2">
        <a href="/sales/new" className={buttonClasses("primary", "sm")}>
          Record sale
        </a>
      </div>
      <Card>
        <CardHeader
          title="Unpaid balances"
          subtitle={`${patientCount} patient(s) owe a total of ${formatCurrency(totalUnpaid)}`}
        />
        <CardBody>
          <UnpaidSalesList
            lines={lines as unknown as Parameters<typeof UnpaidSalesList>[0]["lines"]}
            totalUnpaid={totalUnpaid}
            patientCount={patientCount}
          />
        </CardBody>
      </Card>
    </div>
  );
}
