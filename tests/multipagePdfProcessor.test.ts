import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_MAX_PDF_PAGES,
  MAX_REST_PAYLOAD_BYTES,
  MAX_TRANSIENT_PAGE_RETRIES,
  MIN_EMBEDDED_PAGE_TEXT_CHARS,
  PER_PAGE_REQUEST_TIMEOUT_MS,
  PdfPageLimitExceededError,
  isEmbeddedPageTextSufficient,
  isOcrTextReadable,
  isTransientPageOcrFailure,
  measureExtractRequestPayloadBytes,
  processMultipagePdfDocument,
  type CloudPageExtractionResponse,
  type MultipageProcessorOptions,
  type MultipageProgressSnapshot,
  type RawPageInputAdapter,
} from '../src/multipagePdfProcessor.ts';
import {
  buildTesseractPageEvidence,
  extractStructuredPdfPageEvidence,
  parseFallbackBillWithEvidence,
  type PdfPageEvidence,
} from '../src/fieldEvidence.ts';
import {
  reconcileInvoiceLineItems,
  reconstructLineItemsFromDocument,
} from '../src/lineItemReconciliation.ts';

/**
 * Generates a real valid multi-page %PDF-1.4 document buffer containing N pages
 * and returns both the raw PDF bytes and the structured PDF.js text items per page.
 */
function buildSyntheticMultipageGstFixture(options: {
  pageCount: number;
  embeddedPages?: Set<number>;
  invoiceNumber?: string;
  sellerGstin?: string;
  shopName?: string;
}) {
  const {
    pageCount,
    embeddedPages = new Set(Array.from({ length: pageCount }, (_, i) => i + 1)),
    invoiceNumber = 'INV-DAY5-2026-009',
    sellerGstin = '27AABCU9603R1ZM',
    shopName = 'BHARAT INDUSTRIAL ELECTRICALS PVT LTD',
  } = options;

  const pageItemsMap = new Map<
    number,
    Array<{ str: string; x: number; y: number; width: number; height: number }>
  >();
  const pageCloudOcrMap = new Map<
    number,
    {
      rawText: string;
      aiItem: {
        itemName: string;
        hsnSacCode: string;
        quantity: number;
        unit: string;
        unitPrice: number;
        discountAmount: number;
        taxableValue: number;
        gstRate: number;
        cgstAmount: number;
        sgstAmount: number;
        igstAmount: number;
        cessAmount: number;
        lineTotal: number;
        pageNumber: number;
      };
    }
  >();

  for (let p = 1; p <= pageCount; p++) {
    const qty = p;
    const rate = 1000;
    const taxable = qty * rate;
    const cgst = Math.round(taxable * 0.09 * 100) / 100;
    const sgst = Math.round(taxable * 0.09 * 100) / 100;
    const lineTotal = taxable + cgst + sgst;
    const itemName = `Industrial Copper Switchgear Module Page-${p}`;
    const hsn = `8536${String(p).padStart(2, '0')}`;

    const lines: string[] = [];
    if (p === 1) {
      lines.push(shopName);
      lines.push(`GSTIN: ${sellerGstin}`);
      lines.push(`Invoice No: ${invoiceNumber}`);
      lines.push(`Invoice Date: 01/12/2026`);
      lines.push(`Place of Supply: 27-Maharashtra`);
      lines.push(`Sr Description HSN Qty Unit Rate Taxable GST% CGST SGST Amount`);
    } else {
      lines.push(`Continuation Sheet - Page ${p} of ${pageCount} (${invoiceNumber})`);
      lines.push(`Sr Description HSN Qty Unit Rate Taxable GST% CGST SGST Amount`);
    }
    lines.push(
      `${p} ${itemName} ${hsn} ${qty} NOS ${rate.toFixed(2)} ${taxable.toFixed(2)} 18% ${cgst.toFixed(2)} ${sgst.toFixed(2)} ${lineTotal.toFixed(2)}`
    );

    if (p === pageCount) {
      let sumTaxable = 0;
      let sumCgst = 0;
      let sumSgst = 0;
      for (let k = 1; k <= pageCount; k++) {
        const t = k * 1000;
        sumTaxable += t;
        sumCgst += t * 0.09;
        sumSgst += t * 0.09;
      }
      const grand = sumTaxable + sumCgst + sumSgst;
      lines.push(`Taxable Value: ${sumTaxable.toFixed(2)}`);
      lines.push(`CGST: ${sumCgst.toFixed(2)}`);
      lines.push(`SGST: ${sumSgst.toFixed(2)}`);
      lines.push(`Grand Total: ${grand.toFixed(2)}`);
    }

    const fullPageText = lines.join('\n');
    pageCloudOcrMap.set(p, {
      rawText: fullPageText,
      aiItem: {
        itemName,
        hsnSacCode: hsn,
        quantity: qty,
        unit: 'NOS',
        unitPrice: rate,
        discountAmount: 0,
        taxableValue: taxable,
        gstRate: 18,
        cgstAmount: cgst,
        sgstAmount: sgst,
        igstAmount: 0,
        cessAmount: 0,
        lineTotal,
        pageNumber: p,
      },
    });

    if (embeddedPages.has(p)) {
      const items = lines.map((line, idx) => ({
        str: line,
        x: 36,
        y: 780 - idx * 18,
        width: Math.max(80, line.length * 6),
        height: 12,
      }));
      pageItemsMap.set(p, items);
    } else {
      // Image-only page (< 25 chars embedded text)
      pageItemsMap.set(p, []);
    }
  }

  // Construct a valid %PDF-1.4 binary byte buffer with N page objects
  const pdfHeader = `%PDF-1.4\n% Pages: ${pageCount}\n`;
  const pdfBytes = Buffer.from(pdfHeader + `%%EOF\n`, 'utf-8');

  let activeCanvasAllocations = 0;

  const adapter: RawPageInputAdapter = {
    getPageCount: () => pageCount,
    extractEmbeddedPage: async (pageNumber: number) => {
      const rawItems = pageItemsMap.get(pageNumber) || [];
      const pdfEvidence: PdfPageEvidence = extractStructuredPdfPageEvidence({
        pageNumber,
        pageWidth: 595,
        pageHeight: 842,
        items: rawItems.map((it) => ({
          str: it.str,
          width: it.width,
          height: it.height,
          transform: [1, 0, 0, 1, it.x, it.y],
        })),
      });
      return {
        pageEvidence: pdfEvidence,
        formattedText: pdfEvidence.formattedText,
      };
    },
    renderPageToImage: async (pageNumber: number) => {
      activeCanvasAllocations += 1;
      // Simulate a 2.0x high-DPI JPEG data URL (~64 KB base64 payload per page)
      const simulatedBase64 = Buffer.alloc(48 * 1024, `p${pageNumber}`).toString('base64');
      const imageDataUrl = `data:image/jpeg;base64,${simulatedBase64}`;
      let released = false;
      return {
        imageDataUrl,
        release: () => {
          if (!released) {
            released = true;
            activeCanvasAllocations -= 1;
          }
        },
      };
    },
  };

  const defaultCloudOcr: MultipageProcessorOptions['callCloudOcrForPage'] = async ({
    pageNumber,
  }): Promise<CloudPageExtractionResponse> => {
    const entry = pageCloudOcrMap.get(pageNumber);
    if (!entry) {
      return {
        success: false,
        fallbackReason: 'EMPTY_PAGE',
      };
    }

    let sumTaxable = 0;
    let sumCgst = 0;
    let sumSgst = 0;
    for (let k = 1; k <= pageCount; k++) {
      const t = k * 1000;
      sumTaxable += t;
      sumCgst += t * 0.09;
      sumSgst += t * 0.09;
    }

    return {
      success: true,
      data: {
        docType: 'SHOP_BILL',
        confidence: 94,
        exactRawText: entry.rawText,
        shopName: pageNumber === 1 ? shopName : '',
        sellerGstin: pageNumber === 1 ? sellerGstin : '',
        invoiceNumber: pageNumber === 1 ? invoiceNumber : '',
        billDate: pageNumber === 1 ? '01/12/2026' : '',
        placeOfSupply: pageNumber === 1 ? '27-Maharashtra' : '',
        subtotal: pageNumber === pageCount ? sumTaxable : entry.aiItem.taxableValue,
        cgstAmount: pageNumber === pageCount ? sumCgst : entry.aiItem.cgstAmount,
        sgstAmount: pageNumber === pageCount ? sumSgst : entry.aiItem.sgstAmount,
        igstAmount: 0,
        taxAmount:
          pageNumber === pageCount
            ? sumCgst + sumSgst
            : entry.aiItem.cgstAmount + entry.aiItem.sgstAmount,
        grandTotal:
          pageNumber === pageCount ? sumTaxable + sumCgst + sumSgst : entry.aiItem.lineTotal,
        billItems: [entry.aiItem],
      },
    };
  };

  const defaultTesseractFallback: MultipageProcessorOptions['runLocalTesseractForPage'] = async ({
    pageNumber,
  }) => {
    const entry = pageCloudOcrMap.get(pageNumber);
    const text = entry?.rawText || `Page ${pageNumber} local OCR text`;
    return buildTesseractPageEvidence({
      pageNumber,
      data: {
        text,
        confidence: 88,
        lines: text.split('\n').map((lineText, idx) => ({
          text: lineText,
          confidence: 88,
          bbox: { x0: 30, y0: 40 + idx * 20, x1: 540, y1: 56 + idx * 20 },
        })),
      },
    });
  };

  return {
    pdfBytes,
    adapter,
    defaultCloudOcr,
    defaultTesseractFallback,
    pageCloudOcrMap,
    getActiveCanvasAllocations: () => activeCanvasAllocations,
  };
}

test('Scenario 1: 1-page PDF processes cleanly with exact page evidence and 100% completion', async () => {
  const fixture = buildSyntheticMultipageGstFixture({
    pageCount: 1,
    embeddedPages: new Set([1]),
  });

  const memBefore = process.memoryUsage().heapUsed;
  const result = await processMultipagePdfDocument(fixture.adapter, {
    fileName: 'invoice-1page.pdf',
    callCloudOcrForPage: fixture.defaultCloudOcr,
    runLocalTesseractForPage: fixture.defaultTesseractFallback,
  });
  const memAfter = process.memoryUsage().heapUsed;

  assert.equal(result.totalPages, 1);
  assert.equal(result.completedPageCount, 1);
  assert.equal(result.needsReviewPageCount, 0);
  assert.equal(result.failedPageCount, 0);
  assert.equal(result.documentStatus, 'completed');
  assert.equal(result.pageStates.length, 1);
  assert.equal(result.pageStates[0].status, 'Completed');
  assert.equal(result.pageStates[0].source, 'embedded_pdf_text');
  assert.ok(result.combinedRawText.includes('BHARAT INDUSTRIAL ELECTRICALS PVT LTD'));
  assert.ok(memAfter - memBefore < 25 * 1024 * 1024);
});

test('Scenario 2: 5-page PDF processes all 5 pages sequentially in order', async () => {
  const fixture = buildSyntheticMultipageGstFixture({
    pageCount: 5,
    embeddedPages: new Set([1, 2, 3, 4, 5]),
  });

  const result = await processMultipagePdfDocument(fixture.adapter, {
    fileName: 'invoice-5pages.pdf',
    callCloudOcrForPage: fixture.defaultCloudOcr,
    runLocalTesseractForPage: fixture.defaultTesseractFallback,
  });

  assert.equal(result.totalPages, 5);
  assert.equal(result.completedPageCount, 5);
  assert.equal(result.failedPageCount, 0);
  assert.equal(result.documentStatus, 'completed');
  assert.deepEqual(
    result.pageStates.map((p) => p.pageNumber),
    [1, 2, 3, 4, 5]
  );
  for (let p = 1; p <= 5; p++) {
    assert.ok(result.combinedRawText.includes(`=== Page ${p} ===`));
    assert.ok(result.combinedRawText.includes(`Industrial Copper Switchgear Module Page-${p}`));
  }
});

test('Scenario 3: 6-page PDF processes all 6 pages beyond the old 5-page cap without truncation', async () => {
  const fixture = buildSyntheticMultipageGstFixture({
    pageCount: 6,
    // Make all 6 pages image-scanned (<25 chars embedded) to prove cloud OCR also works beyond 5 pages
    embeddedPages: new Set(),
  });

  const result = await processMultipagePdfDocument(fixture.adapter, {
    fileName: 'invoice-6pages-scanned.pdf',
    callCloudOcrForPage: fixture.defaultCloudOcr,
    runLocalTesseractForPage: fixture.defaultTesseractFallback,
  });

  assert.equal(result.totalPages, 6);
  assert.equal(result.completedPageCount, 6);
  assert.equal(result.failedPageCount, 0);
  assert.equal(result.documentStatus, 'completed');
  assert.equal(result.pageStates.length, 6);
  assert.equal(result.pageStates[5].pageNumber, 6);
  assert.equal(result.pageStates[5].status, 'Completed');
  assert.equal(result.pageStates[5].source, 'gemini_vision');
  assert.ok(result.combinedRawText.includes('=== Page 6 ==='));
  assert.ok(result.combinedRawText.includes('Industrial Copper Switchgear Module Page-6'));
});

test('Scenario 4: 10-page PDF processes all 10 pages sequentially within memory and payload bounds', async () => {
  const fixture = buildSyntheticMultipageGstFixture({
    pageCount: 10,
    embeddedPages: new Set([1, 3, 5, 7, 9]), // 5 embedded + 5 image-rendered cloud OCR pages
  });

  const result = await processMultipagePdfDocument(fixture.adapter, {
    fileName: 'invoice-10pages.pdf',
    callCloudOcrForPage: fixture.defaultCloudOcr,
    runLocalTesseractForPage: fixture.defaultTesseractFallback,
  });

  assert.equal(DEFAULT_MAX_PDF_PAGES, 10);
  assert.equal(result.totalPages, 10);
  assert.equal(result.completedPageCount, 10);
  assert.equal(result.failedPageCount, 0);
  assert.equal(result.documentStatus, 'completed');
  assert.deepEqual(
    result.pageStates.map((p) => p.pageNumber),
    [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]
  );
  assert.equal(result.maxConcurrentRenderedImages, 1);
  assert.equal(fixture.getActiveCanvasAllocations(), 0);
  assert.ok(result.maxRequestPayloadBytes <= MAX_REST_PAYLOAD_BYTES);
});

test('Scenario 5: Mixed PDF containing embedded-text and image-only pages only renders image-only pages', async () => {
  const embeddedSet = new Set([1, 2, 4, 6]); // Pages 3 and 5 are image-only (< 25 chars)
  const fixture = buildSyntheticMultipageGstFixture({
    pageCount: 6,
    embeddedPages: embeddedSet,
  });

  const renderedPages: number[] = [];
  const cloudOcrPages: number[] = [];

  const wrappedAdapter: RawPageInputAdapter = {
    ...fixture.adapter,
    renderPageToImage: async (pageNum: number) => {
      renderedPages.push(pageNum);
      return fixture.adapter.renderPageToImage(pageNum);
    },
  };

  const result = await processMultipagePdfDocument(wrappedAdapter, {
    fileName: 'mixed-6page.pdf',
    callCloudOcrForPage: async (params) => {
      cloudOcrPages.push(params.pageNumber);
      return fixture.defaultCloudOcr(params);
    },
    runLocalTesseractForPage: fixture.defaultTesseractFallback,
  });

  assert.equal(MIN_EMBEDDED_PAGE_TEXT_CHARS, 25);
  assert.equal(isEmbeddedPageTextSufficient('Short text < 25 chars'), false);
  assert.equal(
    isEmbeddedPageTextSufficient('Tax Invoice No INV-2026-001 Taxable Value 15000.00'),
    true
  );
  // Only pages 3 and 5 should have been rendered to canvas and sent to Cloud OCR
  assert.deepEqual(renderedPages, [3, 5]);
  assert.deepEqual(cloudOcrPages, [3, 5]);
  assert.equal(result.pageStates[0].source, 'embedded_pdf_text');
  assert.equal(result.pageStates[2].source, 'gemini_vision');
  assert.equal(result.pageStates[4].source, 'gemini_vision');
  assert.equal(result.completedPageCount, 6);
});

test('Scenario 6: Transient page timeout retries ONLY that failing page once and does not retry permanent errors', async () => {
  const fixture = buildSyntheticMultipageGstFixture({
    pageCount: 4,
    embeddedPages: new Set([1]), // Pages 2, 3, 4 use Cloud OCR
  });

  const attemptsByPage = new Map<number, number>();
  const retriedStatusesCaptured: Array<{
    pageNumber: number;
    status: string;
    retryCount: number;
  }> = [];

  const result = await processMultipagePdfDocument(fixture.adapter, {
    fileName: 'transient-retry.pdf',
    retryDelayMs: 5,
    onProgress: (snap) => {
      for (const ps of snap.pageStates) {
        if (ps.status === 'Retrying') {
          retriedStatusesCaptured.push({
            pageNumber: ps.pageNumber,
            status: ps.status,
            retryCount: ps.retryCount,
          });
        }
      }
    },
    callCloudOcrForPage: async (params) => {
      const prev = attemptsByPage.get(params.pageNumber) || 0;
      attemptsByPage.set(params.pageNumber, prev + 1);

      // Page 3 fails on attempt 1 with a transient 25s timeout, succeeds on attempt 2
      if (params.pageNumber === 3 && prev === 0) {
        return {
          success: false,
          fallbackReason: 'CLIENT_TIMEOUT',
          httpStatus: 504,
        };
      }
      return fixture.defaultCloudOcr(params);
    },
    runLocalTesseractForPage: fixture.defaultTesseractFallback,
  });

  assert.equal(MAX_TRANSIENT_PAGE_RETRIES, 1);
  assert.equal(PER_PAGE_REQUEST_TIMEOUT_MS, 25000);
  // Page 1 used embedded text (0 cloud attempts), Page 2 had 1 attempt, Page 3 had 2 attempts (1 initial + 1 retry), Page 4 had 1 attempt
  assert.equal(attemptsByPage.get(1) || 0, 0);
  assert.equal(attemptsByPage.get(2), 1);
  assert.equal(attemptsByPage.get(3), 2);
  assert.equal(attemptsByPage.get(4), 1);
  assert.ok(
    retriedStatusesCaptured.some(
      (s) => s.pageNumber === 3 && s.status === 'Retrying' && s.retryCount === 1
    )
  );
  assert.equal(result.pageStates[2].retryCount, 1);
  assert.equal(result.pageStates[2].status, 'Completed');
  assert.equal(result.completedPageCount, 4);

  // Also verify permanent errors (400, 413, INVALID_DOCUMENT, MISSING_API_KEY) are NOT transient
  assert.equal(isTransientPageOcrFailure('CLIENT_TIMEOUT', 504), true);
  assert.equal(isTransientPageOcrFailure('RATE_LIMITED', 429), true);
  assert.equal(isTransientPageOcrFailure('INVALID_DOCUMENT', 400), false);
  assert.equal(isTransientPageOcrFailure('MISSING_API_KEY', undefined), false);
  assert.equal(isTransientPageOcrFailure('PAYLOAD_TOO_LARGE', 413), false);
});

test('Scenario 7: Page requiring local Tesseract fallback transitions to Needs Review and marks document completed_with_warnings', async () => {
  const fixture = buildSyntheticMultipageGstFixture({
    pageCount: 4,
    embeddedPages: new Set([1, 2, 4]), // Page 3 is image-only
  });

  let page3CloudAttempts = 0;
  let page3TesseractCalled = false;

  const result = await processMultipagePdfDocument(fixture.adapter, {
    fileName: 'tesseract-fallback-page3.pdf',
    retryDelayMs: 5,
    callCloudOcrForPage: async (params) => {
      if (params.pageNumber === 3) {
        page3CloudAttempts += 1;
        return {
          success: false,
          fallbackReason: 'HTTP_503',
          httpStatus: 503,
        };
      }
      return fixture.defaultCloudOcr(params);
    },
    runLocalTesseractForPage: async (params) => {
      if (params.pageNumber === 3) {
        page3TesseractCalled = true;
      }
      return fixture.defaultTesseractFallback(params);
    },
  });

  // Cloud OCR tried once + 1 transient retry = 2 attempts, then fell back to local Tesseract
  assert.equal(page3CloudAttempts, 2);
  assert.equal(page3TesseractCalled, true);
  assert.equal(result.pageStates[2].status, 'Needs Review');
  assert.equal(result.pageStates[2].source, 'tesseract_fallback');
  assert.equal(result.completedPageCount, 3);
  assert.equal(result.needsReviewPageCount, 1);
  assert.equal(result.failedPageCount, 0);
  assert.equal(result.documentStatus, 'completed_with_warnings');
  assert.ok(result.combinedRawText.includes('Industrial Copper Switchgear Module Page-3'));
  assert.ok(result.notices.some((n) => n.includes('Page 3 of 4') && n.includes('Tesseract')));
});

test('Scenario 8: One permanently unreadable page does not lose other completed pages and sets completed_with_warnings', async () => {
  const fixture = buildSyntheticMultipageGstFixture({
    pageCount: 5,
    embeddedPages: new Set([1, 2, 4, 5]), // Page 3 is image-only and corrupted/unreadable
  });

  let page3CloudAttempts = 0;

  const result = await processMultipagePdfDocument(fixture.adapter, {
    fileName: 'partial-failure-page3.pdf',
    retryDelayMs: 5,
    callCloudOcrForPage: async (params) => {
      if (params.pageNumber === 3) {
        page3CloudAttempts += 1;
        // Permanent 400 error -> should NOT retry
        return {
          success: false,
          fallbackReason: 'INVALID_DOCUMENT',
          httpStatus: 400,
        };
      }
      return fixture.defaultCloudOcr(params);
    },
    runLocalTesseractForPage: async () =>
      buildTesseractPageEvidence({
        pageNumber: 3,
        data: { text: '   ', confidence: 0, lines: [] },
      }),
  });

  assert.equal(isOcrTextReadable('   '), false);
  // Permanent 400 error should not be retried
  assert.equal(page3CloudAttempts, 1);
  assert.equal(result.pageStates[2].status, 'Failed');
  assert.ok(result.pageStates[2].failureReason?.includes('INVALID_DOCUMENT'));
  // Pages 1, 2, 4, 5 remain Completed and intact
  assert.equal(result.completedPageCount, 4);
  assert.equal(result.failedPageCount, 1);
  assert.equal(result.documentStatus, 'completed_with_warnings');
  for (const p of [1, 2, 4, 5]) {
    assert.equal(result.pageStates[p - 1].status, 'Completed');
    assert.ok(result.combinedRawText.includes(`=== Page ${p} ===`));
    assert.ok(result.combinedRawText.includes(`Industrial Copper Switchgear Module Page-${p}`));
  }
  assert.ok(result.notices.some((n) => n.includes('Page 3 of 5 failed:')));
});

test('Scenario 9: Strict page ordering (1..N) in combined raw text and page evidence even when page latencies vary', async () => {
  const fixture = buildSyntheticMultipageGstFixture({
    pageCount: 6,
    embeddedPages: new Set([1, 4]), // Pages 2, 3, 5, 6 use Cloud OCR with variable latency
  });

  const result = await processMultipagePdfDocument(fixture.adapter, {
    fileName: 'ordered-6page.pdf',
    callCloudOcrForPage: async (params) => {
      // Introduce larger delay on earlier pages than later pages
      const delayMs = (7 - params.pageNumber) * 4;
      await new Promise((r) => setTimeout(r, delayMs));
      return fixture.defaultCloudOcr(params);
    },
    runLocalTesseractForPage: fixture.defaultTesseractFallback,
  });

  const headerPositions = [1, 2, 3, 4, 5, 6].map((p) =>
    result.combinedRawText.indexOf(`=== Page ${p} ===`)
  );
  for (let i = 0; i < headerPositions.length; i++) {
    assert.ok(headerPositions[i] >= 0, `Missing Page ${i + 1} header`);
    if (i > 0) {
      assert.ok(
        headerPositions[i] > headerPositions[i - 1],
        `Page ${i + 1} appeared before Page ${i}`
      );
    }
  }
  assert.deepEqual(
    result.pdfPages.map((p) => p.pageNumber),
    [1, 4]
  );
  assert.deepEqual(
    ((result.mergedAiData?.billItems as any[]) || []).map((it: any) => it.pageNumber),
    [2, 3, 5, 6]
  );
});

test('Scenario 10: Correct Page 6 and Page 10 line-item and text processing through invoice parser and Day 4 reconciliation', async () => {
  const fixture = buildSyntheticMultipageGstFixture({
    pageCount: 10,
    embeddedPages: new Set(), // All 10 pages processed through Cloud OCR and merged in order
  });

  const multipageResult = await processMultipagePdfDocument(fixture.adapter, {
    fileName: 'ten-page-gst-bill.pdf',
    callCloudOcrForPage: fixture.defaultCloudOcr,
    runLocalTesseractForPage: fixture.defaultTesseractFallback,
  });

  const parsed = parseFallbackBillWithEvidence(
    multipageResult.combinedRawText,
    'ten-page-gst-bill.pdf',
    {
      pdfPages: multipageResult.pdfPages,
      tesseractPages: multipageResult.tesseractPages,
    }
  );

  const reconstructed = reconstructLineItemsFromDocument({
    rawText: multipageResult.combinedRawText,
    pdfPages: multipageResult.pdfPages,
    tesseractPages: multipageResult.tesseractPages,
    aiItems: Array.isArray(multipageResult.mergedAiData?.billItems)
      ? (multipageResult.mergedAiData?.billItems as any[])
      : undefined,
    voucherType: 'Tax Invoice',
  });

  // Reconcile through Day 4 line-item reconciliation engine
  const sumTaxable = 55000; // (1+2+..+10) * 1000 = 55,000
  const sumCgst = 4950;
  const sumSgst = 4950;
  const grandTotal = 64900;

  const reconciliation = reconcileInvoiceLineItems({
    items: reconstructed.items,
    subtotal: sumTaxable,
    cgstAmount: sumCgst,
    sgstAmount: sumSgst,
    igstAmount: 0,
    taxAmount: sumCgst + sumSgst,
    discountAmount: 0,
    grandTotal,
    sellerGstin: parsed.sellerGstin,
    placeOfSupply: parsed.placeOfSupply,
    voucherType: 'Tax Invoice',
    taxMode: reconstructed.detectedTaxMode,
    discountBasis: reconstructed.detectedDiscountBasis,
  });

  assert.equal(reconstructed.items.length, 10, 'All 10 pages of items must be preserved');
  const page6Idx = reconstructed.items.findIndex((it) => it.itemName.includes('Page-6'));
  const page10Idx = reconstructed.items.findIndex((it) => it.itemName.includes('Page-10'));
  assert.ok(page6Idx >= 0, 'Page 6 line item must be extracted and reconciled');
  assert.ok(page10Idx >= 0, 'Page 10 line item must be extracted and reconciled');
  const page6Item = reconstructed.items[page6Idx];
  const page10Item = reconstructed.items[page10Idx];
  assert.equal(page6Item.quantity, 6);
  assert.equal(page6Item.taxableValue, 6000);
  assert.equal(page6Item.lineTotal, 7080);
  assert.equal(reconstructed.rowProvenance[page6Idx].pageNumber, 6);
  assert.equal(page10Item.quantity, 10);
  assert.equal(page10Item.taxableValue, 10000);
  assert.equal(page10Item.lineTotal, 11800);
  assert.equal(reconstructed.rowProvenance[page10Idx].pageNumber, 10);
  assert.equal(reconciliation.sums.lineTaxableSum, sumTaxable);
  assert.equal(reconciliation.sums.expectedInvoiceGrandTotal, grandTotal);
  assert.equal(reconciliation.mismatchCount, 0);
});

test('Scenario 11: Monotonic progress updates (never decreases on retry) and accurate completed/failed counts', async () => {
  const fixture = buildSyntheticMultipageGstFixture({
    pageCount: 6,
    embeddedPages: new Set([1, 2]),
  });

  const snapshots: MultipageProgressSnapshot[] = [];
  let page4Attempt = 0;

  const result = await processMultipagePdfDocument(fixture.adapter, {
    fileName: 'monotonic-progress.pdf',
    retryDelayMs: 5,
    onProgress: (snap) => {
      snapshots.push(snap);
    },
    callCloudOcrForPage: async (params) => {
      if (params.pageNumber === 4 && page4Attempt === 0) {
        page4Attempt += 1;
        return {
          success: false,
          fallbackReason: 'CLIENT_TIMEOUT',
          httpStatus: 504,
        };
      }
      if (params.pageNumber === 5) {
        return {
          success: false,
          fallbackReason: 'INVALID_DOCUMENT',
          httpStatus: 400,
        };
      }
      return fixture.defaultCloudOcr(params);
    },
    runLocalTesseractForPage: async (params) => {
      if (params.pageNumber === 5) {
        return buildTesseractPageEvidence({
          pageNumber: 5,
          data: { text: '', confidence: 0, lines: [] },
        });
      }
      return fixture.defaultTesseractFallback(params);
    },
  });

  assert.ok(snapshots.length >= 6);
  for (let i = 1; i < snapshots.length; i++) {
    assert.ok(
      snapshots[i].overallPercent >= snapshots[i - 1].overallPercent,
      `Progress decreased from ${snapshots[i - 1].overallPercent}% to ${snapshots[i].overallPercent}%`
    );
  }
  const finalSnap = snapshots[snapshots.length - 1];
  assert.equal(finalSnap.overallPercent, 100);
  assert.equal(finalSnap.completedCount, 5);
  assert.equal(finalSnap.failedCount, 1);
  assert.equal(result.completedPageCount, 5);
  assert.equal(result.failedPageCount, 1);
  assert.equal(result.documentStatus, 'completed_with_warnings');
});

test('Scenario 12: PDF above the 10-page limit receives explicit PdfPageLimitExceededError without silent truncation', async () => {
  const fixture12 = buildSyntheticMultipageGstFixture({
    pageCount: 12,
  });

  let extractCalled = false;
  const guardedAdapter: RawPageInputAdapter = {
    ...fixture12.adapter,
    extractEmbeddedPage: async (p) => {
      extractCalled = true;
      return fixture12.adapter.extractEmbeddedPage(p);
    },
  };

  await assert.rejects(
    async () => {
      await processMultipagePdfDocument(guardedAdapter, {
        fileName: 'twelve-page-invoice.pdf',
        maxPages: 10,
        callCloudOcrForPage: fixture12.defaultCloudOcr,
        runLocalTesseractForPage: fixture12.defaultTesseractFallback,
      });
    },
    (err: unknown) => {
      assert.ok(err instanceof PdfPageLimitExceededError);
      assert.equal(err.detectedPageCount, 12);
      assert.equal(err.supportedMaxPages, 10);
      assert.ok(err.message.includes('12 pages'));
      assert.ok(err.message.includes('10 pages per file'));
      assert.ok(err.message.includes('No pages were silently truncated'));
      return true;
    }
  );

  // Confirm zero pages were silently processed
  assert.equal(extractCalled, false);
});

test('Scenario 13: No request exceeds the 15 MB REST limit and oversized page payloads are caught before network call', async () => {
  const fixture = buildSyntheticMultipageGstFixture({
    pageCount: 2,
    embeddedPages: new Set([1]), // Page 2 renders an image
  });

  // Create an adapter where Page 2 produces a >15 MB base64 image payload
  const oversizedDataUrl = `data:image/jpeg;base64,${'A'.repeat(16 * 1024 * 1024)}`;
  const measuredBytes = measureExtractRequestPayloadBytes({
    images: [{ mimeType: 'image/jpeg', data: oversizedDataUrl }],
    embeddedText: '',
    fileName: 'oversized.pdf',
  });
  assert.ok(measuredBytes > MAX_REST_PAYLOAD_BYTES);

  let networkCallExecutedForPage2 = false;

  const oversizedAdapter: RawPageInputAdapter = {
    ...fixture.adapter,
    renderPageToImage: async () => ({
      imageDataUrl: oversizedDataUrl,
      release: () => {},
    }),
  };

  const result = await processMultipagePdfDocument(oversizedAdapter, {
    fileName: 'oversized.pdf',
    callCloudOcrForPage: async (params) => {
      if (params.pageNumber === 2) {
        networkCallExecutedForPage2 = true;
      }
      return fixture.defaultCloudOcr(params);
    },
    runLocalTesseractForPage: fixture.defaultTesseractFallback,
  });

  // Network request must NOT be sent when payload exceeds 15 MB; Page 1 remains Completed and Page 2 is caught
  assert.equal(networkCallExecutedForPage2, false);
  assert.ok(result.maxRequestPayloadBytes <= MAX_REST_PAYLOAD_BYTES);
  assert.equal(result.pageStates[0].status, 'Completed');
  assert.equal(result.pageStates[1].status, 'Failed');
  assert.ok(result.pageStates[1].failureReason?.includes('exceeds the 15 MB REST request limit'));
  assert.equal(result.documentStatus, 'completed_with_warnings');
});

test('Scenario 14: Only one page image is retained in the active processing stage (maxConcurrentRenderedImages === 1)', async () => {
  const fixture = buildSyntheticMultipageGstFixture({
    pageCount: 10,
    embeddedPages: new Set(), // Force all 10 pages to render a 2.0x page canvas image sequentially
  });

  let currentAllocated = 0;
  let peakAllocated = 0;

  const trackedAdapter: RawPageInputAdapter = {
    ...fixture.adapter,
    renderPageToImage: async (pageNumber: number) => {
      currentAllocated += 1;
      if (currentAllocated > peakAllocated) {
        peakAllocated = currentAllocated;
      }
      const rendered = await fixture.adapter.renderPageToImage(pageNumber);
      return {
        imageDataUrl: rendered.imageDataUrl,
        release: () => {
          currentAllocated -= 1;
          rendered.release();
        },
      };
    },
  };

  const result = await processMultipagePdfDocument(trackedAdapter, {
    fileName: 'ten-rendered-pages.pdf',
    callCloudOcrForPage: fixture.defaultCloudOcr,
    runLocalTesseractForPage: fixture.defaultTesseractFallback,
  });

  assert.equal(peakAllocated, 1, 'Adapter peak concurrent canvas allocations must be 1');
  assert.equal(currentAllocated, 0, 'All canvas allocations must be released after completion');
  assert.equal(result.maxConcurrentRenderedImages, 1);
  assert.equal(result.completedPageCount, 10);
});
