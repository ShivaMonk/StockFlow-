import React, { useEffect, useRef, useState } from 'react';
import { Html5Qrcode } from 'html5-qrcode';
import { Camera, CameraOff, Keyboard, ScanLine, ShieldCheck } from 'lucide-react';

interface CameraBarcodeScannerProps {
  onScan: (barcode: string, source: 'usb_scanner' | 'camera' | 'manual') => void;
  preventDuplicatesMs?: number;
  placeholder?: string;
}

export const CameraBarcodeScanner: React.FC<CameraBarcodeScannerProps> = ({
  onScan,
  preventDuplicatesMs = 3000,
  placeholder = 'Focus here for USB scanner or type SKU / barcode and press Enter...',
}) => {
  const [manualValue, setManualValue] = useState('');
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [duplicateNotice, setDuplicateNotice] = useState<string | null>(null);
  const [preventDuplicates, setPreventDuplicates] = useState(true);

  const scannerRef = useRef<Html5Qrcode | null>(null);
  const lastScanRef = useRef<{ code: string; at: number }>({ code: '', at: 0 });
  const keystrokeTimesRef = useRef<number[]>([]);
  const regionIdRef = useRef(`sf_cam_${Math.random().toString(36).slice(2, 9)}`);

  const handleDetected = (raw: string, source: 'usb_scanner' | 'camera' | 'manual') => {
    const code = raw.trim();
    if (!code) return;
    const now = Date.now();
    if (
      preventDuplicates &&
      lastScanRef.current.code === code &&
      now - lastScanRef.current.at < preventDuplicatesMs
    ) {
      setDuplicateNotice(`Duplicate scan blocked for "${code}" (cooldown ${preventDuplicatesMs / 1000}s).`);
      window.setTimeout(() => setDuplicateNotice(null), 2500);
      return;
    }
    lastScanRef.current = { code, at: now };
    setDuplicateNotice(null);
    onScan(code, source);
  };

  const stopCamera = async () => {
    if (scannerRef.current) {
      try {
        if (scannerRef.current.isScanning) {
          await scannerRef.current.stop();
        }
        scannerRef.current.clear();
      } catch {
        // Ignore teardown warnings
      }
      scannerRef.current = null;
    }
    setCameraActive(false);
  };

  const startCamera = async () => {
    setCameraError(null);
    try {
      setCameraActive(true);
      await new Promise((r) => window.setTimeout(r, 80));
      const html5Qr = new Html5Qrcode(regionIdRef.current);
      scannerRef.current = html5Qr;
      await html5Qr.start(
        { facingMode: 'environment' },
        { fps: 10, qrbox: { width: 250, height: 120 } },
        (decodedText) => {
          handleDetected(decodedText, 'camera');
        },
        () => {
          // Ignore non-match frames
        }
      );
    } catch (err) {
      setCameraError(
        err instanceof Error
          ? err.message
          : 'Unable to access camera. Check browser camera permissions or use a USB scanner.'
      );
      setCameraActive(false);
    }
  };

  useEffect(() => {
    return () => {
      void stopCamera();
    };
  }, []);

  const handleSubmitManual = (e: React.FormEvent) => {
    e.preventDefault();
    const times = keystrokeTimesRef.current;
    // Detect rapid USB keyboard-wedge input (< 50ms avg inter-key interval across >= 5 chars)
    let source: 'usb_scanner' | 'manual' = 'manual';
    if (times.length >= 5) {
      const avgDelta = (times[times.length - 1] - times[0]) / (times.length - 1);
      if (avgDelta < 55) source = 'usb_scanner';
    }
    keystrokeTimesRef.current = [];
    handleDetected(manualValue, source);
    setManualValue('');
  };

  return (
    <div className="space-y-3">
      <form onSubmit={handleSubmitManual} className="flex flex-col sm:flex-row gap-2">
        <div className="relative flex-1">
          <ScanLine className="w-4 h-4 text-emerald-700 dark:text-emerald-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={manualValue}
            onChange={(e) => {
              keystrokeTimesRef.current.push(Date.now());
              if (keystrokeTimesRef.current.length > 30) keystrokeTimesRef.current.shift();
              setManualValue(e.target.value);
            }}
            placeholder={placeholder}
            className="w-full pl-9 pr-3 py-2.5 text-sm font-mono bg-white dark:bg-[#0B1220] border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600"
          />
        </div>
        <button
          type="submit"
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-[#065F46] hover:bg-[#047857] rounded-lg transition-colors whitespace-nowrap shrink-0"
        >
          <Keyboard className="w-4 h-4" />
          Submit Scan
        </button>
        <button
          type="button"
          onClick={() => (cameraActive ? void stopCamera() : void startCamera())}
          className={`inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
            cameraActive
              ? 'bg-red-50 text-red-700 border-red-200 hover:bg-red-100 dark:bg-red-950/40 dark:text-red-300 dark:border-red-800'
              : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50 dark:bg-slate-900 dark:text-slate-200 dark:border-slate-700'
          }`}
        >
          {cameraActive ? <CameraOff className="w-4 h-4" /> : <Camera className="w-4 h-4" />}
          {cameraActive ? 'Stop Camera' : 'Camera Scan'}
        </button>
      </form>

      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
        <label className="inline-flex items-center gap-2 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={preventDuplicates}
            onChange={(e) => setPreventDuplicates(e.target.checked)}
            className="rounded border-slate-300 text-emerald-700 focus:ring-emerald-600"
          />
          <ShieldCheck className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
          <span>Prevent accidental duplicate scans ({preventDuplicatesMs / 1000}s guard)</span>
        </label>
        <span>USB HID keyboard wedge & mobile camera ready</span>
      </div>

      {duplicateNotice && (
        <div className="text-xs text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-lg px-3 py-2">
          {duplicateNotice}
        </div>
      )}

      {cameraError && (
        <div className="text-xs text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 rounded-lg px-3 py-2">
          {cameraError}
        </div>
      )}

      {cameraActive && (
        <div className="rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-950 max-w-md">
          <div id={regionIdRef.current} className="w-full" />
        </div>
      )}
    </div>
  );
};
