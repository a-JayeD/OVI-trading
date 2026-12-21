import { PrintButton } from "./print-button";

/** Minimal chrome for printable documents (A4, browser "Save as PDF"). */
export default function PrintLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-dvh bg-[#e9e6df] py-8 print:bg-white print:py-0">
      <div className="no-print mx-auto mb-4 flex max-w-[210mm] justify-end gap-2 px-2">
        <PrintButton />
      </div>
      <div className="mx-auto max-w-[210mm] bg-white px-[16mm] py-[14mm] text-[#111315] shadow-xl print:max-w-none print:px-0 print:py-0 print:shadow-none">
        {children}
      </div>
      <style>{`@page { size: A4; margin: 14mm 16mm; } html { color-scheme: light; }`}</style>
    </div>
  );
}
