/**
 * Reproducible CLI runner for the CA Saarthi AI OCR Benchmark Harness.
 *
 * Usage:
 *   npx tsx scripts/run-ocr-benchmark.ts \
 *     --dataset <dataset.json> \
 *     --predictions <predictions.json> \
 *     [--out <report.json>] \
 *     [--compare <baseline-report.json>] \
 *     [--format text|json]
 *
 * Privacy: Never logs raw invoice values, GSTINs, PANs, or customer text.
 */
import fs from 'node:fs';
import path from 'node:path';
import {
  BENCHMARK_SCHEMA_VERSION,
  compareBenchmarkReports,
  evaluateOcrBenchmark,
  formatBenchmarkSummaryText,
  sanitizeBenchmarkReportForLog,
  type BenchmarkDataset,
  type BenchmarkPredictionsFile,
  type BenchmarkReport,
} from '../src/ocrBenchmarkHarness';

function parseArgs(argv: string[]): Record<string, string> {
  const args: Record<string, string> = {};
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (!token.startsWith('--')) continue;
    const key = token.slice(2);
    const next = argv[i + 1];
    if (next && !next.startsWith('--')) {
      args[key] = next;
      i++;
    } else {
      args[key] = 'true';
    }
  }
  return args;
}

function readJsonFile<T>(filePath: string): T {
  const resolved = path.resolve(process.cwd(), filePath);
  const raw = fs.readFileSync(resolved, 'utf8');
  return JSON.parse(raw) as T;
}

function assertValidDataset(data: unknown): asserts data is BenchmarkDataset {
  if (!data || typeof data !== 'object') throw new Error('Dataset must be a JSON object.');
  const d = data as Partial<BenchmarkDataset>;
  if (d.schemaVersion !== BENCHMARK_SCHEMA_VERSION) {
    throw new Error(`Unsupported dataset schemaVersion: expected ${BENCHMARK_SCHEMA_VERSION}.`);
  }
  if (typeof d.datasetId !== 'string' || !d.datasetId.trim()) {
    throw new Error('Dataset must define a non-empty datasetId.');
  }
  if (!Array.isArray(d.documents)) {
    throw new Error('Dataset must define a documents array.');
  }
}

function assertValidPredictions(data: unknown): asserts data is BenchmarkPredictionsFile {
  if (!data || typeof data !== 'object') throw new Error('Predictions file must be a JSON object.');
  const p = data as Partial<BenchmarkPredictionsFile>;
  if (p.schemaVersion !== BENCHMARK_SCHEMA_VERSION) {
    throw new Error(`Unsupported predictions schemaVersion: expected ${BENCHMARK_SCHEMA_VERSION}.`);
  }
  if (typeof p.runId !== 'string' || !p.runId.trim()) {
    throw new Error('Predictions file must define a non-empty runId.');
  }
  if (typeof p.datasetId !== 'string' || !p.datasetId.trim()) {
    throw new Error('Predictions file must define a non-empty datasetId.');
  }
  if (!Array.isArray(p.records)) {
    throw new Error('Predictions file must define a records array.');
  }
}

function main(): void {
  const args = parseArgs(process.argv.slice(2));
  const datasetPath = args.dataset;
  const predictionsPath = args.predictions;

  if (!datasetPath || !predictionsPath) {
    console.error(
      'Usage: npx tsx scripts/run-ocr-benchmark.ts --dataset <dataset.json> --predictions <predictions.json> [--out <report.json>] [--compare <baseline-report.json>] [--format text|json]'
    );
    process.exit(1);
  }

  const dataset = readJsonFile<unknown>(datasetPath);
  assertValidDataset(dataset);

  const predictions = readJsonFile<unknown>(predictionsPath);
  assertValidPredictions(predictions);

  if (dataset.datasetId !== predictions.datasetId) {
    console.error(
      `Dataset ID mismatch: dataset="${dataset.datasetId}" vs predictions="${predictions.datasetId}".`
    );
    process.exit(1);
  }

  const report = evaluateOcrBenchmark(dataset, predictions);

  if (args.out) {
    const outPath = path.resolve(process.cwd(), args.out);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  }

  const delta = args.compare
    ? compareBenchmarkReports(readJsonFile<BenchmarkReport>(args.compare), report)
    : null;

  if (args.format === 'json') {
    console.log(
      JSON.stringify(
        delta
          ? { report: sanitizeBenchmarkReportForLog(report), comparison: delta }
          : sanitizeBenchmarkReportForLog(report),
        null,
        2
      )
    );
    return;
  }

  console.log(formatBenchmarkSummaryText(report));
  if (delta) {
    console.log('\nBefore/After Comparison (Raw OCR deltas):');
    if (delta.warning) console.log(`  WARNING: ${delta.warning}`);
    console.log(
      `  Header (10-field): ${delta.rawOcrDeltas.overallHeaderAccuracyPp ?? 'N/A'} pp | Legacy 6-field: ${delta.rawOcrDeltas.legacySixFieldOverallPp ?? 'N/A'} pp`
    );
    console.log(
      `  Line recall: ${delta.rawOcrDeltas.lineItemRecallPp ?? 'N/A'} pp | Line precision: ${delta.rawOcrDeltas.lineItemPrecisionPp ?? 'N/A'} pp | Line field acc: ${delta.rawOcrDeltas.overallLineItemFieldAccuracyPp ?? 'N/A'} pp`
    );
    console.log(
      `  Page coverage: ${delta.rawOcrDeltas.pageCoveragePp ?? 'N/A'} pp | Boundaries exact: ${delta.rawOcrDeltas.boundaryExactMatchPp ?? 'N/A'} pp`
    );
    console.log(
      `  Timeouts delta: ${delta.rawOcrDeltas.timeoutCountDelta} | Failures delta: ${delta.rawOcrDeltas.failedCountDelta} | p50 ms delta: ${delta.rawOcrDeltas.latencyP50MsDelta ?? 'N/A'}`
    );
  }
}

main();
