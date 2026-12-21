"use client";

import { Printer } from "lucide-react";

export function PrintButton() {
  return (
    <button onClick={() => window.print()} className="inline-flex h-10 items-center gap-2 rounded-lg bg-[#111315] px-4 text-sm font-semibold text-white">
      <Printer className="h-4 w-4" /> Print / Save as PDF
    </button>
  );
}
