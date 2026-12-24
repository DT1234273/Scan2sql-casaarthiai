import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Maximize2,
  RotateCcw,
  RotateCw,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';

interface BillImageViewerProps {
  src: string;
  alt?: string;
  isProcessing?: boolean;
  pageIndex?: number;
  totalPages?: number;
  onPrevPage?: () => void;
  onNextPage?: () => void;
}

const MIN_ZOOM = 0.5;
const MAX_ZOOM = 3;
const ZOOM_STEP = 0.25;

export const BillImageViewer: React.FC<BillImageViewerProps> = ({
  src,
  alt = 'Document page preview',
  isProcessing = false,
  pageIndex = 0,
  totalPages = 1,
  onPrevPage,
  onNextPage,
}) => {
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const dragStartRef = useRef<{ x: number; y: number; panX: number; panY: number } | null>(null);

  // Reset transform cleanly whenever switching bill or page
  useEffect(() => {
    setZoom(1);
    setRotation(0);
    setPan({ x: 0, y: 0 });
  }, [src]);

  const clampZoom = (value: number) =>
    Math.round(Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, value)) * 100) / 100;

  const handleZoomIn = useCallback(() => {
    setZoom((prev) => clampZoom(prev + ZOOM_STEP));
  }, []);

  const handleZoomOut = useCallback(() => {
    setZoom((prev) => {
      const next = clampZoom(prev - ZOOM_STEP);
      if (next <= 1) setPan({ x: 0, y: 0 });
      return next;
    });
  }, []);

  const handleRotate = useCallback(() => {
    setRotation((prev) => (prev + 90) % 360);
  }, []);

  const handleReset = useCallback(() => {
    setZoom(1);
    setRotation(0);
    setPan({ x: 0, y: 0 });
  }, []);

  const isDefaultState = zoom === 1 && rotation === 0 && pan.x === 0 && pan.y === 0;

  // Keyboard controls inside fullscreen modal
  useEffect(() => {
    if (!isFullscreen || typeof window === 'undefined') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsFullscreen(false);
      } else if (e.key === '+' || e.key === '=') {
        handleZoomIn();
      } else if (e.key === '-') {
        handleZoomOut();
      } else if (e.key.toLowerCase() === 'r') {
        handleRotate();
      } else if (e.key === '0') {
        handleReset();
      } else if (e.key === 'ArrowLeft' && totalPages > 1 && pageIndex > 0) {
        onPrevPage?.();
      } else if (e.key === 'ArrowRight' && totalPages > 1 && pageIndex < totalPages - 1) {
        onNextPage?.();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    isFullscreen,
    handleZoomIn,
    handleZoomOut,
    handleRotate,
    handleReset,
    totalPages,
    pageIndex,
    onPrevPage,
    onNextPage,
  ]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (zoom <= 1) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setIsDragging(true);
    dragStartRef.current = { x: e.clientX, y: e.clientY, panX: pan.x, panY: pan.y };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDragging || !dragStartRef.current) return;
    const dx = e.clientX - dragStartRef.current.x;
    const dy = e.clientY - dragStartRef.current.y;
    setPan({ x: dragStartRef.current.panX + dx, y: dragStartRef.current.panY + dy });
  };

  const handlePointerUp = () => {
    setIsDragging(false);
    dragStartRef.current = null;
  };

  const renderToolbar = (inModal: boolean) => (
    <div
      className={`flex flex-wrap items-center justify-between gap-1.5 px-2.5 py-2 rounded-xl border ${
        inModal
          ? 'bg-slate-900/95 border-slate-700 text-slate-100'
          : 'bg-[var(--bg-card)] border-[var(--border-color)] text-[var(--text-main)]'
      }`}
    >
      <div className="flex flex-wrap items-center gap-1">
        <button
          type="button"
          onClick={handleZoomOut}
          disabled={zoom <= MIN_ZOOM}
          title="Zoom Out / छोटा करें"
          aria-label="Zoom Out / छोटा करें"
          className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[11px] font-semibold transition-colors cursor-pointer disabled:opacity-40 ${
            inModal
              ? 'border-slate-700 hover:bg-slate-800 text-slate-100'
              : 'border-[var(--border-color)] bg-[var(--bg-subtle)] hover:border-indigo-500/50'
          }`}
        >
          <ZoomOut className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">Out / छोटा</span>
        </button>

        <span
          aria-live="polite"
          className="px-2 py-1 text-[11px] font-mono tabular-nums font-bold min-w-[46px] text-center"
        >
          {Math.round(zoom * 100)}%
        </span>

        <button
          type="button"
          onClick={handleZoomIn}
          disabled={zoom >= MAX_ZOOM}
          title="Zoom In / बड़ा करें"
          aria-label="Zoom In / बड़ा करें"
          className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[11px] font-semibold transition-colors cursor-pointer disabled:opacity-40 ${
            inModal
              ? 'border-slate-700 hover:bg-slate-800 text-slate-100'
              : 'border-[var(--border-color)] bg-[var(--bg-subtle)] hover:border-indigo-500/50'
          }`}
        >
          <ZoomIn className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">In / बड़ा</span>
        </button>

        <button
          type="button"
          onClick={handleRotate}
          title="Rotate 90° / 90° घुमाएं"
          aria-label="Rotate 90 degrees / 90 डिग्री घुमाएं"
          className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[11px] font-semibold transition-colors cursor-pointer ${
            inModal
              ? 'border-slate-700 hover:bg-slate-800 text-slate-100'
              : 'border-[var(--border-color)] bg-[var(--bg-subtle)] hover:border-indigo-500/50'
          }`}
        >
          <RotateCw className="w-3.5 h-3.5" />
          <span>Rotate / घुमाएं</span>
        </button>

        <button
          type="button"
          onClick={handleReset}
          disabled={isDefaultState}
          title="Reset View / रीसेट करें"
          aria-label="Reset View / रीसेट करें"
          className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[11px] font-semibold transition-colors cursor-pointer disabled:opacity-40 ${
            inModal
              ? 'border-slate-700 hover:bg-slate-800 text-slate-100'
              : 'border-[var(--border-color)] bg-[var(--bg-subtle)] hover:border-indigo-500/50'
          }`}
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>Reset / रीसेट</span>
        </button>
      </div>

      <div className="flex items-center gap-1">
        {inModal && totalPages > 1 && (
          <div className="flex items-center gap-1 mr-1">
            <button
              type="button"
              onClick={onPrevPage}
              disabled={pageIndex <= 0}
              aria-label="Previous Page / पिछला पेज"
              className="px-2 py-1 rounded-lg border border-slate-700 hover:bg-slate-800 disabled:opacity-40 text-[11px] font-semibold cursor-pointer inline-flex items-center gap-0.5"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Prev / पिछला</span>
            </button>
            <span className="text-[11px] font-mono tabular-nums px-1.5">
              {pageIndex + 1} / {totalPages}
            </span>
            <button
              type="button"
              onClick={onNextPage}
              disabled={pageIndex >= totalPages - 1}
              aria-label="Next Page / अगला पेज"
              className="px-2 py-1 rounded-lg border border-slate-700 hover:bg-slate-800 disabled:opacity-40 text-[11px] font-semibold cursor-pointer inline-flex items-center gap-0.5"
            >
              <span className="hidden sm:inline">Next / अगला</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {!inModal ? (
          <button
            type="button"
            onClick={() => setIsFullscreen(true)}
            title="Fullscreen / बड़ी स्क्रीन"
            aria-label="Open Fullscreen Viewer / बड़ी स्क्रीन में देखें"
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap"
          >
            <Maximize2 className="w-3.5 h-3.5" />
            <span>Fullscreen / बड़ी स्क्रीन</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setIsFullscreen(false)}
            title="Close / बंद करें"
            aria-label="Close Fullscreen Viewer / बड़ी स्क्रीन बंद करें"
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap"
          >
            <X className="w-3.5 h-3.5" />
            <span>Close / बंद करें</span>
          </button>
        )}
      </div>
    </div>
  );

  const transformStyle = `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom}) rotate(${rotation}deg)`;

  return (
    <div className="space-y-2.5">
      {renderToolbar(false)}

      <div
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        className={`relative rounded-xl border border-[var(--border-color)] bg-[var(--bg-card)] overflow-hidden flex items-center justify-center min-h-[260px] max-h-[380px] select-none ${
          zoom > 1 ? (isDragging ? 'cursor-grabbing' : 'cursor-grab') : 'cursor-zoom-in'
        }`}
        onClick={() => {
          if (zoom === 1 && !isDragging) setIsFullscreen(true);
        }}
        title={
          zoom > 1
            ? 'Drag to pan / खिसकाने के लिए खींचें'
            : 'Click for fullscreen / बड़ी स्क्रीन के लिए क्लिक करें'
        }
      >
        {isProcessing && (
          <>
            <div className="scan-line-glow-sweep" />
            <div className="laser-scan-line" />
          </>
        )}
        <img
          src={src}
          alt={alt}
          draggable={false}
          style={{ transform: transformStyle }}
          className={`max-h-[360px] w-auto object-contain ${
            isDragging ? '' : 'transition-transform duration-200 ease-out'
          }`}
        />
      </div>

      {rotation !== 0 || zoom > 1 ? (
        <p className="text-[11px] text-[var(--text-muted)] text-center">
          {zoom > 1
            ? 'Drag image to inspect details / विवरण देखने के लिए फोटो खींचें'
            : `Rotated ${rotation}° / ${rotation}° घुमाया गया`}
        </p>
      ) : null}

      {isFullscreen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Fullscreen bill viewer / बड़ी स्क्रीन बिल व्यूअर"
          onClick={() => setIsFullscreen(false)}
          className="fixed inset-0 z-50 bg-slate-950/90 backdrop-blur-xs p-3 sm:p-5 flex flex-col gap-3"
        >
          <div onClick={(e) => e.stopPropagation()}>{renderToolbar(true)}</div>

          <div
            onClick={(e) => e.stopPropagation()}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            className={`relative flex-1 rounded-2xl border border-slate-800 bg-slate-950/70 overflow-hidden flex items-center justify-center select-none ${
              zoom > 1 ? (isDragging ? 'cursor-grabbing' : 'cursor-grab') : 'cursor-default'
            }`}
          >
            <img
              src={src}
              alt={alt}
              draggable={false}
              style={{ transform: transformStyle }}
              className={`max-h-[82vh] max-w-[92vw] object-contain ${
                isDragging ? '' : 'transition-transform duration-200 ease-out'
              }`}
            />
          </div>

          <p className="text-[11px] text-slate-400 text-center">
            Keys: + / - zoom, R rotate, 0 reset, Esc close · ज़ूम के लिए + / -, घुमाने के लिए R, बंद करने के लिए Esc
          </p>
        </div>
      )}
    </div>
  );
};
