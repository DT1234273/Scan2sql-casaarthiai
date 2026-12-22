import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  MAX_QR_DECODE_ATTEMPTS,
  QR_SIGNATURE_UNVERIFIED_STATUS,
  classifyAndParseQrPayload,
  decodeQrCodesFromImageData,
  shouldRunHiResQrDecode,
  shouldRunPreviewQrDecode,
  withGuaranteedCanvasCleanup,
  type PageQrEvidence,
} from '../src/einvoiceQrEvidence';
import {
  detectInvoiceBoundaries,
  evaluateDay6PersistenceGate,
  reevaluateBoundaryAnalysisWithEditorFields,
  resolveBatchPersistenceOutcome,
  selectBatchItemForInspection,
  type MultiInvoiceBoundaryAnalysisResult,
} from '../src/invoiceBoundaryDetection';
import {
  SAMPLE_TEST_FILES,
  getReceiptConfig,
  isValidRasterImageDataUrl,
  isValidSampleBinaryPayload,
} from '../src/sampleTestFiles';
import { auditBillDraftOrRecord } from '../src/caValidation';

function toBase64Url(input: string): string {
  return Buffer.from(input, 'utf8')
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function makeSyntheticIrpJws(data: {
  SellerGstin: string;
  BuyerGstin: string;
  DocNo: string;
  DocTyp?: string;
  DocDt: string;
  TotInvVal: number;
  ItemCnt?: number;
  MainHsnCode?: string;
  Irn: string;
}): string {
  const header = toBase64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const payload = toBase64Url(
    JSON.stringify({
      data: JSON.stringify({
        SellerGstin: data.SellerGstin,
        BuyerGstin: data.BuyerGstin,
        DocNo: data.DocNo,
        DocTyp: data.DocTyp || 'INV',
        DocDt: data.DocDt,
        TotInvVal: data.TotInvVal,
        ItemCnt: data.ItemCnt ?? 2,
        MainHsnCode: data.MainHsnCode ?? '8471',
        Irn: data.Irn,
      }),
    })
  );
  return `${header}.${payload}.synthetic_unverified_sig`;
}

function makePageQrEvidence(pageNumber: number, payloads: string[]): PageQrEvidence {
  const candidates = payloads.map((raw, idx) =>
    classifyAndParseQrPayload(raw, {
      pageNumber,
      regionLabel: idx === 0 ? 'top_right' : 'bottom_right',
    })
  );
  const irpCandidates = candidates.filter((c) => c.category === 'irp_einvoice_candidate');
  return {
    pageNumber,
    attemptsUsed: 1,
    maxAttempts: MAX_QR_DECODE_ATTEMPTS,
    candidates,
    irpCandidates,
    hasMultipleIrpCandidates: irpCandidates.length > 1,
    transientOnly: true,
  };
}

const SYNTHETIC_IRN_A =
  '1111222233334444555566667777888899990000aaaabbbbccccddddeeeeffff';
const SYNTHETIC_IRN_B =
  'ffff1111222233334444555566667777888899990000aaaabbbbccccddddeeee';

describe('Day 6 Release Blocker Regression Suite', () => {
  it('1. Manual save is blocked on QR/OCR mismatch, and reviewer field correction resolves it for a single invoice', () => {
    const irpQr = makeSyntheticIrpJws({
      SellerGstin: '27AABCU9603R1ZM',
      BuyerGstin: '29AAACB1234F1Z5',
      DocNo: 'INV-2026-0099',
      DocDt: '15/11/2026',
      TotInvVal: 11800,
      Irn: SYNTHETIC_IRN_A,
    });

    const analysis = detectInvoiceBoundaries({
      sourceFileName: 'single_qr_mismatch.pdf',
      pages: [
        {
          pageNumber: 1,
          rawText:
            'TAX INVOICE\nApex Supplies Pvt Ltd\nGSTIN: 27AABCU9603R1ZZ\nBuyer GSTIN: 29AAACB1234F1Z5\nInvoice No: INV-2026-0099\nInvoice Date: 15/11/2026\nGrand Total: 11800.00',
          headerFields: {
            supplierGstin: '27AABCU9603R1ZZ', // 1-char OCR misread vs QR
            buyerGstin: '29AAACB1234F1Z5',
            invoiceNumber: 'INV-2026-0099',
            invoiceDate: '2026-11-15',
            documentType: 'Tax Invoice',
            grandTotal: 11800,
            irn: SYNTHETIC_IRN_A,
          },
          qrEvidence: makePageQrEvidence(1, [irpQr]),
        },
      ],
    });

    const gateBeforeFix = evaluateDay6PersistenceGate(analysis, { action: 'manual_save' });
    assert.equal(gateBeforeFix.blocked, true);
    assert.equal(gateBeforeFix.allowed, false);
    assert.equal(gateBeforeFix.primaryBlockCategory, 'qr_ocr_mismatch');
    assert.equal(gateBeforeFix.blockingFlags.hasQrMismatch, true);
    assert.match(gateBeforeFix.userFacingMessage, /Saving blocked/i);
    assert.match(gateBeforeFix.userFacingMessage, /QR\/OCR mismatch/i);

    // Reviewer corrects the misread OCR Seller GSTIN to match QR
    const reevaluated = reevaluateBoundaryAnalysisWithEditorFields(analysis, {
      supplierGstin: '27AABCU9603R1ZM',
      buyerGstin: '29AAACB1234F1Z5',
      invoiceNumber: 'INV-2026-0099',
      invoiceDate: '2026-11-15',
      documentType: 'Tax Invoice',
      grandTotal: 11800,
      irn: SYNTHETIC_IRN_A,
    });
    const gateAfterFix = evaluateDay6PersistenceGate(reevaluated, { action: 'manual_save' });
    assert.equal(gateAfterFix.blocked, false);
    assert.equal(gateAfterFix.allowed, true);
  });

  it('2. Manual approval is blocked on QR/OCR mismatch with clear approval-blocked reason', () => {
    const irpQr = makeSyntheticIrpJws({
      SellerGstin: '27AABCU9603R1ZM',
      BuyerGstin: '29AAACB1234F1Z5',
      DocNo: 'INV-2026-0777',
      DocDt: '18/11/2026',
      TotInvVal: 25000,
      Irn: SYNTHETIC_IRN_A,
    });

    const analysis = detectInvoiceBoundaries({
      sourceFileName: 'approval_qr_mismatch.pdf',
      pages: [
        {
          pageNumber: 1,
          rawText:
            'TAX INVOICE\nGSTIN: 27AABCU9603R1ZM\nInvoice No: INV-2026-0778\nInvoice Date: 18/11/2026\nGrand Total: 25000.00',
          headerFields: {
            supplierGstin: '27AABCU9603R1ZM',
            buyerGstin: '29AAACB1234F1Z5',
            invoiceNumber: 'INV-2026-0778', // Mismatch vs INV-2026-0777
            invoiceDate: '2026-11-18',
            grandTotal: 25000,
          },
          qrEvidence: makePageQrEvidence(1, [irpQr]),
        },
      ],
    });

    const approvalGate = evaluateDay6PersistenceGate(analysis, { action: 'approval' });
    assert.equal(approvalGate.blocked, true);
    assert.equal(approvalGate.blockingFlags.hasQrMismatch, true);
    assert.match(approvalGate.userFacingMessage, /Approval blocked/i);
    assert.match(approvalGate.userFacingMessage, /invoiceNumber/i);
  });

  it('3. Manual save is blocked on multiple invoice groups detected in one PDF', () => {
    const analysis = detectInvoiceBoundaries({
      sourceFileName: 'two_invoices_bundle.pdf',
      pages: [
        {
          pageNumber: 1,
          rawText:
            'TAX INVOICE\nAlpha Traders\nGSTIN: 27AABCU9603R1ZM\nInvoice No: INV-A-001\nInvoice Date: 01/11/2026\nGrand Total: 5000.00',
          headerFields: {
            supplierName: 'Alpha Traders',
            supplierGstin: '27AABCU9603R1ZM',
            invoiceNumber: 'INV-A-001',
            invoiceDate: '2026-11-01',
            grandTotal: 5000,
          },
        },
        {
          pageNumber: 2,
          rawText:
            'TAX INVOICE\nBeta Industrial Corp\nGSTIN: 29AAACB1234F1Z5\nInvoice No: INV-B-002\nInvoice Date: 05/11/2026\nGrand Total: 9200.00',
          headerFields: {
            supplierName: 'Beta Industrial Corp',
            supplierGstin: '29AAACB1234F1Z5',
            invoiceNumber: 'INV-B-002',
            invoiceDate: '2026-11-05',
            grandTotal: 9200,
          },
        },
      ],
    });

    assert.equal(analysis.hasMultipleInvoiceGroups, true);
    assert.equal(analysis.proposedGroups.length, 2);

    const saveGate = evaluateDay6PersistenceGate(analysis, { action: 'manual_save' });
    assert.equal(saveGate.blocked, true);
    assert.equal(saveGate.primaryBlockCategory, 'multiple_invoice_groups');
    assert.equal(saveGate.blockingFlags.hasMultipleInvoiceGroups, true);
    assert.match(saveGate.userFacingMessage, /Saving blocked/i);
    assert.match(saveGate.userFacingMessage, /Multiple invoice draft groups/i);
  });

  it('4. Approval is blocked when multiple invoices are detected on the same page', () => {
    const analysis = detectInvoiceBoundaries({
      sourceFileName: 'two_receipts_one_page.pdf',
      pages: [
        {
          pageNumber: 1,
          rawText: [
            'TAX INVOICE',
            'Supplier A GSTIN: 27AABCU9603R1ZM',
            'Invoice No: RCPT-101',
            'Grand Total: 1200.00',
            '----------------------------------------',
            'TAX INVOICE',
            'Supplier B GSTIN: 29AAACB1234F1Z5',
            'Invoice No: RCPT-102',
            'Grand Total: 1800.00',
          ].join('\n'),
        },
      ],
    });

    assert.equal(analysis.hasMultipleInvoicesOnSamePage, true);

    const approvalGate = evaluateDay6PersistenceGate(analysis, { action: 'approval' });
    assert.equal(approvalGate.blocked, true);
    assert.equal(approvalGate.blockingFlags.hasMultipleInvoicesOnSamePage, true);
    assert.match(approvalGate.userFacingMessage, /Approval blocked/i);
    assert.match(approvalGate.userFacingMessage, /same page/i);
  });

  it('5. Ambiguous boundaries cannot be saved or approved as a single invoice', () => {
    const analysis = detectInvoiceBoundaries({
      sourceFileName: 'ambiguous_missing_invoice_no.pdf',
      pages: [
        {
          pageNumber: 1,
          rawText:
            'TAX INVOICE\nAlpha Hardware\nGSTIN: 27AABCU9603R1ZM\nDate: 10/11/2026\nItem A 1000.00\nGrand Total: 1180.00',
          headerFields: {
            supplierName: 'Alpha Hardware',
            supplierGstin: '27AABCU9603R1ZM',
            invoiceDate: '2026-11-10',
            grandTotal: 1180,
          },
        },
        {
          pageNumber: 2,
          rawText:
            'TAX INVOICE\nBeta Hardware\nGSTIN: 29AAACB1234F1Z5\nItem B 2000.00',
          headerFields: {
            supplierName: 'Beta Hardware',
            supplierGstin: '29AAACB1234F1Z5',
          },
        },
      ],
    });

    assert.equal(analysis.proposedGroups.length, 1);
    assert.equal(analysis.proposedGroups[0].boundaryDecision, 'ambiguous_needs_review');

    const saveGate = evaluateDay6PersistenceGate(analysis, { action: 'manual_save' });
    const approvalGate = evaluateDay6PersistenceGate(analysis, { action: 'approval' });
    assert.equal(saveGate.blocked, true);
    assert.equal(saveGate.blockingFlags.hasUnresolvedAmbiguousBoundaries, true);
    assert.equal(approvalGate.blocked, true);
    assert.equal(approvalGate.blockingFlags.hasUnresolvedAmbiguousBoundaries, true);
    assert.match(saveGate.userFacingMessage, /Ambiguous invoice boundaries/i);
  });

  it('6. Normal single-invoice manual save still works (no QR, matching IRP QR, UPI QR, unknown QR)', () => {
    const matchingIrpQr = makeSyntheticIrpJws({
      SellerGstin: '27AABCU9603R1ZM',
      BuyerGstin: '29AAACB1234F1Z5',
      DocNo: 'INV-2026-1001',
      DocDt: '20/11/2026',
      TotInvVal: 11800,
      Irn: SYNTHETIC_IRN_A,
    });

    const variants: Array<{ name: string; qr?: PageQrEvidence }> = [
      { name: 'no_qr', qr: undefined },
      { name: 'matching_irp_qr', qr: makePageQrEvidence(1, [matchingIrpQr]) },
      {
        name: 'upi_payment_qr',
        qr: makePageQrEvidence(1, ['upi://pay?pa=vendor@okaxis&pn=Alpha&am=11800&cu=INR']),
      },
      { name: 'unknown_qr', qr: makePageQrEvidence(1, ['https://example.invalid/track/12345']) },
    ];

    for (const variant of variants) {
      const analysis = detectInvoiceBoundaries({
        sourceFileName: `${variant.name}.pdf`,
        pages: [
          {
            pageNumber: 1,
            rawText:
              'TAX INVOICE\nAlpha Traders\nGSTIN: 27AABCU9603R1ZM\nBuyer GSTIN: 29AAACB1234F1Z5\nInvoice No: INV-2026-1001\nInvoice Date: 20/11/2026\nGrand Total: 11800.00',
            headerFields: {
              supplierGstin: '27AABCU9603R1ZM',
              buyerGstin: '29AAACB1234F1Z5',
              invoiceNumber: 'INV-2026-1001',
              invoiceDate: '2026-11-20',
              documentType: 'Tax Invoice',
              grandTotal: 11800,
              irn: SYNTHETIC_IRN_A,
            },
            ...(variant.qr ? { qrEvidence: variant.qr } : {}),
          },
        ],
      });

      const gate = evaluateDay6PersistenceGate(analysis, { action: 'manual_save' });
      assert.equal(gate.blocked, false, `Expected ${variant.name} to be allowed for manual save`);
      assert.equal(gate.allowed, true);
      assert.equal(gate.primaryBlockCategory, 'allowed');
    }
  });

  it('7. Normal single-invoice approval remains unchanged and allowed', () => {
    const analysis = detectInvoiceBoundaries({
      sourceFileName: 'clean_single_invoice.pdf',
      pages: [
        {
          pageNumber: 1,
          rawText:
            'TAX INVOICE\nAlpha Traders\nGSTIN: 27AABCU9603R1ZM\nInvoice No: INV-2026-2001\nInvoice Date: 21/11/2026\nGrand Total: 5900.00',
          headerFields: {
            supplierGstin: '27AABCU9603R1ZM',
            invoiceNumber: 'INV-2026-2001',
            invoiceDate: '2026-11-21',
            grandTotal: 5900,
          },
        },
      ],
    });

    const approvalGate = evaluateDay6PersistenceGate(analysis, { action: 'approval' });
    assert.equal(approvalGate.blocked, false);
    assert.equal(approvalGate.allowed, true);
    assert.equal(approvalGate.userFacingMessage, '');

    // Null/undefined analysis (e.g. manually entered bill or existing saved bill) also remains allowed
    const nullGate = evaluateDay6PersistenceGate(null, { action: 'approval' });
    assert.equal(nullGate.blocked, false);
    assert.equal(nullGate.allowed, true);
  });

  it('8. Batch queue never reports "Added to Master Excel Sheet" when persistence was blocked', () => {
    const multiInvoiceAnalysis = detectInvoiceBoundaries({
      sourceFileName: 'batch_multi.pdf',
      pages: [
        {
          pageNumber: 1,
          rawText:
            'TAX INVOICE\nVendor One\nGSTIN: 27AABCU9603R1ZM\nInvoice No: INV-1\nInvoice Date: 01/11/2026\nGrand Total: 1000.00',
          headerFields: {
            supplierGstin: '27AABCU9603R1ZM',
            invoiceNumber: 'INV-1',
            invoiceDate: '2026-11-01',
            grandTotal: 1000,
          },
        },
        {
          pageNumber: 2,
          rawText:
            'TAX INVOICE\nVendor Two\nGSTIN: 29AAACB1234F1Z5\nInvoice No: INV-2\nInvoice Date: 02/11/2026\nGrand Total: 2000.00',
          headerFields: {
            supplierGstin: '29AAACB1234F1Z5',
            invoiceNumber: 'INV-2',
            invoiceDate: '2026-11-02',
            grandTotal: 2000,
          },
        },
      ],
    });

    const resolution = resolveBatchPersistenceOutcome({
      shouldAutoSave: true,
      persistedToMaster: false,
      completedPages: 2,
      failedPages: 0,
      totalPages: 2,
      completedWithWarnings: true,
      boundaryAnalysis: multiInvoiceAnalysis,
    });

    assert.equal(resolution.savedToMaster, false);
    assert.equal(resolution.persistenceOutcome, 'save_blocked');
    assert.equal(resolution.status, 'completed_with_warnings');
    assert.doesNotMatch(resolution.stageLabel, /Added to Master Excel Sheet/i);
    assert.match(resolution.stageLabel, /save blocked pending review/i);

    // Defensive check: even if caller erroneously passed persistedToMaster: true on a blocked gate,
    // resolveBatchPersistenceOutcome still refuses to report saved!
    const defensive = resolveBatchPersistenceOutcome({
      shouldAutoSave: true,
      persistedToMaster: true,
      completedPages: 2,
      failedPages: 0,
      completedWithWarnings: false,
      boundaryAnalysis: multiInvoiceAnalysis,
    });
    assert.equal(defensive.savedToMaster, false);
    assert.equal(defensive.persistenceOutcome, 'save_blocked');
    assert.doesNotMatch(defensive.stageLabel, /Added to Master Excel Sheet/i);
  });

  it('9. OCR completed requiring manual review, partially completed, saved, and failed are each labelled accurately', () => {
    const savedRes = resolveBatchPersistenceOutcome({
      shouldAutoSave: true,
      persistedToMaster: true,
      completedPages: 1,
      failedPages: 0,
      completedWithWarnings: false,
      boundaryAnalysis: null,
    });
    assert.equal(savedRes.persistenceOutcome, 'saved');
    assert.equal(savedRes.savedToMaster, true);
    assert.equal(savedRes.stageLabel, 'Added to Master Excel Sheet');

    const manualReviewRes = resolveBatchPersistenceOutcome({
      shouldAutoSave: false,
      persistedToMaster: false,
      completedPages: 2,
      failedPages: 0,
      completedWithWarnings: true,
      boundaryAnalysis: null,
    });
    assert.equal(manualReviewRes.persistenceOutcome, 'manual_review_required');
    assert.equal(manualReviewRes.savedToMaster, false);
    assert.match(manualReviewRes.stageLabel, /manual review required/i);
    assert.doesNotMatch(manualReviewRes.stageLabel, /Added to Master Excel Sheet/i);

    const partialRes = resolveBatchPersistenceOutcome({
      shouldAutoSave: true,
      persistedToMaster: true,
      completedPages: 5,
      failedPages: 1,
      completedWithWarnings: true,
      boundaryAnalysis: null,
    });
    assert.equal(partialRes.persistenceOutcome, 'partially_completed');
    assert.match(partialRes.stageLabel, /partially completed/i);

    const failedRes = resolveBatchPersistenceOutcome({
      shouldAutoSave: true,
      persistedToMaster: false,
      completedPages: 0,
      failedPages: 2,
      completedWithWarnings: true,
      errorMessage: 'PDF exceeds 10-page limit',
    });
    assert.equal(failedRes.persistenceOutcome, 'failed');
    assert.equal(failedRes.status, 'error');
    assert.equal(failedRes.savedToMaster, false);
    assert.match(failedRes.stageLabel, /OCR failed/i);
  });

  it('10. Each batch item retains its own boundary analysis without later files overwriting earlier items', () => {
    const item1Analysis = detectInvoiceBoundaries({
      sourceFileName: 'file_1_multi_invoice.pdf',
      pages: [
        {
          pageNumber: 1,
          rawText:
            'TAX INVOICE\nGSTIN: 27AABCU9603R1ZM\nInvoice No: INV-101\nInvoice Date: 01/11/2026\nGrand Total: 1000',
          headerFields: {
            supplierGstin: '27AABCU9603R1ZM',
            invoiceNumber: 'INV-101',
            invoiceDate: '2026-11-01',
            grandTotal: 1000,
          },
        },
        {
          pageNumber: 2,
          rawText:
            'TAX INVOICE\nGSTIN: 29AAACB1234F1Z5\nInvoice No: INV-102\nInvoice Date: 02/11/2026\nGrand Total: 2000',
          headerFields: {
            supplierGstin: '29AAACB1234F1Z5',
            invoiceNumber: 'INV-102',
            invoiceDate: '2026-11-02',
            grandTotal: 2000,
          },
        },
      ],
    });

    const item2Analysis = detectInvoiceBoundaries({
      sourceFileName: 'file_2_single_clean.pdf',
      pages: [
        {
          pageNumber: 1,
          rawText:
            'TAX INVOICE\nGSTIN: 27AABCU9603R1ZM\nInvoice No: INV-201\nInvoice Date: 03/11/2026\nGrand Total: 3000',
          headerFields: {
            supplierGstin: '27AABCU9603R1ZM',
            invoiceNumber: 'INV-201',
            invoiceDate: '2026-11-03',
            grandTotal: 3000,
          },
        },
      ],
    });

    type QueueEntry = {
      id: string;
      fileName: string;
      status: 'queued' | 'completed' | 'completed_with_warnings' | 'error';
      savedToMaster?: boolean;
      persistenceOutcome?: string;
      stageLabel: string;
      boundaryAnalysis?: MultiInvoiceBoundaryAnalysisResult;
    };

    let queue: QueueEntry[] = [
      { id: 'q1', fileName: 'file_1_multi_invoice.pdf', status: 'queued', stageLabel: 'Queued' },
      { id: 'q2', fileName: 'file_2_single_clean.pdf', status: 'queued', stageLabel: 'Queued' },
    ];

    const res1 = resolveBatchPersistenceOutcome({
      shouldAutoSave: true,
      persistedToMaster: false,
      completedPages: 2,
      failedPages: 0,
      completedWithWarnings: true,
      boundaryAnalysis: item1Analysis,
    });
    queue = queue.map((q) =>
      q.id === 'q1'
        ? {
            ...q,
            status: res1.status,
            savedToMaster: res1.savedToMaster,
            persistenceOutcome: res1.persistenceOutcome,
            stageLabel: res1.stageLabel,
            boundaryAnalysis: item1Analysis,
          }
        : q
    );

    const res2 = resolveBatchPersistenceOutcome({
      shouldAutoSave: true,
      persistedToMaster: true,
      completedPages: 1,
      failedPages: 0,
      completedWithWarnings: false,
      boundaryAnalysis: item2Analysis,
    });
    queue = queue.map((q) =>
      q.id === 'q2'
        ? {
            ...q,
            status: res2.status,
            savedToMaster: res2.savedToMaster,
            persistenceOutcome: res2.persistenceOutcome,
            stageLabel: res2.stageLabel,
            boundaryAnalysis: item2Analysis,
          }
        : q
    );

    // Item 1 preserved its blocked status & 2-group boundary analysis after item 2 completed cleanly
    assert.equal(queue[0].persistenceOutcome, 'save_blocked');
    assert.equal(queue[0].savedToMaster, false);
    assert.equal(queue[0].boundaryAnalysis?.sourceFileName, 'file_1_multi_invoice.pdf');
    assert.equal(queue[0].boundaryAnalysis?.proposedGroups.length, 2);

    // Item 2 succeeded independently
    assert.equal(queue[1].persistenceOutcome, 'saved');
    assert.equal(queue[1].savedToMaster, true);
    assert.equal(queue[1].stageLabel, 'Added to Master Excel Sheet');
    assert.equal(queue[1].boundaryAnalysis?.proposedGroups.length, 1);
  });

  it('11. Multi-invoice editor cannot persist combined invoice data even after editing single-editor fields', () => {
    const analysis = detectInvoiceBoundaries({
      sourceFileName: 'combined_two_invoices.pdf',
      pages: [
        {
          pageNumber: 1,
          rawText:
            'TAX INVOICE\nSeller One\nGSTIN: 27AABCU9603R1ZM\nInvoice No: INV-ONE\nInvoice Date: 10/11/2026\nItem One 5000.00\nGrand Total: 5900.00',
          headerFields: {
            supplierName: 'Seller One',
            supplierGstin: '27AABCU9603R1ZM',
            invoiceNumber: 'INV-ONE',
            invoiceDate: '2026-11-10',
            grandTotal: 5900,
          },
        },
        {
          pageNumber: 2,
          rawText:
            'TAX INVOICE\nSeller Two\nGSTIN: 29AAACB1234F1Z5\nInvoice No: INV-TWO\nInvoice Date: 12/11/2026\nItem Two 8000.00\nGrand Total: 9440.00',
          headerFields: {
            supplierName: 'Seller Two',
            supplierGstin: '29AAACB1234F1Z5',
            invoiceNumber: 'INV-TWO',
            invoiceDate: '2026-11-12',
            grandTotal: 9440,
          },
        },
      ],
    });

    // Simulate user editing single-editor header fields while viewing the multi-invoice PDF
    const afterEdit = reevaluateBoundaryAnalysisWithEditorFields(analysis, {
      supplierGstin: '27AABCU9603R1ZM',
      invoiceNumber: 'INV-ONE',
      invoiceDate: '2026-11-10',
      grandTotal: 5900,
    });

    const manualGate = evaluateDay6PersistenceGate(afterEdit, { action: 'manual_save' });
    const autoGate = evaluateDay6PersistenceGate(afterEdit, { action: 'auto_save' });
    const approvalGate = evaluateDay6PersistenceGate(afterEdit, { action: 'approval' });

    assert.equal(manualGate.blocked, true);
    assert.equal(autoGate.blocked, true);
    assert.equal(approvalGate.blocked, true);
    // Original pages & verbatim OCR evidence remain preserved (never discarded)
    assert.deepEqual(afterEdit?.preservedPageNumbers, [1, 2]);
    assert.equal(afterEdit?.proposedGroups.length, 2);
    assert.match(afterEdit?.proposedGroups[0].combinedRawText || '', /INV-ONE/);
    assert.match(afterEdit?.proposedGroups[1].combinedRawText || '', /INV-TWO/);
  });

  it('12. Canvas cleanup executes inside finally even after a simulated PDF rendering exception', async () => {
    const fakeCanvas = { width: 1240, height: 1754 };

    await assert.rejects(
      () =>
        withGuaranteedCanvasCleanup(fakeCanvas, async () => {
          assert.equal(fakeCanvas.width, 1240);
          assert.equal(fakeCanvas.height, 1754);
          throw new Error('Simulated PDF.js page.render failure');
        }),
      /Simulated PDF\.js page\.render failure/
    );

    assert.equal(fakeCanvas.width, 0);
    assert.equal(fakeCanvas.height, 0);
  });

  it('13. QR detection remains bounded, avoids duplicate 1x+2x decoding, and preserves classification', () => {
    // Embedded-text page: decode once at 1.0x preview; scanned page: skip 1.0x and decode once at 2.0x
    assert.equal(shouldRunPreviewQrDecode(true), true);
    assert.equal(shouldRunPreviewQrDecode(false), false);

    // If an adequate IRP QR was already decoded, 2.0x redundant decode is skipped
    const existingIrp = makePageQrEvidence(1, [
      makeSyntheticIrpJws({
        SellerGstin: '27AABCU9603R1ZM',
        BuyerGstin: '29AAACB1234F1Z5',
        DocNo: 'INV-900',
        DocDt: '15/11/2026',
        TotInvVal: 4500,
        Irn: SYNTHETIC_IRN_B,
      }),
    ]);
    assert.equal(shouldRunHiResQrDecode(existingIrp), false);
    assert.equal(shouldRunHiResQrDecode(undefined), true);

    // Blank synthetic pixel buffer: bounded attempts strictly <= MAX_QR_DECODE_ATTEMPTS
    const blankPixels = new Uint8ClampedArray(120 * 120 * 4).fill(255);
    const decoded = decodeQrCodesFromImageData(
      { data: blankPixels, width: 120, height: 120 },
      { pageNumber: 1, maxAttempts: MAX_QR_DECODE_ATTEMPTS }
    );
    assert.ok(decoded.attemptsUsed <= MAX_QR_DECODE_ATTEMPTS);
    assert.equal(decoded.maxAttempts, MAX_QR_DECODE_ATTEMPTS);
    assert.equal(decoded.candidates.length, 0);

    // Classification & unverified signature contract preserved
    const irp = classifyAndParseQrPayload(
      makeSyntheticIrpJws({
        SellerGstin: '27AABCU9603R1ZM',
        BuyerGstin: '29AAACB1234F1Z5',
        DocNo: 'INV-900',
        DocDt: '15/11/2026',
        TotInvVal: 4500,
        Irn: SYNTHETIC_IRN_B,
      }),
      { pageNumber: 1 }
    );
    assert.equal(irp.category, 'irp_einvoice_candidate');
    assert.equal(irp.signatureVerified, false);
    assert.equal(irp.statusLabel, QR_SIGNATURE_UNVERIFIED_STATUS);

    const upi = classifyAndParseQrPayload('upi://pay?pa=shop@upi&pn=Shop', { pageNumber: 1 });
    assert.equal(upi.category, 'upi_payment');
    assert.equal(upi.signatureVerified, false);

    const unknown = classifyAndParseQrPayload('RANDOM-PAYLOAD-TEXT', { pageNumber: 1 });
    assert.equal(unknown.category, 'other_or_unknown');
    assert.equal(unknown.signatureVerified, false);
  });

  it('14. Inspecting an earlier non-blocked batch item never overwrites active editor boundary analysis or bypasses the persistence gate', () => {
    // Batch File 1: single invoice recovered via local Tesseract fallback (requiresManualReview: true, gate.blocked: false)
    const file1NonBlockingAnalysis = detectInvoiceBoundaries({
      sourceFileName: 'batch_file_1_single_fallback_review.pdf',
      pages: [
        {
          pageNumber: 1,
          rawText:
            'TAX INVOICE\nAlpha Traders\nGSTIN: 27AABCU9603R1ZM\nInvoice No: INV-F1-01\nInvoice Date: 01/11/2026\nGrand Total: 4500.00',
          headerFields: {
            supplierName: 'Alpha Traders',
            supplierGstin: '27AABCU9603R1ZM',
            invoiceNumber: 'INV-F1-01',
            invoiceDate: '2026-11-01',
            grandTotal: 4500,
          },
          pageStatus: 'Needs Review',
        },
      ],
    });
    assert.equal(file1NonBlockingAnalysis.requiresManualReview, true);
    assert.equal(
      evaluateDay6PersistenceGate(file1NonBlockingAnalysis, { action: 'manual_save' }).blocked,
      false
    );

    // Batch File 2 (last file in batch, currently loaded in active Scanner Editor): 2-invoice bundle (BLOCKED)
    const file2BlockedAnalysis = detectInvoiceBoundaries({
      sourceFileName: 'batch_file_2_two_invoices_active_editor.pdf',
      pages: [
        {
          pageNumber: 1,
          rawText:
            'TAX INVOICE\nVendor One\nGSTIN: 27AABCU9603R1ZM\nInvoice No: INV-F2-A\nInvoice Date: 05/11/2026\nGrand Total: 6000.00',
          headerFields: {
            supplierName: 'Vendor One',
            supplierGstin: '27AABCU9603R1ZM',
            invoiceNumber: 'INV-F2-A',
            invoiceDate: '2026-11-05',
            grandTotal: 6000,
          },
        },
        {
          pageNumber: 2,
          rawText:
            'TAX INVOICE\nVendor Two\nGSTIN: 29AAACB1234F1Z5\nInvoice No: INV-F2-B\nInvoice Date: 06/11/2026\nGrand Total: 7200.00',
          headerFields: {
            supplierName: 'Vendor Two',
            supplierGstin: '29AAACB1234F1Z5',
            invoiceNumber: 'INV-F2-B',
            invoiceDate: '2026-11-06',
            grandTotal: 7200,
          },
        },
      ],
    });
    assert.equal(
      evaluateDay6PersistenceGate(file2BlockedAnalysis, { action: 'manual_save' }).blocked,
      true
    );

    // User clicks "Inspect 1 Draft Group" on Batch File 1 while Batch File 2 is loaded in the editor
    const stateAfterInspectClick = selectBatchItemForInspection(
      {
        editorBoundaryAnalysis: file2BlockedAnalysis,
        inspectedBatchItem: null,
      },
      {
        itemId: 'queue-item-1',
        fileName: 'batch_file_1_single_fallback_review.pdf',
        analysis: file1NonBlockingAnalysis,
      }
    );

    // Active editor's boundary analysis and persistence gate MUST remain strictly locked to File 2 (blocked)
    assert.equal(stateAfterInspectClick.editorBoundaryAnalysis, file2BlockedAnalysis);
    assert.equal(
      stateAfterInspectClick.inspectedBatchItem?.fileName,
      'batch_file_1_single_fallback_review.pdf'
    );

    const activeManualSaveGate = evaluateDay6PersistenceGate(
      stateAfterInspectClick.editorBoundaryAnalysis,
      { action: 'manual_save' }
    );
    const activeApprovalGate = evaluateDay6PersistenceGate(
      stateAfterInspectClick.editorBoundaryAnalysis,
      { action: 'approval' }
    );
    assert.equal(activeManualSaveGate.blocked, true);
    assert.equal(activeManualSaveGate.primaryBlockCategory, 'multiple_invoice_groups');
    assert.equal(activeApprovalGate.blocked, true);
  });

  it('15. Sample test files never reference removed /assets/aistudio URLs and image validator rejects HTML SPA fallbacks before Tesseract OCR', () => {
    for (const spec of SAMPLE_TEST_FILES) {
      assert.equal(
        Boolean(spec.assetUrl && spec.assetUrl.includes('/assets/aistudio/')),
        false,
        `Sample spec ${spec.id} must not point to removed /assets/aistudio/ path`
      );
    }

    const demo1Config = getReceiptConfig('user-demo-bill-1-jpg');
    assert.equal(demo1Config.itemLines.length, 4);
    assert.ok(demo1Config.metaLines.some((l) => l.includes('GM-DEMO-1042')));

    const demo2Config = getReceiptConfig('user-demo-bill-2-pdf');
    assert.equal(demo2Config.itemLines.length, 3);
    assert.ok(demo2Config.pdfTextLines.some((l) => l.includes('CE-TEST-2088')));

    // Simulate SPA HTML fallback returned for a missing asset path
    const htmlBytes = new Uint8Array(
      Buffer.from('<!DOCTYPE html><html><head><title>CA Saarthi AI</title></head><body></body></html>', 'utf8')
    );
    assert.equal(isValidSampleBinaryPayload(htmlBytes, 'JPG'), false);
    assert.equal(isValidSampleBinaryPayload(htmlBytes, 'PNG'), false);
    assert.equal(isValidSampleBinaryPayload(htmlBytes, 'PDF'), false);

    const fakeJpegWithHtmlDataUrl = `data:image/jpeg;base64,${Buffer.from(htmlBytes).toString('base64')}`;
    assert.equal(isValidRasterImageDataUrl(fakeJpegWithHtmlDataUrl), false);
    assert.equal(isValidRasterImageDataUrl(''), false);
    assert.equal(isValidRasterImageDataUrl('data:application/pdf;base64,JVBERi0xLjQK'), false);

    // Valid JPEG and PNG magic byte headers pass
    const validJpegHeader = new Uint8Array([
      0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00,
    ]);
    const validPngHeader = new Uint8Array([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52, 0x00, 0x00, 0x01, 0x00,
    ]);
    assert.equal(isValidSampleBinaryPayload(validJpegHeader, 'JPG'), true);
    assert.equal(isValidSampleBinaryPayload(validPngHeader, 'PNG'), true);
    assert.equal(
      isValidRasterImageDataUrl(`data:image/jpeg;base64,${Buffer.from(validJpegHeader).toString('base64')}`),
      true
    );
    assert.equal(
      isValidRasterImageDataUrl(`data:image/png;base64,${Buffer.from(validPngHeader).toString('base64')}`),
      true
    );
  });

  it('16. Newly auto-saved draft excludes its own activeAutoSavedBillId from self-duplicate warnings while genuine second duplicate uploads flag duplicate and pause auto-save', () => {
    const existingSavedBill = {
      id: 'BILL-AUTO-1084',
      fileName: 'CA_GST_Tax_Invoice_Mehta_Electronics.pdf',
      shopName: 'Mehta Electronics & Appliances',
      sellerGstin: '27AABCM1234F1Z5',
      buyerName: 'Pioneer Consulting LLP',
      buyerGstin: '27AAACP9999K1Z2',
      invoiceNumber: 'ME/2026-27/1084',
      billDate: '2026-04-01',
      placeOfSupply: '27-Maharashtra',
      voucherType: 'Tax Invoice',
      paymentMode: 'Bank Transfer',
      subtotal: 42500,
      cgstAmount: 3825,
      sgstAmount: 3825,
      igstAmount: 0,
      taxAmount: 7650,
      discountAmount: 0,
      grandTotal: 50150,
      confidence: 96,
      rawText: 'TAX INVOICE ME/2026-27/1084',
      createdAt: '2026-04-01 10:00',
      extraHeaderFields: {},
      items: [],
    };

    // 1. When a brand-new bill is auto-saved into savedBills, passing id: activeAutoSavedBillId
    // ensures currentBillAudit does not falsely flag the active draft as a duplicate of itself.
    const selfDraftAudit = auditBillDraftOrRecord(
      {
        id: 'BILL-AUTO-1084',
        shopName: 'Mehta Electronics & Appliances',
        sellerGstin: '27AABCM1234F1Z5',
        buyerGstin: '27AAACP9999K1Z2',
        invoiceNumber: 'ME/2026-27/1084',
        billDate: '2026-04-01',
        voucherType: 'Tax Invoice',
        subtotal: 42500,
        cgstAmount: 3825,
        sgstAmount: 3825,
        igstAmount: 0,
        taxAmount: 7650,
        discountAmount: 0,
        grandTotal: 50150,
        confidence: 96,
      },
      [existingSavedBill]
    );
    assert.equal(selfDraftAudit.isDuplicateInvoice, false);
    assert.equal(selfDraftAudit.duplicateBillId, null);
    assert.equal(selfDraftAudit.status, 'VERIFIED');

    // 2. When the same invoice is uploaded a second time, auto-save intercepts the duplicate,
    // sets activeAutoSavedBillId = null (persistedToMaster = false), and currentBillAudit flags the duplicate.
    const secondUploadAudit = auditBillDraftOrRecord(
      {
        id: undefined,
        shopName: 'Mehta Electronics & Appliances',
        sellerGstin: '27AABCM1234F1Z5',
        buyerGstin: '27AAACP9999K1Z2',
        invoiceNumber: 'ME/2026-27/1084',
        billDate: '2026-04-01',
        voucherType: 'Tax Invoice',
        subtotal: 42500,
        cgstAmount: 3825,
        sgstAmount: 3825,
        igstAmount: 0,
        taxAmount: 7650,
        discountAmount: 0,
        grandTotal: 50150,
        confidence: 96,
      },
      [existingSavedBill]
    );
    assert.equal(secondUploadAudit.isDuplicateInvoice, true);
    assert.equal(secondUploadAudit.duplicateBillId, 'BILL-AUTO-1084');
    assert.equal(secondUploadAudit.status, 'EXCEPTION');
    assert.ok(secondUploadAudit.flags.some((f) => f.label === 'Duplicate Invoice Detected'));

    const dupOutcome = resolveBatchPersistenceOutcome({
      shouldAutoSave: true,
      persistedToMaster: false,
      completedPages: 1,
      failedPages: 0,
      totalPages: 1,
      completedWithWarnings: true,
    });
    assert.equal(dupOutcome.savedToMaster, false);
  });

  it('17. Workspace single and batch uploaders accept WEBP alongside JPG, JPEG, PNG, and PDF without relaxing size/payload checks', () => {
    // Valid RIFF....WEBP magic bytes pass raster validation; HTML spoofed as WebP fails
    const validWebpHeader = new Uint8Array([
      0x52, 0x49, 0x46, 0x46, // RIFF
      0x24, 0x00, 0x00, 0x00, // size
      0x57, 0x45, 0x42, 0x50, // WEBP
      0x56, 0x50, 0x38, 0x20, // VP8 
      0x00, 0x00, 0x00, 0x00,
    ]);
    assert.equal(isValidSampleBinaryPayload(validWebpHeader, 'IMAGE'), true);
    assert.equal(
      isValidRasterImageDataUrl(`data:image/webp;base64,${Buffer.from(validWebpHeader).toString('base64')}`),
      true
    );
    const fakeWebpHtml = Buffer.from('<!DOCTYPE html><html></html>', 'utf8');
    assert.equal(
      isValidRasterImageDataUrl(`data:image/webp;base64,${fakeWebpHtml.toString('base64')}`),
      false
    );

    const appSrc = fs.readFileSync(path.join(process.cwd(), 'src', 'App.tsx'), 'utf8');

    const singleInputIdx = appSrc.indexOf('id="workspace-bill-upload-input"');
    assert.ok(singleInputIdx > 0, 'workspace-bill-upload-input must exist');
    const singleInputBlock = appSrc.slice(singleInputIdx, singleInputIdx + 350);
    assert.ok(
      singleInputBlock.includes('accept=".jpg,.jpeg,.png,.webp,.pdf"'),
      'single uploader must accept .jpg,.jpeg,.png,.webp,.pdf'
    );

    const batchInputIdx = appSrc.indexOf('id="workspace-batch-upload-input"');
    assert.ok(batchInputIdx > 0, 'workspace-batch-upload-input must exist');
    const batchInputBlock = appSrc.slice(batchInputIdx, batchInputIdx + 400);
    assert.ok(
      batchInputBlock.includes('accept=".jpg,.jpeg,.png,.webp,.pdf"'),
      'batch uploader must accept .jpg,.jpeg,.png,.webp,.pdf'
    );
    assert.ok(
      /aria-label="[^"]*WEBP[^"]*"/.test(batchInputBlock),
      'batch uploader aria-label must mention WEBP'
    );

    const enqueueIdx = appSrc.indexOf('const enqueueAndProcessFiles =');
    assert.ok(enqueueIdx > 0, 'enqueueAndProcessFiles must exist');
    const enqueueBlock = appSrc.slice(enqueueIdx, enqueueIdx + 600);
    assert.ok(
      enqueueBlock.includes("const allowedExts = ['jpg', 'jpeg', 'png', 'webp', 'pdf'];"),
      'enqueueAndProcessFiles must allow webp extension'
    );
    assert.ok(
      enqueueBlock.includes('file.size > 20 * 1024 * 1024'),
      '20 MB workspace file size guard must remain unchanged'
    );
  });
});


