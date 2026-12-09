import { prisma } from "@/lib/prisma";
import { PageHeader } from "@/components/ui/PageHeader";
import { Card, CardBody, CardHeader } from "@/components/ui/Card";
import { SaleForm } from "@/components/sales/SaleForm";

export const metadata = { title: "Record sale" };
export const dynamic = "force-dynamic";

export default async function NewSalePage() {
  const clients = await prisma.client.findMany({
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Record sale"
        description="Each line is paid in full by default. Use “Not fully paid” to record a partial payment."
      />
      <Card>
        <CardHeader title="Sale entry" subtitle="Lines, amounts and payments" />
        <CardBody>
          <SaleForm clients={clients} />
        </CardBody>
      </Card>
    </div>
  );
}
