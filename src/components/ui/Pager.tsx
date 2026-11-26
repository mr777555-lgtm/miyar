"use client";

/** تنقّل بسيط للقوائم المحدودة — لا يُظهر شيئاً عندما تكون الصفحة واحدة. */
export function Pager({
  page,
  totalPages,
  onChange,
}: {
  page: number;
  totalPages: number;
  onChange: (page: number) => void;
}) {
  if (totalPages <= 1) return null;
  return (
    <div className="flex items-center justify-between gap-3 border-t p-3 text-sm text-slate-500">
      <span className="font-mono" dir="ltr">صفحة {page} / {totalPages}</span>
      <div className="flex gap-2">
        <button type="button" className="btn-soft" disabled={page <= 1} onClick={() => onChange(page - 1)}>السابق</button>
        <button type="button" className="btn-soft" disabled={page >= totalPages} onClick={() => onChange(page + 1)}>التالي</button>
      </div>
    </div>
  );
}
