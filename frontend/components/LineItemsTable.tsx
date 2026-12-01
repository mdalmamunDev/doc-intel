import { LineItem } from "@/lib/types";

export function LineItemsTable({ items }: { items: LineItem[] }) {
  if (items.length === 0) {
    return <p className="text-sm text-slate-500">No line items were extracted.</p>;
  }

  return (
    <table className="w-full text-left text-sm">
      <thead>
        <tr className="border-b border-slate-200 text-slate-500">
          <th className="py-1.5 pr-2 font-medium">Description</th>
          <th className="py-1.5 pr-2 font-medium">Qty</th>
          <th className="py-1.5 pr-2 font-medium">Unit price</th>
          <th className="py-1.5 pr-2 font-medium">Line total</th>
        </tr>
      </thead>
      <tbody>
        {items.map((item) => (
          <tr key={item.id} className="border-b border-slate-100">
            <td className="py-1.5 pr-2">{item.description ?? <em className="text-slate-400">unknown</em>}</td>
            <td className="py-1.5 pr-2">{item.quantity ?? "—"}</td>
            <td className="py-1.5 pr-2">{item.unitPrice ?? "—"}</td>
            <td className="py-1.5 pr-2">{item.lineTotal ?? "—"}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
