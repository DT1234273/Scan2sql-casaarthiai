import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import {
  BENCHMARK_SCHEMA_VERSION,
  compareBenchmarkReports,
  evaluateLegacySixFieldBenchmark,
  evaluateOcrBenchmark,
  formatBenchmarkSummaryText,
  sanitizeBenchmarkReportForLog,
  type BenchmarkDataset,
  type BenchmarkPredictionsFile,
} from '../src/ocrBenchmarkHarness';
import { createRawOcrHeaderSnapshot } from '../src/extendedInvoiceFields';
import type { NoSQLBillRecord } from '../src/App';

/**
 * NOTE: All fixtures in this file are strictly SYNTHETIC unit-test fixtures
 * (isSynthetic: true). They validate scoring correctness only and MUST NOT be
 * cited as evidence of real-world OCR accuracy.
 */

function makeSyntheticDataset(): BenchmarkDataset {
  return {
    schemaVersion: BENCHMARK_SCHEMA_VERSION,
    datasetId: 'synthetic-unit-v1',
    isSynthetic: true,
    description: 'Deterministic synthetic fixtures covering all scoring categories',
    documents: [
      {
        anonymizedDocId: 'DOC-SYN-001',
        documentType: 'printed_gst_pdf',
        fileFormat: 'pdf',
        pageCount: 1,
        header: {
          invoiceNumber: 'INV/2026-27/0042',
          billDate: '2026-04-15',
          sellerGstin: '27AAAAA0000A1Z5',
          sellerPan: 'AAAAA0000A',
          subtotal: 10000,
          cgstAmount: 900,
          sgstAmount: 900,
          igstAmount: null,
          taxAmount: 1800,
          grandTotal: 11800,
        },
        lineItems: [
          {
            description: 'Widget Alpha Pro',
            hsnSac: '8471',
            quantity: 2,
            unit: 'PCS',
            rate: 3000,
            discount: 0,
            taxableValue: 6000,
            taxRate: 18,
            taxAmount: 1080,
          },
          {
            description: 'Service Support Plan',
            hsnSac: '998314',
            quantity: 1,
            unit: 'NOS',
            rate: 4000,
            discount: 0,
            taxableValue: 4000,
            taxRate: 18,
            taxAmount: 720,
          },
        ],
      },
      {
        anonymizedDocId: 'DOC-SYN-002',
        documentType: 'complex_line_items',
        fileFormat: 'webp',
        pageCount: 1,
        header: {
          invoiceNumber: 'SYN-99',
          billDate: '2026-05-01',
          sellerGstin: '24BBBBB1111B1Z2',
          sellerPan: 'BBBBB1111B',
          subtotal: 5000,
          cgstAmount: null,
          sgstAmount: null,
          igstAmount: 900,
          taxAmount: 900,
          grandTotal: 5900,
        },
        lineItems: [
          {
            description: 'Copper Wire Coil',
            hsnSac: '8544',
            quantity: 5,
            unit: 'KG',
            rate: 1000,
            discount: 0,
            taxableValue: 5000,
            taxRate: 18,
            taxAmount: 900,
          },
          {
            description: 'Insulation Tape Roll',
            hsnSac: '3919',
            quantity: 10,
            unit: 'NOS',
            rate: 50,
            discount: 0,
            taxableValue: 500,
            taxRate: 18,
            taxAmount: 90,
          },
        ],
      },
      {
        anonymizedDocId: 'DOC-SYN-003',
        documentType: 'multipage_multi_invoice',
        fileFormat: 'pdf',
        pageCount: 3,
        expectedInvoiceGroups: [[1, 2], [3]],
        header: {
          invoiceNumber: 'MP-2026-01',
          billDate: '2026-06-10',
          sellerGstin: '07CCCCC2222C1Z9',
          sellerPan: 'CCCCC2222C',
          subtotal: 2000,
          cgstAmount: 180,
          sgstAmount: 180,
          igstAmount: null,
          taxAmount: 360,
          grandTotal: 2360,
        },
        lineItems: [],
      },
      {
        anonymizedDocId: 'DOC-SYN-004',
        documentType: 'mobile_photo',
        fileFormat: 'jpg',
        pageCount: 1,
        header: {
          invoiceNumber: 'TO-404',
          billDate: '2026-07-01',
          sellerGstin: '29DDDDD3333D1Z1',
          sellerPan: 'DDDDD3333D',
          subtotal: 1000,
          cgstAmount: null,
          sgstAmount: null,
          igstAmount: 180,
          taxAmount: 180,
          grandTotal: 1180,
        },
        lineItems: [],
      },
    ],
  };
}

function makeSyntheticPredictions(): BenchmarkPredictionsFile {
  return {
    schemaVersion: BENCHMARK_SCHEMA_VERSION,
    runId: 'synthetic-baseline-run',
    datasetId: 'synthetic-unit-v1',
    label: 'Synthetic baseline fixture',
    generatedAt: '2026-12-22T00:00:00.000Z',
    records: [
      {
        anonymizedDocId: 'DOC-SYN-001',
        // Reordered line items, normalized invoice number, DD/MM/YYYY date, numeric tolerance pass (±0.80 <= ±1.00)
        rawOcr: {
          source: 'cloud_ocr',
          extractionStatus: 'succeeded',
          latencyMs: 2400,
          pagesExtracted: [1],
          header: {
            invoiceNumber: 'inv 2026 27 0042',
            billDate: '15/04/2026',
            sellerGstin: '27aaaaa0000a1z5',
            sellerPan: 'AAAAA0000A',
            subtotal: 10000.8,
            cgstAmount: 900,
            sgstAmount: 900,
            igstAmount: null,
            taxAmount: 1800,
            grandTotal: 11800.5,
          },
          lineItems: [
            {
              itemName: 'Service Support Plan',
              hsnSac: '998314',
              quantity: 1,
              unit: 'NO',
              unitPrice: 4000,
              discount: 0,
              taxableValue: 4000,
              gstRate: 18,
              cgstAmount: 360,
              sgstAmount: 360,
              igstAmount: 0,
            },
            {
              itemName: 'Widget Alpha Pro',
              hsnSac: '8471',
              quantity: 2,
              unit: 'PC',
              unitPrice: 3000,
              discount: 0,
              taxableValue: 6000,
              gstRate: 18,
              taxAmount: 1080,
            },
          ],
        },
      },
      {
        anonymizedDocId: 'DOC-SYN-002',
        // Demonstrates: missing field (sellerPan), incorrect numeric beyond tolerance (grandTotal),
        // hallucinated field (cgstAmount when expected is null), duplicate line item, missing line item, hallucinated extra item
        rawOcr: {
          source: 'cloud_ocr',
          extractionStatus: 'succeeded',
          latencyMs: 4100,
          pagesExtracted: [1],
          header: {
            invoiceNumber: 'SYN-99',
            billDate: '2026-05-01',
            sellerGstin: '24BBBBB1111B1Z2',
            sellerPan: '',
            subtotal: 5000,
            cgstAmount: 450,
            sgstAmount: null,
            igstAmount: 900,
            taxAmount: 900,
            grandTotal: 5902.5,
          },
          lineItems: [
            {
              description: 'Copper Wire Coil',
              hsnSac: '8544',
              quantity: 5,
              unit: 'KGS',
              rate: 1000,
              discount: 0,
              taxableValue: 5000,
              taxRate: 18,
              taxAmount: 900,
            },
            {
              description: 'Copper Wire Coil',
              hsnSac: '8544',
              quantity: 5,
              unit: 'KGS',
              rate: 1000,
              discount: 0,
              taxableValue: 5000,
              taxRate: 18,
              taxAmount: 900,
            },
            {
              description: 'Phantom Packaging Fee',
              hsnSac: '9999',
              quantity: 1,
              unit: 'NOS',
              rate: 250,
              discount: 0,
              taxableValue: 250,
              taxRate: 18,
              taxAmount: 45,
            },
          ],
        },
        // Manually corrected reviewedMaster MUST NOT inflate rawOcr accuracy!
        reviewedMaster: {
          source: 'manual_review',
          extractionStatus: 'succeeded',
          pagesExtracted: [1],
          header: {
            invoiceNumber: 'SYN-99',
            billDate: '2026-05-01',
            sellerGstin: '24BBBBB1111B1Z2',
            sellerPan: 'BBBBB1111B',
            subtotal: 5000,
            cgstAmount: null,
            sgstAmount: null,
            igstAmount: 900,
            taxAmount: 900,
            grandTotal: 5900,
          },
          lineItems: [
            {
              description: 'Copper Wire Coil',
              hsnSac: '8544',
              quantity: 5,
              unit: 'KG',
              rate: 1000,
              discount: 0,
              taxableValue: 5000,
              taxRate: 18,
              taxAmount: 900,
            },
            {
              description: 'Insulation Tape Roll',
              hsnSac: '3919',
              quantity: 10,
              unit: 'NOS',
              rate: 50,
              discount: 0,
              taxableValue: 500,
              taxRate: 18,
              taxAmount: 90,
            },
          ],
        },
      },
      {
        anonymizedDocId: 'DOC-SYN-003',
        // Multi-page: page 2 missing, duplicate page 1 reported, over-split boundary error
        rawOcr: {
          source: 'local_fallback',
          extractionStatus: 'partial_success',
          latencyMs: 8500,
          pagesExtracted: [1, 1, 3],
          pagesFailed: [2],
          invoiceGroups: [[1], [2], [3]],
          header: {
            invoiceNumber: 'MP-2026-01',
            billDate: '2026-06-10',
            sellerGstin: '07CCCCC2222C1Z9',
            sellerPan: 'CCCCC2222C',
            subtotal: 2000,
            cgstAmount: 180,
            sgstAmount: 180,
            igstAmount: null,
            taxAmount: 360,
            grandTotal: 2360,
          },
          lineItems: [],
        },
      },
      {
        anonymizedDocId: 'DOC-SYN-004',
        // Timeout document
        rawOcr: {
          source: 'cloud_ocr',
          extractionStatus: 'timeout',
          failureCategory: 'timeout',
          latencyMs: 25000,
          pagesExtracted: [],
          pagesFailed: [1],
          header: {},
          lineItems: [],
        },
      },
    ],
  };
}

describe('Comprehensive OCR Benchmark Harness (Synthetic Unit Fixtures Only)', () => {
  it('1. Distinguishes exact_match, within_tolerance, missing, incorrect, hallucinated, and not_applicable across all 10 header fields', () => {
    const report = evaluateOcrBenchmark(makeSyntheticDataset(), makeSyntheticPredictions());
    assert.equal(report.isSyntheticDataset, true);

    const doc1 = report.rawOcr.documents.find((d) => d.anonymizedDocId === 'DOC-SYN-001')!;
    assert.equal(doc1.headerFields.invoiceNumber.outcome, 'within_tolerance');
    assert.equal(doc1.headerFields.billDate.outcome, 'within_tolerance');
    assert.equal(doc1.headerFields.sellerGstin.outcome, 'within_tolerance');
    assert.equal(doc1.headerFields.sellerPan.outcome, 'exact_match');
    assert.equal(doc1.headerFields.subtotal.outcome, 'within_tolerance');
    assert.equal(doc1.headerFields.subtotal.numericDiff, 0.8);
    assert.equal(doc1.headerFields.igstAmount.outcome, 'not_applicable');
    assert.equal(doc1.headerFields.grandTotal.outcome, 'within_tolerance');
    assert.equal(doc1.documentAllHeaderPass, true);

    const doc2 = report.rawOcr.documents.find((d) => d.anonymizedDocId === 'DOC-SYN-002')!;
    assert.equal(doc2.headerFields.sellerPan.outcome, 'missing');
    assert.equal(doc2.headerFields.cgstAmount.outcome, 'hallucinated');
    assert.equal(doc2.headerFields.sgstAmount.outcome, 'not_applicable');
    assert.equal(doc2.headerFields.grandTotal.outcome, 'incorrect');
    assert.equal(doc2.headerFields.grandTotal.numericDiff, 2.5);
    assert.equal(doc2.documentAllHeaderPass, false);
  });

  it('2. Matches reordered line items and classifies duplicate, missing, and hallucinated line items', () => {
    const report = evaluateOcrBenchmark(makeSyntheticDataset(), makeSyntheticPredictions());

    const doc1 = report.rawOcr.documents.find((d) => d.anonymizedDocId === 'DOC-SYN-001')!;
    assert.equal(doc1.lineItemCounts.matchedExact, 2);
    assert.equal(doc1.lineItemCounts.missing, 0);
    assert.equal(doc1.lineItemCounts.duplicate, 0);
    assert.equal(doc1.lineItemCounts.hallucinated, 0);
    assert.equal(doc1.documentAllLineItemsPass, true);
    assert.equal(doc1.documentFullPass, true);

    const doc2 = report.rawOcr.documents.find((d) => d.anonymizedDocId === 'DOC-SYN-002')!;
    assert.equal(doc2.lineItemCounts.matchedExact, 1);
    assert.equal(doc2.lineItemCounts.missing, 1);
    assert.equal(doc2.lineItemCounts.duplicate, 1);
    assert.equal(doc2.lineItemCounts.hallucinated, 1);
    assert.equal(doc2.documentAllLineItemsPass, false);

    const dupItem = doc2.lineItems.find((li) => li.status === 'duplicate');
    assert.ok(dupItem);
    assert.equal(dupItem.duplicateOfExpectedIndex, 0);
    const hallItem = doc2.lineItems.find((li) => li.status === 'hallucinated');
    assert.ok(hallItem);
  });

  it('3. Scores multi-page coverage, duplicate page entries, and invoice-boundary continuity errors', () => {
    const report = evaluateOcrBenchmark(makeSyntheticDataset(), makeSyntheticPredictions());
    const doc3 = report.rawOcr.documents.find((d) => d.anonymizedDocId === 'DOC-SYN-003')!;

    assert.equal(doc3.pageCoverage.expectedPageCount, 3);
    assert.equal(doc3.pageCoverage.pagesExtractedCount, 2);
    assert.equal(doc3.pageCoverage.pagesFailedCount, 1);
    assert.equal(doc3.pageCoverage.duplicatePageCount, 1);
    assert.deepEqual(doc3.pageCoverage.missingPages, [2]);
    assert.equal(doc3.pageCoverage.coveragePercent, 66.7);

    assert.equal(doc3.boundary.applicable, true);
    assert.equal(doc3.boundary.expectedGroupCount, 2);
    assert.equal(doc3.boundary.actualGroupCount, 3);
    assert.equal(doc3.boundary.exactMatch, false);
    assert.equal(doc3.boundary.errorType, 'over_split');
    assert.equal(doc3.documentFullPass, false);
  });

  it('4. Tracks timeout, failure categories, latency percentiles, and keeps raw_ocr separate from reviewed_master', () => {
    const report = evaluateOcrBenchmark(makeSyntheticDataset(), makeSyntheticPredictions());

    assert.equal(report.rawOcr.timeoutDocuments, 1);
    assert.equal(report.rawOcr.partialSuccessDocuments, 1);
    assert.equal(report.rawOcr.succeededDocuments, 2);
    assert.equal(report.rawOcr.failureCategoryCounts.timeout, 1);
    assert.equal(report.rawOcr.latency.sampleCount, 4);
    assert.equal(report.rawOcr.latency.minMs, 2400);
    assert.equal(report.rawOcr.latency.maxMs, 25000);
    assert.equal(report.rawOcr.latency.p50Ms, 4100);
    assert.equal(report.rawOcr.latency.p95Ms, 25000);

    // Reviewed master scored separately; never inflates raw OCR accuracy
    assert.ok(report.reviewedMaster);
    assert.equal(report.reviewedMaster.evaluatedDocuments, 1);
    assert.equal(report.reviewedMaster.notRunDocuments, 3);
    assert.equal(report.reviewedMaster.overallHeaderAccuracyPercent, 100);
    assert.ok((report.rawOcr.overallHeaderAccuracyPercent ?? 100) < 100);

    // Missing rawOcr stays raw_unavailable and is excluded from raw denominator
    const ds = makeSyntheticDataset();
    const predsNoRaw: BenchmarkPredictionsFile = {
      schemaVersion: BENCHMARK_SCHEMA_VERSION,
      runId: 'synthetic-no-raw',
      datasetId: ds.datasetId,
      records: [
        {
          anonymizedDocId: 'DOC-SYN-001',
          reviewedMaster: {
            source: 'manual_review',
            extractionStatus: 'succeeded',
            pagesExtracted: [1],
            header: ds.documents[0].header,
            lineItems: ds.documents[0].lineItems,
          },
        },
      ],
    };
    const noRawReport = evaluateOcrBenchmark(ds, predsNoRaw);
    assert.equal(noRawReport.rawOcr.evaluatedDocuments, 0);
    assert.equal(noRawReport.rawOcr.unavailableDocuments, 4);
    assert.equal(noRawReport.rawOcr.overallHeaderAccuracyPercent, null);
    assert.equal(noRawReport.reviewedMaster?.evaluatedDocuments, 1);
    assert.equal(noRawReport.reviewedMaster?.overallHeaderAccuracyPercent, 100);
  });

  it('5. Privacy check: summary text and sanitized logs never emit invoice values, GSTINs, PANs, or descriptions', () => {
    const report = evaluateOcrBenchmark(makeSyntheticDataset(), makeSyntheticPredictions());
    const text = formatBenchmarkSummaryText(report);
    const sanitized = JSON.stringify(sanitizeBenchmarkReportForLog(report));

    for (const sensitive of [
      '27AAAAA0000A1Z5',
      'AAAAA0000A',
      'INV/2026-27/0042',
      'Widget Alpha Pro',
      'Copper Wire Coil',
    ]) {
      assert.equal(text.includes(sensitive), false, `Summary text leaked ${sensitive}`);
      assert.equal(sanitized.includes(sensitive), false, `Sanitized log leaked ${sensitive}`);
    }
    assert.ok(text.includes('SYNTHETIC FIXTURE'));
  });

  it('6. Compares before/after runs deterministically and flags dataset ID mismatches', () => {
    const dataset = makeSyntheticDataset();
    const baseline = evaluateOcrBenchmark(dataset, makeSyntheticPredictions());

    const improvedPreds = makeSyntheticPredictions();
    improvedPreds.runId = 'synthetic-candidate-run';
    improvedPreds.records[1].rawOcr!.header!.sellerPan = 'BBBBB1111B';
    improvedPreds.records[1].rawOcr!.header!.grandTotal = 5900;
    improvedPreds.records[1].rawOcr!.header!.cgstAmount = null;
    const candidate = evaluateOcrBenchmark(dataset, improvedPreds);

    const delta = compareBenchmarkReports(baseline, candidate);
    assert.equal(delta.datasetIdMatch, true);
    assert.ok((delta.rawOcrDeltas.overallHeaderAccuracyPp ?? 0) > 0);
    const doc2Change = delta.documentChanges.find((d) => d.anonymizedDocId === 'DOC-SYN-002')!;
    assert.equal(doc2Change.direction, 'improved');

    const mismatched = evaluateOcrBenchmark(
      { ...dataset, datasetId: 'different-dataset' },
      { ...improvedPreds, datasetId: 'different-dataset' }
    );
    const warnDelta = compareBenchmarkReports(baseline, mismatched);
    assert.equal(warnDelta.datasetIdMatch, false);
    assert.ok(warnDelta.warning);
  });

  it('7. Preserves legacy six-field evaluateExtractionAccuracy compatibility', () => {
    const snap = createRawOcrHeaderSnapshot({
      source: 'cloud_ocr',
      capturedAt: '2026-12-22T00:00:00',
      fileName: 'syn_bill.pdf',
      invoiceNumber: 'INV-001',
      billDate: '2026-04-01',
      sellerGstin: '27AAAAA0000A1Z5',
      subtotal: 1000,
      taxAmount: 180,
      grandTotal: 1180,
    });
    const bill = {
      id: 'BILL-SYN-1',
      fileName: 'syn_bill.pdf',
      shopName: 'Synthetic Vendor',
      sellerGstin: '27AAAAA0000A1Z5',
      buyerName: 'Synthetic Buyer',
      buyerGstin: '',
      invoiceNumber: 'INV-001-EDITED',
      billDate: '2026-04-01',
      placeOfSupply: '27-Maharashtra',
      voucherType: 'Tax Invoice',
      paymentMode: 'Bank Transfer',
      subtotal: 1000,
      cgstAmount: 90,
      sgstAmount: 90,
      igstAmount: 0,
      taxAmount: 180,
      discountAmount: 0,
      grandTotal: 1180,
      confidence: 95,
      rawText: '',
      createdAt: '2026-12-22 00:00',
      extraHeaderFields: {},
      items: [],
      rawOcrSnapshot: snap,
    } as NoSQLBillRecord;

    const gt = [
      {
        fileName: 'syn_bill.pdf',
        invoiceNumber: 'INV-001',
        billDate: '2026-04-01',
        sellerGstin: '27AAAAA0000A1Z5',
        subtotal: 1000,
        taxAmount: 180,
        grandTotal: 1180,
      },
    ];

    const orig = evaluateLegacySixFieldBenchmark(gt, [bill], 'original_ocr');
    const rev = evaluateLegacySixFieldBenchmark(gt, [bill], 'reviewed_master');
    assert.equal(orig.fieldAccuracy.invoiceNumber, 100);
    assert.equal(rev.fieldAccuracy.invoiceNumber, 0);
  });

  it('8. CLI runner produces machine-readable JSON report and delta comparison on synthetic files', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ocr-bench-test-'));
    try {
      const dsPath = path.join(tmpDir, 'dataset.json');
      const predPath = path.join(tmpDir, 'predictions.json');
      const outPath = path.join(tmpDir, 'report.json');
      fs.writeFileSync(dsPath, JSON.stringify(makeSyntheticDataset(), null, 2));
      fs.writeFileSync(predPath, JSON.stringify(makeSyntheticPredictions(), null, 2));

      const stdout = execFileSync(
        'npx',
        [
          'tsx',
          'scripts/run-ocr-benchmark.ts',
          '--dataset',
          dsPath,
          '--predictions',
          predPath,
          '--out',
          outPath,
          '--format',
          'json',
        ],
        { encoding: 'utf8', cwd: process.cwd() }
      );

      const parsedOut = JSON.parse(stdout);
      assert.equal(parsedOut.schemaVersion, BENCHMARK_SCHEMA_VERSION);
      assert.equal(parsedOut.isSyntheticDataset, true);
      assert.ok(fs.existsSync(outPath));
      const fullReport = JSON.parse(fs.readFileSync(outPath, 'utf8'));
      assert.equal(fullReport.rawOcr.documents.length, 4);
      assert.equal(stdout.includes('27AAAAA0000A1Z5'), false);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
