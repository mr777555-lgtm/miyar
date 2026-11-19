"use client";

import { useState } from "react";
import { DocumentSheet, type DocumentSheetData } from "./DocumentSheet";

/** شريط طباعة موحّد لكل المستندات (عرض سعر / أمر بيع / فاتورة) */
export function DocumentPrintView({
  data,
  title = "طباعة المستند",
  variant: initialVariant = "a4",
}: {
  data: DocumentSheetData;
  title?: string;
  variant?: "a4" | "thermal";
}) {
  const [variant, setVariant] = useState<"a4" | "thermal">(initialVariant);

  return (
    <div className="space-y-5">
      <div className="no-print flex flex-wrap items-center justify-between gap-3 border border-ink-900/15 bg-paper-50 p-3 shadow-hairline">
        <div className="flex items-center gap-3">
          <span className="text-sm font-bold text-ink-700">مقاس الورق</span>
          <div className="flex rounded-sm bg-ink-100 p-1">
            {(["a4", "thermal"] as const).map((v) => (
              <button
                key={v}
                onClick={() => setVariant(v)}
                className={`rounded-sm px-4 py-2 text-sm font-bold transition ${
                  variant === v ? "bg-ink-900 text-paper-50" : "text-ink-500 hover:text-ink-800"
                }`}
              >
                {v === "a4" ? "A4" : "حراري 80mm"}
              </button>
            ))}
          </div>
        </div>
        <button onClick={() => window.print()} className="btn-primary flex items-center gap-2">
          <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M6 9V2h12v7M6 18H4a2 2 0 01-2-2v-5a2 2 0 012-2h16a2 2 0 012 2v5a2 2 0 01-2 2h-2M6 14h12v8H6v-8z" />
          </svg>
          {title}
        </button>
      </div>

      <div className="document-preview border border-ink-900/10 bg-paper-grid bg-grid p-4 sm:p-8">
        <DocumentSheet data={data} variant={variant} />
      </div>
    </div>
  );
}
