"use client";

import { useState } from "react";
import { QuotationSheet, type QuotationSheetData } from "./QuotationSheet";

/** شريط طباعة عرض السعر: قالب A4 المُعاد تصميمه أو نسخة حرارية 80mm. */
export function QuotationPrintView({ data }: { data: QuotationSheetData }) {
  const [variant, setVariant] = useState<"a4" | "thermal">("a4");

  return (
    <div className="space-y-5">
      <div className="no-print flex flex-wrap items-center justify-between gap-3 border border-ink-900/15 bg-paper-50 p-3 shadow-hairline">
        <div className="flex items-center gap-3">
          <span className="text-sm font-bold text-ink-700">مقاس الورق</span>
          <div className="flex rounded-sm bg-ink-100 p-1">
            {(["a4", "thermal"] as const).map((value) => (
              <button
                key={value}
                onClick={() => setVariant(value)}
                className={`rounded-sm px-4 py-2 text-sm font-bold transition ${
                  variant === value ? "bg-ink-900 text-paper-50" : "text-ink-500 hover:text-ink-800"
                }`}
              >
                {value === "a4" ? "A4" : "حراري 80mm"}
              </button>
            ))}
          </div>
        </div>
        <button onClick={() => window.print()} className="btn-primary flex items-center gap-2">
          <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M6 9V2h12v7M6 18H4a2 2 0 01-2-2v-5a2 2 0 012-2h16a2 2 0 012 2v5a2 2 0 01-2 2h-2M6 14h12v8H6v-8z" />
          </svg>
          طباعة عرض السعر
        </button>
      </div>

      <div className="document-preview border border-ink-900/10 bg-paper-grid bg-grid p-4 sm:p-8">
        <QuotationSheet data={data} variant={variant} />
      </div>
    </div>
  );
}
