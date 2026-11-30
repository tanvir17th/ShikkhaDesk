import { InvoiceView } from "./invoice-view";

export default async function Page({ params }: { params: Promise<{ invoiceId: string }> }) {
  return <InvoiceView invoiceId={(await params).invoiceId} />;
}
