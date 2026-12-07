import React, { useEffect, useRef } from 'react';
import JsBarcode from 'jsbarcode';
import { Printer, X } from 'lucide-react';

interface BarcodeSvgProps {
  value: string;
  height?: number;
  width?: number;
  fontSize?: number;
  displayValue?: boolean;
}

export const BarcodeSvg: React.FC<BarcodeSvgProps> = ({
  value,
  height = 42,
  width = 1.5,
  fontSize = 11,
  displayValue = true,
}) => {
  const svgRef = useRef<SVGSVGElement | null>(null);

  useEffect(() => {
    if (!svgRef.current || !value) return;
    try {
      JsBarcode(svgRef.current, value, {
        format: 'CODE128',
        lineColor: '#0F172A',
        background: '#FFFFFF',
        width,
        height,
        fontSize,
        displayValue,
        margin: 6,
      });
    } catch {
      // Invalid characters fallback handled gracefully
    }
  }, [value, height, width, fontSize, displayValue]);

  return (
    <div className="inline-block bg-white rounded border border-slate-200 p-1">
      <svg ref={svgRef} aria-label={`Barcode ${value}`} />
    </div>
  );
};

export interface PrintableLabelItem {
  code: string;
  title: string;
  subtitle?: string;
}

export const LabelPrintModal: React.FC<{
  items: PrintableLabelItem[];
  onClose: () => void;
}> = ({ items, onClose }) => {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
      <div className="bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800 rounded-xl max-w-3xl w-full max-h-[85vh] flex flex-col overflow-hidden">
        <div className="no-print flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-white">
              Printable Barcode Labels ({items.length})
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Code 128 thermal & A4 sheet compatible · Global Waves Limited
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-[#065F46] hover:bg-[#047857] rounded-lg transition-colors whitespace-nowrap"
            >
              <Printer className="w-4 h-4" />
              Print Labels
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-2 text-slate-500 hover:text-slate-900 dark:hover:text-white rounded-lg"
              aria-label="Close print preview"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-6 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-4 bg-slate-50 dark:bg-[#0B1220]">
          {items.map((item, idx) => (
            <div
              key={`${item.code}-${idx}`}
              className="bg-white border border-slate-300 rounded-lg p-4 flex flex-col items-center text-center gap-1.5"
            >
              <div className="text-xs font-semibold text-slate-900 line-clamp-1">{item.title}</div>
              {item.subtitle && (
                <div className="text-[11px] font-mono text-slate-500">{item.subtitle}</div>
              )}
              <BarcodeSvg value={item.code} height={46} width={1.6} />
              <div className="text-[10px] text-slate-400">Global Waves Limited · NZ</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
