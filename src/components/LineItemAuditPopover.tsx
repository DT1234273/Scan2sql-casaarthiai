import React, { useEffect, useRef, useState } from 'react';
import type {
  ArithmeticCheckResult,
  InvoiceReconciliationReport,
  LineItemReconciliationResult,
} from '../lineItemReconciliation';

function formatMoney(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '—';
  return `₹${val.toFixed(2)}`;
}

function formatQty(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '—';
  return Number.isInteger(val) ? String(val) : String(Number(val.toFixed(4)));
}

function formatModeLabel(mode: string): string {
  switch (mode) {
    case 'exclusive':
      return 'Tax-Exclusive';
    case 'inclusive':
      return 'Tax-Inclusive';
    case 'exempt':
      return 'Exempt';
    case 'zero_rated':
      return 'Zero-Rated (0%)';
    case 'before_tax':
      return 'Before Tax';
    case 'after_tax':
      return 'After Tax';
    case 'invoice_level':
      return 'Invoice-Level';
    case 'intra_state':
      return 'Intra-State (CGST+SGST)';
    case 'inter_state':
      return 'Inter-State (IGST)';
    case 'exempt_or_zero':
      return 'Exempt / 0% GST';
    case 'configured':
      return 'Configured Tolerance';
    case 'document_round_off':
      return 'Document Round-Off';
    case 'strict_paise':
      return 'Strict Paise (±₹0.01)';
    default:
      return 'Unknown (Review)';
  }
}

function getStatusPillClass(status: ArithmeticCheckResult['status']): string {
  if (status === 'mismatch') {
    return 'bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/30';
  }
  if (status === 'review_required') {
    return 'bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/30';
  }
  return 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/25';
}

interface LineItemAuditBadgeProps {
  rowIndex: number;
  result?: LineItemReconciliationResult;
  align?: 'left' | 'right';
}

export const LineItemAuditBadge: React.FC<LineItemAuditBadgeProps> = ({
  rowIndex,
  result,
  align = 'left',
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

  if (!result) return null;

  const hasMismatch = result.checks.some((c) => c.status === 'mismatch');
  const hasReview = result.needsReview || result.checks.some((c) => c.status === 'review_required');

  const chipLabel = hasMismatch ? 'Math !' : hasReview ? 'Review' : 'Math OK';
  const chipTone = hasMismatch
    ? 'bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/30'
    : hasReview
    ? 'bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/30'
    : 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/25';

  const ruleDerivedMap = new Map(result.ruleDerivedFields.map((r) => [r.field, r]));

  const comparisonRows: Array<{
    label: string;
    fieldKey: string;
    extracted: string;
    derived: string;
  }> = [
    {
      label: 'Qty × Rate → Gross',
      fieldKey: 'grossAmount',
      extracted: formatMoney(result.extracted.grossAmount),
      derived: formatMoney(result.derived.grossAmount),
    },
    {
      label: 'Discount',
      fieldKey: 'discount',
      extracted: formatMoney(result.extracted.discount),
      derived: formatMoney(result.derived.discountAmount),
    },
    {
      label: 'Taxable Value',
      fieldKey: 'taxableValue',
      extracted: formatMoney(result.extracted.taxableValue),
      derived: formatMoney(result.derived.taxableValue),
    },
    {
      label: 'CGST',
      fieldKey: 'cgstAmount',
      extracted: formatMoney(result.extracted.cgstAmount),
      derived: formatMoney(result.derived.expectedCgst),
    },
    {
      label: 'SGST',
      fieldKey: 'sgstAmount',
      extracted: formatMoney(result.extracted.sgstAmount),
      derived: formatMoney(result.derived.expectedSgst),
    },
    {
      label: 'IGST',
      fieldKey: 'igstAmount',
      extracted: formatMoney(result.extracted.igstAmount),
      derived: formatMoney(result.derived.expectedIgst),
    },
    {
      label: 'Cess',
      fieldKey: 'cessAmount',
      extracted: formatMoney(result.extracted.cessAmount),
      derived: formatMoney(result.derived.expectedCess),
    },
    {
      label: 'Line Total',
      fieldKey: 'lineTotal',
      extracted: formatMoney(result.extracted.lineTotal),
      derived: formatMoney(result.derived.expectedLineTotal),
    },
  ];

  return (
    <div ref={containerRef} className="relative inline-flex items-center">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        aria-label={`Inspect GST arithmetic audit for line item P${rowIndex + 1}`}
        title={`View deterministic GST math & reconciliation for P${rowIndex + 1}`}
        className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[9px] font-bold uppercase tracking-wide leading-none cursor-pointer transition-opacity hover:opacity-90 ${chipTone}`}
      >
        <span>{chipLabel}</span>
      </button>

      {open && (
        <div
          role="dialog"
          aria-label={`Line item P${rowIndex + 1} arithmetic reconciliation`}
          className={`absolute z-50 top-full mt-1.5 w-80 sm:w-96 rounded-xl border border-[var(--border-color)] bg-[var(--bg-card)] shadow-xl p-3 text-[11px] text-[var(--text-main)] space-y-2.5 ${
            align === 'right' ? 'right-0' : 'left-0'
          }`}
        >
          <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-[var(--border-color)]">
            <div className="min-w-0">
              <span className="font-bold text-[11px] block truncate">
                P{rowIndex + 1} — GST Arithmetic Audit
              </span>
              <span className="text-[10px] text-[var(--text-muted)] block truncate">
                {formatModeLabel(result.taxMode)} · Discount: {formatModeLabel(result.discountBasis)}
                {result.isCreditNoteLine ? ' · Credit Note (−)' : ''}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="text-[10px] font-semibold text-[var(--text-muted)] hover:text-[var(--text-main)] px-1 cursor-pointer shrink-0"
            >
              Close
            </button>
          </div>

          <div className="text-[10px] text-[var(--text-muted)] flex flex-wrap gap-x-3 gap-y-0.5">
            <span>
              Qty: <strong className="font-mono text-[var(--text-main)]">{formatQty(result.extracted.quantity)}</strong>
            </span>
            <span>
              Rate: <strong className="font-mono text-[var(--text-main)]">{formatMoney(result.extracted.unitPrice)}</strong>
            </span>
            <span>
              GST%:{' '}
              <strong className="font-mono text-[var(--text-main)]">
                {result.extracted.gstRate !== null ? `${result.extracted.gstRate}%` : '—'}
              </strong>
            </span>
          </div>

          {/* Original Extracted vs Deterministic Derived Table */}
          <div className="rounded-lg border border-[var(--border-color)] overflow-hidden">
            <table className="w-full text-[10px] border-collapse">
              <thead>
                <tr className="bg-[var(--bg-subtle)] text-[var(--text-muted)] border-b border-[var(--border-color)]">
                  <th className="text-left py-1 px-2 font-semibold">Field</th>
                  <th className="text-right py-1 px-2 font-semibold">Extracted</th>
                  <th className="text-right py-1 px-2 font-semibold">Derived</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-color)]">
                {comparisonRows.map((row) => {
                  const isRuleDerived = ruleDerivedMap.has(row.fieldKey);
                  return (
                    <tr key={row.fieldKey}>
                      <td className="py-1 px-2 text-[var(--text-main)]">
                        <span>{row.label}</span>
                        {isRuleDerived && (
                          <span className="ml-1 inline-block px-1 py-0.2 rounded bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 font-mono text-[9px]">
                            rule_derived
                          </span>
                        )}
                      </td>
                      <td className="py-1 px-2 text-right font-mono text-[var(--text-muted)]">
                        {row.extracted}
                      </td>
                      <td className="py-1 px-2 text-right font-mono font-semibold text-[var(--text-main)]">
                        {row.derived}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Arithmetic Checks */}
          {result.checks.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-[10px] font-bold uppercase tracking-wide text-[var(--text-muted)]">
                Rules Checked
              </div>
              <div className="space-y-1 max-h-40 overflow-y-auto pr-0.5">
                {result.checks.map((chk) => (
                  <div
                    key={`${chk.ruleId}-${chk.field}`}
                    className="rounded-lg border border-[var(--border-color)] bg-[var(--bg-subtle)]/60 px-2 py-1.5 space-y-0.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[10px] font-semibold text-[var(--text-main)] truncate">
                        {chk.ruleFormula}
                      </span>
                      <span
                        className={`px-1.5 py-0.5 rounded border text-[9px] font-bold uppercase shrink-0 ${getStatusPillClass(
                          chk.status
                        )}`}
                      >
                        {chk.status === 'pass'
                          ? 'OK'
                          : chk.status === 'mismatch'
                          ? `Δ ₹${(chk.variance ?? 0).toFixed(2)}`
                          : 'Review'}
                      </span>
                    </div>
                    <div className="text-[10px] text-[var(--text-muted)] leading-snug">
                      {chk.reason}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Review Reasons */}
          {result.reviewReasons.length > 0 && (
            <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 px-2 py-1.5 space-y-1">
              <div className="text-[10px] font-bold text-amber-700 dark:text-amber-400">
                Review Required
              </div>
              <ul className="list-disc pl-4 space-y-0.5 text-[10px] text-[var(--text-main)]">
                {result.reviewReasons.map((reason, i) => (
                  <li key={i}>{reason}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

interface InvoiceReconciliationBarProps {
  report?: InvoiceReconciliationReport;
  extractedGrandTotal?: number | null;
  calculatedGrandTotal: number;
}

export const InvoiceReconciliationBar: React.FC<InvoiceReconciliationBarProps> = ({
  report,
  extractedGrandTotal,
  calculatedGrandTotal,
}) => {
  const [expanded, setExpanded] = useState(false);

  if (!report || (report.rowResults.length === 0 && report.invoiceChecks.length === 0)) {
    return null;
  }

  const hasMismatch = report.mismatchCount > 0;
  const needsReview = report.needsReview;

  const borderTone = hasMismatch
    ? 'border-rose-500/35 bg-rose-500/5'
    : needsReview
    ? 'border-amber-500/35 bg-amber-500/5'
    : 'border-emerald-500/25 bg-emerald-500/5';

  const statusTextTone = hasMismatch
    ? 'text-rose-600 dark:text-rose-400'
    : needsReview
    ? 'text-amber-700 dark:text-amber-400'
    : 'text-emerald-700 dark:text-emerald-400';

  const printedDiffersFromCalc =
    typeof extractedGrandTotal === 'number' &&
    Number.isFinite(extractedGrandTotal) &&
    Math.abs(extractedGrandTotal - calculatedGrandTotal) > Math.max(report.toleranceUsed, 0.01);

  return (
    <div className={`rounded-xl border px-3 py-2.5 text-xs space-y-2 ${borderTone}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 min-w-0">
          <span className={`font-bold text-[11px] ${statusTextTone}`}>
            {hasMismatch
              ? `GST Arithmetic Mismatch (${report.mismatchCount} check${report.mismatchCount > 1 ? 's' : ''})`
              : needsReview
              ? `Line-Item Review Needed (${report.reviewRowCount} row${report.reviewRowCount === 1 ? '' : 's'})`
              : `Deterministic GST Math Verified (${report.rowResults.length} line item${report.rowResults.length === 1 ? '' : 's'})`}
          </span>
          <span className="text-[10px] text-[var(--text-muted)]">
            {formatModeLabel(report.supplyType)} · {formatModeLabel(report.taxMode)} ·{' '}
            {formatModeLabel(report.toleranceSource)}
            {report.isCreditNote ? ' · Credit Note' : ''}
          </span>
        </div>

        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          aria-expanded={expanded}
          className="text-[10px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer shrink-0"
        >
          {expanded ? 'Hide Audit Breakdown' : 'View Audit Breakdown'}
        </button>
      </div>

      {printedDiffersFromCalc && (
        <div className="text-[11px] text-rose-600 dark:text-rose-400 font-medium">
          Printed Grand Total ({formatMoney(extractedGrandTotal)}) differs from calculated line-item total (
          {formatMoney(calculatedGrandTotal)}) by {formatMoney(Math.abs((extractedGrandTotal ?? 0) - calculatedGrandTotal))}.
          Original printed value is preserved for CA review.
        </div>
      )}

      {(expanded || hasMismatch) && (
        <div className="pt-1.5 border-t border-[var(--border-color)] space-y-2 text-[11px]">
          {/* Line Sum Rollups */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[10px]">
            <div className="rounded-lg bg-[var(--bg-card)] border border-[var(--border-color)] px-2 py-1.5">
              <span className="block text-[var(--text-muted)]">Sum Taxable</span>
              <span className="font-mono font-bold text-[var(--text-main)]">
                {formatMoney(report.sums.lineTaxableSum)}
              </span>
            </div>
            <div className="rounded-lg bg-[var(--bg-card)] border border-[var(--border-color)] px-2 py-1.5">
              <span className="block text-[var(--text-muted)]">Sum GST (C+S+I)</span>
              <span className="font-mono font-bold text-[var(--text-main)]">
                {formatMoney(
                  Number(
                    (
                      report.sums.lineCgstSum +
                      report.sums.lineSgstSum +
                      report.sums.lineIgstSum
                    ).toFixed(2)
                  )
                )}
              </span>
            </div>
            <div className="rounded-lg bg-[var(--bg-card)] border border-[var(--border-color)] px-2 py-1.5">
              <span className="block text-[var(--text-muted)]">Sum Cess</span>
              <span className="font-mono font-bold text-[var(--text-main)]">
                {formatMoney(report.sums.lineCessSum)}
              </span>
            </div>
            <div className="rounded-lg bg-[var(--bg-card)] border border-[var(--border-color)] px-2 py-1.5">
              <span className="block text-[var(--text-muted)]">Expected Grand Total</span>
              <span className="font-mono font-bold text-[var(--text-main)]">
                {formatMoney(report.sums.expectedInvoiceGrandTotal)}
              </span>
            </div>
          </div>

          {/* Invoice-level checks */}
          {report.invoiceChecks.length > 0 && (
            <div className="space-y-1">
              {report.invoiceChecks.map((chk) => (
                <div
                  key={`${chk.ruleId}-${chk.field}`}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[var(--bg-card)] border border-[var(--border-color)] px-2.5 py-1.5 text-[10px]"
                >
                  <div className="min-w-0">
                    <span className="font-mono font-semibold text-[var(--text-main)]">
                      {chk.ruleFormula}
                    </span>
                    <span className="block text-[var(--text-muted)]">{chk.reason}</span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="font-mono text-[var(--text-muted)]">
                      Ext: {formatMoney(chk.extractedValue)} | Calc: {formatMoney(chk.derivedValue)}
                    </span>
                    <span
                      className={`px-1.5 py-0.5 rounded border text-[9px] font-bold uppercase ${getStatusPillClass(
                        chk.status
                      )}`}
                    >
                      {chk.status === 'pass'
                        ? 'OK'
                        : chk.status === 'mismatch'
                        ? `Δ ₹${(chk.variance ?? 0).toFixed(2)}`
                        : 'Review'}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}

          {report.summaryReasons.length > 0 && (
            <ul className="list-disc pl-4 space-y-0.5 text-[10px] text-[var(--text-main)]">
              {report.summaryReasons.slice(0, 6).map((reason, idx) => (
                <li key={idx}>{reason}</li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
};
