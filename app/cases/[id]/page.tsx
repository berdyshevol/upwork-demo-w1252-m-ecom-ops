import { notFound } from "next/navigation";
import { CaseView } from "@/components/CaseView";
import { investigate } from "@/lib/agent";
import { ALL_CASES, QUEUE, caseById } from "@/lib/data";

export function generateStaticParams() {
  return ALL_CASES.map((c) => ({ id: c.id }));
}

export const dynamicParams = false;

export default async function CasePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const c = caseById(id);
  if (!c) notFound();
  return <CaseView c={c} r={investigate(c)} inQueue={QUEUE.some((q) => q.id === c.id)} />;
}
