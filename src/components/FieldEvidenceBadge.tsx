import React, { useEffect, useRef, useState } from 'react';
import {
  FIELD_LOW_CONFIDENCE_THRESHOLD,
  formatBoundingBoxLabel,
  formatConfidenceLabel,
  formatSourceLayerLabel,
  formatVerificationLabel,
  type FieldEvidenceRecord,
} from '../fieldEvidence';

interface FieldEvidenceBadgeProps {
  fieldLabel: string;
  evidence?: FieldEvidenceRecord;
  align?: 'left' | 'right';
}

function getCompactChipMeta(evidence?: FieldEvidenceRecord): {
  shortLabel: string;
  toneClass: string;
  isLowScore: boolean;
} {
  if (!evidence) {
    return {
      shortLabel: 'No src',
      toneClass: 'bg-[var(--bg-subtle)] text-[var(--text-muted)] border-[var(--border-color)]',
      isLowScore: false,
    };
  }

  const isLowScore =
    !evidence.userEdited &&
    evidence.confidenceSource !== 'unavailable' &&
    typeof evidence.confidenceValue === 'number' &&
    evidence.confidenceValue < FIELD_LOW_CONFIDENCE_THRESHOLD;

  if (evidence.userEdited || evidence.sourceLayer === 'manual_edit') {
    return {
      shortLabel: 'Edited',
      toneClass: 'bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border-indigo-500/30',
      isLowScore: false,
    };
  }

  if (isLowScore) {
    return {
      shortLabel:
        evidence.sourceLayer === 'tesseract_ocr'
          ? 'OCR !'
          : evidence.sourceLayer === 'gemini_vision'
          ? 'AI !'
          : 'Check',
      toneClass: 'bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/30',
      isLowScore: true,
    };
  }

  switch (evidence.sourceLayer) {
    case 'pdf_text_layer':
      return {
        shortLabel: evidence.pageNumber ? `PDF p.${evidence.pageNumber}` : 'PDF',
        toneClass: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/25',
        isLowScore: false,
      };
    case 'gemini_vision':
      return {
        shortLabel: evidence.pageNumber ? `AI p.${evidence.pageNumber}` : 'AI',
        toneClass: 'bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border-indigo-500/25',
        isLowScore: false,
      };
    case 'tesseract_ocr':
      return {
        shortLabel: evidence.pageNumber ? `OCR p.${evidence.pageNumber}` : 'OCR',
        toneClass: 'bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/25',
        isLowScore: false,
      };
    case 'fallback_parser':
      return {
        shortLabel: 'Rule',
        toneClass: 'bg-[var(--bg-subtle)] text-[var(--text-main)] border-[var(--border-color)]',
        isLowScore: false,
      };
    default:
      return {
        shortLabel: 'Src?',
        toneClass: 'bg-[var(--bg-subtle)] text-[var(--text-muted)] border-[var(--border-color)]',
        isLowScore: false,
      };
  }
}

export const FieldEvidenceBadge: React.FC<FieldEvidenceBadgeProps> = ({
  fieldLabel,
  evidence,
  align = 'right',
}) => {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  if (!evidence) return null;

  const chip = getCompactChipMeta(evidence);

  return (
    <div ref={containerRef} className="relative inline-flex items-center">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        aria-label={`Inspect extraction evidence for ${fieldLabel}`}
        title={`View source & evidence for ${fieldLabel}`}
        className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[9px] font-bold uppercase tracking-wide leading-none cursor-pointer transition-opacity hover:opacity-90 ${chip.toneClass}`}
      >
        <span>{chip.shortLabel}</span>
      </button>

      {open && (
        <div
          role="dialog"
          aria-label={`${fieldLabel} extraction evidence`}
          className={`absolute z-50 top-full mt-1.5 w-72 sm:w-80 rounded-xl border border-[var(--border-color)] bg-[var(--bg-card)] shadow-xl p-3 text-[11px] text-[var(--text-main)] space-y-2 ${
            align === 'right' ? 'right-0' : 'left-0'
          }`}
        >
          <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-[var(--border-color)]">
            <span className="font-bold text-[11px] truncate">{fieldLabel} — Provenance</span>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="text-[10px] font-semibold text-[var(--text-muted)] hover:text-[var(--text-main)] px-1 cursor-pointer"
            >
              Close
            </button>
          </div>

          <div className="space-y-1.5 text-[11px] leading-snug">
            <div className="flex items-start justify-between gap-2">
              <span className="text-[var(--text-muted)] shrink-0">Source</span>
              <span className="font-semibold text-right">
                {formatSourceLayerLabel(evidence.sourceLayer)}
              </span>
            </div>

            {evidence.userEdited && (
              <div className="rounded-lg border border-indigo-500/25 bg-indigo-500/5 px-2 py-1.5 space-y-0.5">
                <div className="font-bold text-indigo-600 dark:text-indigo-400">
                  Manually corrected
                </div>
                {evidence.originalExtractedValue !== undefined && (
                  <div className="text-[10px] text-[var(--text-muted)] break-all">
                    Original extracted value:{' '}
                    <span className="font-mono text-[var(--text-main)]">
                      {evidence.originalExtractedValue}
                    </span>
                  </div>
                )}
                {evidence.originalSourceLayer && (
                  <div className="text-[10px] text-[var(--text-muted)]">
                    Original source: {formatSourceLayerLabel(evidence.originalSourceLayer)}
                  </div>
                )}
              </div>
            )}

            <div className="flex items-start justify-between gap-2">
              <span className="text-[var(--text-muted)] shrink-0">Verification</span>
              <span className="font-medium text-right">
                {formatVerificationLabel(evidence.evidenceVerification)}
              </span>
            </div>

            <div className="flex items-start justify-between gap-2">
              <span className="text-[var(--text-muted)] shrink-0">Confidence</span>
              <span className="font-medium text-right">
                {formatConfidenceLabel(evidence)}
              </span>
            </div>

            {typeof evidence.pageNumber === 'number' && (
              <div className="flex items-start justify-between gap-2">
                <span className="text-[var(--text-muted)] shrink-0">Page</span>
                <span className="font-mono font-semibold">Page {evidence.pageNumber}</span>
              </div>
            )}

            {evidence.boundingBox && (
              <div className="space-y-0.5">
                <span className="block text-[var(--text-muted)]">Location</span>
                <div className="font-mono text-[10px] bg-[var(--bg-subtle)] border border-[var(--border-color)] rounded px-2 py-1 break-all">
                  {formatBoundingBoxLabel(evidence.boundingBox)}
                </div>
              </div>
            )}

            <div className="space-y-0.5">
              <span className="block text-[var(--text-muted)]">Supporting text</span>
              {evidence.evidenceSnippet ? (
                <div className="font-mono text-[10px] bg-[var(--bg-subtle)] border border-[var(--border-color)] rounded px-2 py-1.5 break-words whitespace-pre-wrap">
                  {evidence.evidenceSnippet}
                </div>
              ) : (
                <div className="text-[10px] italic text-[var(--text-muted)]">
                  Evidence unavailable
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
