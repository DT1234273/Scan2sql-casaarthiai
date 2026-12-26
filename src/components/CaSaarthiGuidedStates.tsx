import React, { useEffect, useState } from 'react';
import { Check, FileCheck2, ScanLine, Upload } from 'lucide-react';

export type GuidedWorkflowStage = 'upload' | 'scanning' | 'review' | 'ready';

interface GuidedUploadToReviewRailProps {
  stage: GuidedWorkflowStage;
  hindi?: boolean;
  compact?: boolean;
  className?: string;
  onStepClick?: (step: 'upload' | 'scanning' | 'review') => void;
}

/**
 * Lightweight 3-step Upload -> Scan -> Review & Export rail with subtle animated progress connector.
 * Uses pure CSS transform/opacity transitions (compositor-only) and respects prefers-reduced-motion.
 */
export const GuidedUploadToReviewRail: React.FC<GuidedUploadToReviewRailProps> = ({
  stage,
  hindi = false,
  compact = false,
  className = '',
  onStepClick,
}) => {
  const stepIndex =
    stage === 'upload' ? 0 : stage === 'scanning' ? 1 : stage === 'review' ? 2 : 3;

  const steps: Array<{
    id: 'upload' | 'scanning' | 'review';
    num: string;
    label: string;
    hint: string;
    icon: React.ReactNode;
  }> = hindi
    ? [
        {
          id: 'upload',
          num: '01',
          label: 'बिल अपलोड करें',
          hint: 'PDF / फोटो',
          icon: <Upload className="w-3.5 h-3.5" />,
        },
        {
          id: 'scanning',
          num: '02',
          label: 'OCR व GSTIN जांच',
          hint: 'Mod-36 सत्यापन',
          icon: <ScanLine className="w-3.5 h-3.5" />,
        },
        {
          id: 'review',
          num: '03',
          label: 'रिव्यू व एक्सपोर्ट',
          hint: 'Tally XML / Excel',
          icon: <FileCheck2 className="w-3.5 h-3.5" />,
        },
      ]
    : [
        {
          id: 'upload',
          num: '01',
          label: 'Upload Bill',
          hint: 'PDF or photo',
          icon: <Upload className="w-3.5 h-3.5" />,
        },
        {
          id: 'scanning',
          num: '02',
          label: 'Scan & Audit',
          hint: 'GSTIN Mod-36',
          icon: <ScanLine className="w-3.5 h-3.5" />,
        },
        {
          id: 'review',
          num: '03',
          label: 'Review & Export',
          hint: 'Tally XML / XLSX',
          icon: <FileCheck2 className="w-3.5 h-3.5" />,
        },
      ];

  const connector1Filled = stepIndex >= 1;
  const connector2Filled = stepIndex >= 2;

  return (
    <div
      className={`rounded-xl border border-[var(--border-color)] bg-[var(--bg-subtle)]/75 ${
        compact ? 'px-3 py-2.5' : 'px-3.5 py-3 sm:px-4'
      } ${className}`}
    >
      <div className="flex items-center justify-between gap-1.5 sm:gap-2.5">
        {steps.map((step, idx) => {
          const isCompleted = stepIndex > idx || stage === 'ready';
          const isActive = stepIndex === idx && stage !== 'ready';
          const clickable = Boolean(onStepClick);

          const nodeClasses = isCompleted
            ? 'bg-emerald-600 text-white border-emerald-500'
            : isActive
            ? 'bg-indigo-600 text-white border-indigo-500 shadow-sm shadow-indigo-500/25'
            : 'bg-[var(--bg-card)] text-[var(--text-muted)] border-[var(--border-color)]';

          const textClasses = isActive
            ? 'text-[var(--text-main)] font-semibold'
            : isCompleted
            ? 'text-emerald-700 dark:text-emerald-400 font-semibold'
            : 'text-[var(--text-muted)] font-medium';

          return (
            <React.Fragment key={step.id}>
              <button
                type="button"
                disabled={!clickable}
                onClick={() => onStepClick?.(step.id)}
                className={`group flex items-center gap-2 min-w-0 text-left transition-colors ${
                  clickable ? 'cursor-pointer hover:opacity-90' : 'cursor-default'
                }`}
              >
                <span
                  className={`w-7 h-7 rounded-lg border flex items-center justify-center shrink-0 transition-all duration-300 ${nodeClasses}`}
                >
                  {isCompleted ? <Check className="w-3.5 h-3.5" /> : step.icon}
                </span>
                <span className="min-w-0">
                  <span className={`block text-[11px] sm:text-xs leading-tight truncate ${textClasses}`}>
                    {step.label}
                  </span>
                  {!compact && (
                    <span className="hidden sm:block text-[10px] text-[var(--text-muted)] leading-tight mt-0.5 truncate">
                      {step.hint}
                    </span>
                  )}
                </span>
              </button>

              {idx < steps.length - 1 && (
                <div
                  aria-hidden="true"
                  className="relative flex-1 min-w-[14px] h-[2px] rounded-full bg-[var(--border-color)] overflow-hidden"
                >
                  <div
                    className={`absolute inset-y-0 left-0 rounded-full transition-all duration-500 ease-out ${
                      (idx === 0 && connector1Filled) || (idx === 1 && connector2Filled)
                        ? stage === 'ready'
                          ? 'w-full bg-emerald-500'
                          : 'w-full bg-gradient-to-r from-indigo-500 to-cyan-400'
                        : 'w-0'
                    }`}
                  />
                  {isActive && (
                    <div className="absolute inset-y-0 w-10 rounded-full bg-gradient-to-r from-transparent via-cyan-300/90 to-transparent saarthi-rail-flow" />
                  )}
                </div>
              )}
            </React.Fragment>
          );
        })}
      </div>
    </div>
  );
};

interface DemoInvoiceScanVeilProps {
  active: boolean;
  hindi?: boolean;
}

const DEMO_SCAN_STAGES_EN = [
  'Reading invoice text & layout…',
  'Verifying GSTIN & tax split…',
  'Building TallyPrime XML preview…',
];

const DEMO_SCAN_STAGES_HI = [
  'इनवॉइस टेक्स्ट और लेआउट पढ़ा जा रहा है…',
  'GSTIN और टैक्स विभाजन जांचा जा रहा है…',
  'TallyPrime XML प्रीव्यू तैयार हो रहा है…',
];

/**
 * Subtle frosted laser-scan veil shown strictly while the homepage live demo extracts an uploaded bill.
 */
export const DemoInvoiceScanVeil: React.FC<DemoInvoiceScanVeilProps> = ({
  active,
  hindi = false,
}) => {
  const [stageIdx, setStageIdx] = useState(0);

  useEffect(() => {
    if (!active) {
      setStageIdx(0);
      return;
    }
    const id = window.setInterval(() => {
      setStageIdx((prev) => (prev + 1) % 3);
    }, 1500);
    return () => window.clearInterval(id);
  }, [active]);

  if (!active) return null;

  const stages = hindi ? DEMO_SCAN_STAGES_HI : DEMO_SCAN_STAGES_EN;

  return (
    <div
      role="status"
      aria-live="polite"
      className="absolute inset-0 z-20 rounded-xl overflow-hidden bg-white/85 dark:bg-slate-950/65 backdrop-blur-[4px] flex flex-col items-center justify-center p-5 text-center border border-teal-500/35 dark:border-cyan-300/40"
    >
      <div className="scan-line-glow-sweep" />
      <div className="laser-scan-line" />
      <div className="relative z-10 space-y-2 max-w-[240px]">
        <div className="w-10 h-10 mx-auto rounded-xl bg-cyan-50 dark:bg-cyan-500/15 border border-cyan-300/70 dark:border-cyan-300/40 flex items-center justify-center text-cyan-700 dark:text-cyan-300">
          <ScanLine className="w-5 h-5" />
        </div>
        <p className="text-xs font-semibold text-slate-900 dark:text-white">{stages[stageIdx]}</p>
        <div className="w-full h-1.5 rounded-full bg-slate-200 dark:bg-slate-800/90 overflow-hidden">
          <div
            className="h-full rounded-full bg-gradient-to-r from-cyan-500 via-teal-500 to-indigo-500 dark:from-cyan-400 dark:via-teal-400 dark:to-indigo-400 transition-all duration-500"
            style={{ width: `${(stageIdx + 1) * 33}%` }}
          />
        </div>
      </div>
    </div>
  );
};
