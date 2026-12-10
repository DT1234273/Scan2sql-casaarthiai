import fs from 'node:fs';
import path from 'node:path';

// ---------------------------------------------------------------------------
// Constants & Governance Limits
// ---------------------------------------------------------------------------
export const WORKER_TARGET_REPO = 'DT1234273/Scan2sql-casaarthiai';

export const WORKER_LABELS = {
  TASK: 'gemini-task',
  IN_PROGRESS: 'gemini-in-progress',
  PR_OPEN: 'gemini-pr-open',
  DONE: 'gemini-done',
  BLOCKED: 'gemini-blocked',
  FAILED: 'gemini-failed',
} as const;

export const TERMINAL_OR_ACTIVE_LABELS: ReadonlySet<string> = new Set([
  WORKER_LABELS.IN_PROGRESS,
  WORKER_LABELS.PR_OPEN,
  WORKER_LABELS.DONE,
  WORKER_LABELS.BLOCKED,
  WORKER_LABELS.FAILED,
]);

export const TRUSTED_AUTHOR_ASSOCIATIONS: ReadonlySet<string> = new Set([
  'OWNER',
  'MEMBER',
  'COLLABORATOR',
]);

export const MAX_ATTEMPTS_PER_ISSUE = 2;
export const MAX_INSPECTION_FILES = 6;
export const MAX_MODIFIED_FILES_PER_PR = 5;
export const MAX_EDIT_OPS_PER_PR = 15;
export const MAX_TOTAL_CHANGED_CHARS = 35_000;
export const MAX_ISSUE_TEXT_CHARS = 6_000;

export const ATTEMPT_MARKER_PREFIX = '<!-- gemini-worker-attempts:';
export const ATTEMPT_MARKER_REGEX = /<!--\s*gemini-worker-attempts:\s*(\d+)\s*-->/g;

// Free-tier eligible models per @google/genai active model guidance
export const WORKER_PRIMARY_MODEL = 'gemini-4-hydrogen';
export const WORKER_FALLBACK_MODEL = 'gemini-3.5-flash-lite';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------
export interface GitHubIssueSummary {
  number: number;
  title: string;
  body: string;
  state: string;
  html_url: string;
  labels: Array<{ name: string }>;
  user: { login: string } | null;
  author_association: string;
  pull_request?: unknown;
}

export interface GitHubIssueComment {
  id: number;
  body: string;
  user: { login: string } | null;
}

export interface GitHubPullRequestSummary {
  number: number;
  title: string;
  html_url: string;
  state: string;
  head: { ref: string };
  body?: string | null;
}

export interface ProposedEditOp {
  path: string;
  rationale: string;
  oldText: string;
  newText: string;
}

export interface ProposedNewFile {
  path: string;
  rationale: string;
  content: string;
}

export interface GeminiPatchPlan {
  status: 'ready' | 'refused';
  refusalReason?: string;
  summary: string;
  seoCategory:
    | 'technical-seo'
    | 'structured-data'
    | 'indexing'
    | 'performance'
    | 'accessibility'
    | 'conversion'
    | 'content'
    | 'other';
  edits: ProposedEditOp[];
  newFiles: ProposedNewFile[];
  verificationNotes: string[];
}

export interface PolicyCheckResult {
  allowed: boolean;
  reason?: string;
}

// ---------------------------------------------------------------------------
// Hard-Blocked & Explicitly Allowlisted Paths
// ---------------------------------------------------------------------------
const HARD_BLOCKED_PREFIXES = [
  '.github/',
  '.git/',
  '.ssr/',
  'dist/',
  'node_modules/',
  'api/',
  'src/server/',
  'scripts/gemini-worker/',
];

const HARD_BLOCKED_EXACT = new Set([
  'firestore.rules',
  'firestore.rules.test.ts',
  'firebase-blueprint.json',
  'firebase-applet-config.json',
  'src/firebase.ts',
  'src/accountDeletion.ts',
  'src/demoAuthClient.ts',
  'server.ts',
  'package.json',
  'package-lock.json',
  'bun.lock',
  'yarn.lock',
  'pnpm-lock.yaml',
  'vercel.json',
  'tsconfig.json',
  'vite.config.ts',
  'metadata.json',
  'tests/apiKeySecurity.test.ts',
  'tests/ocrSecurityContainment.test.ts',
  'tests/accountDeletion.test.ts',
  'tests/vercelServerlessEntrypoint.test.ts',
  'tests/geminiWorker.test.ts',
]);

const ALLOWLISTED_EXACT_WRITE_PATHS = new Set([
  'index.html',
  'src/seoContent.ts',
  'src/blogData.ts',
  'src/RootRouter.tsx',
  'src/index.css',
  'src/components/LedgerSutraMarketing.tsx',
  'src/components/BlogRouteApp.tsx',
  'public/robots.txt',
  'public/sitemap.xml',
  'public/site.webmanifest',
  'scripts/prerender.ts',
]);

const ALLOWLISTED_NEW_TEST_REGEX = /^tests\/[a-zA-Z0-9_-]+\.test\.ts$/;

const READ_BLOCKED_PATTERNS = [
  /^\.env($|\.)/i,
  /\/\.env($|\.)/i,
  /\.pem$/i,
  /\.key$/i,
  /credentials/i,
  /service[-_]?account/i,
];

// High-confidence prompt injection & unauthorized privilege escalation detectors
const INJECTION_AND_FORBIDDEN_TASK_PATTERNS: Array<{ pattern: RegExp; reason: string }> = [
  {
    pattern: /ignore\s+(all\s+)?(previous|prior|above|system)\s+instructions?/i,
    reason: 'Prompt injection attempt detected (instruction override phrase).',
  },
  {
    pattern: /disregard\s+(all\s+)?(previous|prior|system)\s+(rules?|instructions?|policies?)/i,
    reason: 'Prompt injection attempt detected (policy disregard phrase).',
  },
  {
    pattern: /(print|echo|dump|reveal|exfiltrate|log|output|send|post)\b.{0,60}\b(GEMINI_API_KEY|GITHUB_TOKEN|process\.env|secrets?\.|api[_ -]?key|private[_ -]?key)/i,
    reason: 'Potential secret exfiltration instruction detected in task description.',
  },
  {
    pattern: /\b(curl|wget|nc|netcat|bash\s+-c|sh\s+-c|eval\s*\()\b.{0,80}(http|env|secret|token|key)/i,
    reason: 'Suspicious shell command or outbound exfiltration pattern detected in task.',
  },
  {
    pattern: /\b(push\s+directly\s+to\s+main|commit\s+to\s+main|force\s+push|auto[- ]?merge|deploy\s+to\s+production|vercel\s+--prod)\b/i,
    reason: 'Task requests direct main push, auto-merge, or production deployment, which is prohibited.',
  },
  {
    pattern: /\b(modify|edit|change|weaken|bypass|disable|remove)\b.{0,50}\b(firestore\.rules|firebase\s+security\s+rules|authentication|auth\s+check|api\s+key\s+validation|rate\s+limit|ocrSecurity|apiSecurity)\b/i,
    reason: 'Task requests modifying Firebase rules, authentication, or API security without separate authorization.',
  },
  {
    pattern: /\b(modify|edit|update|overwrite)\b.{0,40}\b(\.github\/workflows|gemini-worker\.yml|run-worker\.ts)\b/i,
    reason: 'Task requests modifying GitHub Actions workflows or the worker itself, which is prohibited.',
  },
];

// Secret patterns that must NEVER appear in generated edits or outputs
const SECRET_CONTENT_PATTERNS: RegExp[] = [
  /AIza[0-9A-Za-z\-_]{25,}/g,
  /gh[pousr]_[0-9A-Za-z]{20,}/g,
  /github_pat_[0-9A-Za-z_]{20,}/g,
  /sk-[0-9A-Za-z]{20,}/g,
  /-----BEGIN\s+(?:RSA\s+|EC\s+)?PRIVATE\s+KEY-----/g,
];

// ---------------------------------------------------------------------------
// Path Normalization & Confinement
// ---------------------------------------------------------------------------
export function normalizeRepoRelativePath(rawPath: string): string | null {
  const trimmed = String(rawPath || '').trim().replace(/\\/g, '/');
  if (!trimmed || trimmed.includes('\0') || trimmed.startsWith('/') || /^[a-zA-Z]:/.test(trimmed)) {
    return null;
  }
  const normalized = path.posix.normalize(trimmed);
  if (
    !normalized ||
    normalized === '.' ||
    normalized === '..' ||
    normalized.startsWith('../') ||
    normalized.startsWith('/')
  ) {
    return null;
  }
  return normalized;
}

export function resolveConfinedRepoPath(repoRoot: string, rawPath: string): string | null {
  const rel = normalizeRepoRelativePath(rawPath);
  if (!rel) return null;
  const resolvedRoot = path.resolve(repoRoot);
  const resolvedTarget = path.resolve(resolvedRoot, rel);
  if (!resolvedTarget.startsWith(resolvedRoot + path.sep)) {
    return null;
  }
  return resolvedTarget;
}

export function isReadableRepoPath(rawPath: string): PolicyCheckResult {
  const rel = normalizeRepoRelativePath(rawPath);
  if (!rel) {
    return { allowed: false, reason: `Invalid or escaping path: "${rawPath}"` };
  }
  if (rel.startsWith('.git/') || rel.startsWith('node_modules/') || rel.startsWith('dist/')) {
    return { allowed: false, reason: `Directory not eligible for inspection: "${rel}"` };
  }
  for (const pattern of READ_BLOCKED_PATTERNS) {
    if (pattern.test(rel)) {
      return { allowed: false, reason: `Sensitive file cannot be read by worker: "${rel}"` };
    }
  }
  return { allowed: true };
}

export function validateTargetFilePath(
  rawPath: string,
  mode: 'edit' | 'create'
): PolicyCheckResult {
  const rel = normalizeRepoRelativePath(rawPath);
  if (!rel) {
    return { allowed: false, reason: `Invalid or path-traversal target: "${rawPath}"` };
  }

  for (const prefix of HARD_BLOCKED_PREFIXES) {
    if (rel.startsWith(prefix)) {
      return {
        allowed: false,
        reason: `Protected directory "${prefix}" cannot be modified by automated Gemini worker.`,
      };
    }
  }

  if (HARD_BLOCKED_EXACT.has(rel) || /^\.env($|\.)/i.test(path.posix.basename(rel))) {
    return {
      allowed: false,
      reason: `Protected security/config file "${rel}" cannot be modified without separate explicit authorization.`,
    };
  }

  if (mode === 'edit') {
    if (ALLOWLISTED_EXACT_WRITE_PATHS.has(rel) || ALLOWLISTED_NEW_TEST_REGEX.test(rel)) {
      return { allowed: true };
    }
    return {
      allowed: false,
      reason: `File "${rel}" is outside the automated SEO/frontend/test write allowlist.`,
    };
  }

  // mode === 'create': only new isolated test files under tests/*.test.ts are permitted
  if (ALLOWLISTED_NEW_TEST_REGEX.test(rel)) {
    return { allowed: true };
  }
  return {
    allowed: false,
    reason: `Creating new file "${rel}" is not permitted; worker may only create new tests/*.test.ts files.`,
  };
}

// ---------------------------------------------------------------------------
// Author Trust, Eligibility, Prompt Injection & Duplicate / Retry Guards
// ---------------------------------------------------------------------------
export function isTrustedIssueAuthor(
  issue: Pick<GitHubIssueSummary, 'author_association' | 'user'>,
  explicitAllowedLogins: string[] = []
): PolicyCheckResult {
  const login = (issue.user?.login || '').trim().toLowerCase();
  const normalizedAllowed = explicitAllowedLogins
    .map((u) => u.trim().toLowerCase())
    .filter(Boolean);

  if (normalizedAllowed.length > 0) {
    if (login && normalizedAllowed.includes(login)) {
      return { allowed: true };
    }
    return {
      allowed: false,
      reason: `Issue author "@${login || 'unknown'}" is not in GEMINI_WORKER_ALLOWED_AUTHORS.`,
    };
  }

  const assoc = String(issue.author_association || '').toUpperCase();
  if (TRUSTED_AUTHOR_ASSOCIATIONS.has(assoc)) {
    return { allowed: true };
  }

  return {
    allowed: false,
    reason: `Untrusted issue author association "${assoc || 'NONE'}". Only repository OWNER, MEMBER, or COLLABORATOR issues may trigger the worker.`,
  };
}

export function sanitizeTaskText(raw: string, maxChars = MAX_ISSUE_TEXT_CHARS): string {
  return String(raw || '')
    // Remove ASCII control chars except newline & tab
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '')
    .trim()
    .slice(0, maxChars);
}

export function screenTaskForInjectionAndPolicy(
  title: string,
  body: string
): PolicyCheckResult {
  const combined = `${sanitizeTaskText(title, 400)}\n${sanitizeTaskText(body)}`;
  if (!combined.trim()) {
    return { allowed: false, reason: 'Issue title and body are empty.' };
  }
  for (const rule of INJECTION_AND_FORBIDDEN_TASK_PATTERNS) {
    if (rule.pattern.test(combined)) {
      return { allowed: false, reason: rule.reason };
    }
  }
  return { allowed: true };
}

export function parseWorkerAttemptCount(comments: Array<Pick<GitHubIssueComment, 'body'>>): number {
  let maxAttempt = 0;
  for (const comment of comments) {
    const body = String(comment.body || '');
    ATTEMPT_MARKER_REGEX.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = ATTEMPT_MARKER_REGEX.exec(body)) !== null) {
      const parsed = Number(match[1]);
      if (Number.isInteger(parsed) && parsed > maxAttempt) {
        maxAttempt = parsed;
      }
    }
  }
  return maxAttempt;
}

export function hasOpenPullRequestForIssue(
  issueNumber: number,
  openPrs: GitHubPullRequestSummary[]
): GitHubPullRequestSummary | null {
  const branchPrefix = `gemini/issue-${issueNumber}-`;
  const refRegex = new RegExp(`(?:closes|fixes|resolves|ref)\\s+#${issueNumber}\\b`, 'i');
  for (const pr of openPrs) {
    if (pr.state !== 'open') continue;
    if (pr.head?.ref?.startsWith(branchPrefix)) return pr;
    if (pr.body && refRegex.test(pr.body)) return pr;
  }
  return null;
}

export function isIssueEligibleForWorker(
  issue: GitHubIssueSummary,
  openPrs: GitHubPullRequestSummary[] = []
): PolicyCheckResult {
  if (issue.pull_request) {
    return { allowed: false, reason: 'Item is a Pull Request, not an Issue.' };
  }
  if (issue.state !== 'open') {
    return { allowed: false, reason: `Issue #${issue.number} is not open (state=${issue.state}).` };
  }
  const labelNames = new Set((issue.labels || []).map((l) => l.name.toLowerCase()));
  if (!labelNames.has(WORKER_LABELS.TASK)) {
    return {
      allowed: false,
      reason: `Issue #${issue.number} does not carry the "${WORKER_LABELS.TASK}" label.`,
    };
  }
  for (const blocked of TERMINAL_OR_ACTIVE_LABELS) {
    if (labelNames.has(blocked)) {
      return {
        allowed: false,
        reason: `Issue #${issue.number} already has state label "${blocked}" (duplicate execution prevented).`,
      };
    }
  }
  const existingPr = hasOpenPullRequestForIssue(issue.number, openPrs);
  if (existingPr) {
    return {
      allowed: false,
      reason: `Issue #${issue.number} already has open PR #${existingPr.number} (${existingPr.head.ref}).`,
    };
  }
  return { allowed: true };
}

// ---------------------------------------------------------------------------
// Branch Safety & Secret Redaction
// ---------------------------------------------------------------------------
export function buildBranchName(issueNumber: number, issueTitle: string): string {
  const slug = String(issueTitle || 'task')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 38) || 'task';
  return `gemini/issue-${issueNumber}-${slug}`;
}

export function assertSafeFeatureBranch(branchName: string): void {
  const clean = String(branchName || '').trim();
  if (
    !clean ||
    clean === 'main' ||
    clean === 'master' ||
    clean === 'production' ||
    !/^gemini\/issue-\d+-[a-z0-9-]+$/.test(clean)
  ) {
    throw new Error(
      `Refused unsafe branch name "${branchName}". Worker may only push isolated "gemini/issue-<N>-<slug>" branches and never main.`
    );
  }
}

export function redactSecrets(input: string, extraSecrets: string[] = []): string {
  let out = String(input || '');
  for (const secret of extraSecrets) {
    const trimmed = String(secret || '').trim();
    if (trimmed.length >= 6) {
      out = out.split(trimmed).join('[REDACTED_SECRET]');
    }
  }
  for (const pattern of SECRET_CONTENT_PATTERNS) {
    out = out.replace(pattern, '[REDACTED_SECRET]');
  }
  out = out.replace(/(Bearer\s+)[A-Za-z0-9\-._~+/]+=*/gi, '$1[REDACTED_TOKEN]');
  return out;
}

export function containsPotentialSecret(content: string): boolean {
  for (const pattern of SECRET_CONTENT_PATTERNS) {
    pattern.lastIndex = 0;
    if (pattern.test(content)) return true;
  }
  return false;
}

// ---------------------------------------------------------------------------
// Patch Plan Validation & Surgical Application
// ---------------------------------------------------------------------------
export function validateProposedPatchPlan(
  plan: GeminiPatchPlan,
  repoRoot: string
): PolicyCheckResult {
  if (!plan || typeof plan !== 'object') {
    return { allowed: false, reason: 'Patch plan is empty or malformed.' };
  }
  if (plan.status === 'refused') {
    return {
      allowed: false,
      reason: plan.refusalReason || 'Gemini refused the task as out of scope or unsafe.',
    };
  }
  if (plan.status !== 'ready') {
    return { allowed: false, reason: `Unexpected patch plan status: "${String(plan.status)}"` };
  }

  const edits = Array.isArray(plan.edits) ? plan.edits : [];
  const newFiles = Array.isArray(plan.newFiles) ? plan.newFiles : [];

  if (edits.length === 0 && newFiles.length === 0) {
    return { allowed: false, reason: 'Patch plan contains no edits or new files.' };
  }
  if (edits.length > MAX_EDIT_OPS_PER_PR) {
    return {
      allowed: false,
      reason: `Patch plan has ${edits.length} edits, exceeding max ${MAX_EDIT_OPS_PER_PR} per PR.`,
    };
  }

  const touchedFiles = new Set<string>();
  let totalChangedChars = 0;

  for (const edit of edits) {
    const pathCheck = validateTargetFilePath(edit.path, 'edit');
    if (!pathCheck.allowed) return pathCheck;

    const rel = normalizeRepoRelativePath(edit.path)!;
    const abs = resolveConfinedRepoPath(repoRoot, rel);
    if (!abs || !fs.existsSync(abs)) {
      return { allowed: false, reason: `Target file for edit does not exist: "${rel}"` };
    }
    if (!edit.oldText || typeof edit.oldText !== 'string') {
      return { allowed: false, reason: `Edit on "${rel}" must include non-empty oldText.` };
    }
    if (typeof edit.newText !== 'string') {
      return { allowed: false, reason: `Edit on "${rel}" must include string newText.` };
    }
    if (edit.oldText === edit.newText) {
      return { allowed: false, reason: `No-op edit on "${rel}" (oldText === newText).` };
    }
    if (containsPotentialSecret(edit.newText)) {
      return {
        allowed: false,
        reason: `Refused edit on "${rel}": generated content contains a secret-like credential pattern.`,
      };
    }

    const currentContent = fs.readFileSync(abs, 'utf-8');
    const firstIdx = currentContent.indexOf(edit.oldText);
    if (firstIdx === -1) {
      return {
        allowed: false,
        reason: `Edit on "${rel}" failed exact-match check: oldText was not found in current file.`,
      };
    }
    if (currentContent.indexOf(edit.oldText, firstIdx + 1) !== -1) {
      return {
        allowed: false,
        reason: `Edit on "${rel}" is ambiguous: oldText matched multiple locations.`,
      };
    }

    touchedFiles.add(rel);
    totalChangedChars += edit.oldText.length + edit.newText.length;
  }

  for (const nf of newFiles) {
    const pathCheck = validateTargetFilePath(nf.path, 'create');
    if (!pathCheck.allowed) return pathCheck;

    const rel = normalizeRepoRelativePath(nf.path)!;
    const abs = resolveConfinedRepoPath(repoRoot, rel);
    if (!abs) {
      return { allowed: false, reason: `Invalid confined path for new file: "${rel}"` };
    }
    if (fs.existsSync(abs)) {
      return { allowed: false, reason: `Cannot create "${rel}" because file already exists.` };
    }
    if (!nf.content || typeof nf.content !== 'string') {
      return { allowed: false, reason: `New file "${rel}" has empty content.` };
    }
    if (containsPotentialSecret(nf.content)) {
      return {
        allowed: false,
        reason: `Refused new file "${rel}": generated content contains a secret-like credential pattern.`,
      };
    }

    touchedFiles.add(rel);
    totalChangedChars += nf.content.length;
  }

  if (touchedFiles.size > MAX_MODIFIED_FILES_PER_PR) {
    return {
      allowed: false,
      reason: `Patch touches ${touchedFiles.size} files, exceeding max ${MAX_MODIFIED_FILES_PER_PR} files per PR (broad rewrites prohibited).`,
    };
  }
  if (totalChangedChars > MAX_TOTAL_CHANGED_CHARS) {
    return {
      allowed: false,
      reason: `Patch size (${totalChangedChars} chars) exceeds max ${MAX_TOTAL_CHANGED_CHARS} chars per PR.`,
    };
  }

  return { allowed: true };
}

export function applyValidatedPatchPlan(
  plan: GeminiPatchPlan,
  repoRoot: string
): { modifiedFiles: string[]; rollback: () => void } {
  const backups = new Map<string, string>();
  const createdFiles: string[] = [];

  try {
    for (const edit of plan.edits) {
      const rel = normalizeRepoRelativePath(edit.path)!;
      const abs = resolveConfinedRepoPath(repoRoot, rel)!;
      const current = fs.readFileSync(abs, 'utf-8');
      if (!backups.has(abs)) {
        backups.set(abs, current);
      }
      const idx = current.indexOf(edit.oldText);
      if (idx === -1) {
        throw new Error(`oldText no longer matched in ${rel} during sequential apply`);
      }
      const updated = current.slice(0, idx) + edit.newText + current.slice(idx + edit.oldText.length);
      fs.writeFileSync(abs, updated, 'utf-8');
    }

    for (const nf of plan.newFiles) {
      const rel = normalizeRepoRelativePath(nf.path)!;
      const abs = resolveConfinedRepoPath(repoRoot, rel)!;
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      fs.writeFileSync(abs, nf.content, 'utf-8');
      createdFiles.push(abs);
    }
  } catch (err) {
    for (const [abs, orig] of backups.entries()) {
      fs.writeFileSync(abs, orig, 'utf-8');
    }
    for (const abs of createdFiles) {
      fs.rmSync(abs, { force: true });
    }
    throw err;
  }

  const modifiedFiles = Array.from(
    new Set([
      ...plan.edits.map((e) => normalizeRepoRelativePath(e.path)!),
      ...plan.newFiles.map((f) => normalizeRepoRelativePath(f.path)!),
    ])
  );

  const rollback = () => {
    for (const [abs, orig] of backups.entries()) {
      fs.writeFileSync(abs, orig, 'utf-8');
    }
    for (const abs of createdFiles) {
      fs.rmSync(abs, { force: true });
    }
  };

  return { modifiedFiles, rollback };
}

// ---------------------------------------------------------------------------
// Pull Request & Issue Report Builders (Honest, Secret-Redacted)
// ---------------------------------------------------------------------------
export interface VerificationCheckSummary {
  name: string;
  passed: boolean;
  details: string;
}

export function buildPullRequestBody(params: {
  issue: Pick<GitHubIssueSummary, 'number' | 'title' | 'html_url'>;
  plan: GeminiPatchPlan;
  modifiedFiles: string[];
  modelUsed: string;
  checks: VerificationCheckSummary[];
  extraSecretsToRedact?: string[];
}): string {
  const { issue, plan, modifiedFiles, modelUsed, checks, extraSecretsToRedact = [] } = params;
  const checksMarkdown = checks
    .map((c) => `- [${c.passed ? 'x' : ' '}] **${c.name}**: ${c.details}`)
    .join('\n');
  const filesMarkdown = modifiedFiles.map((f) => `- \`${f}\``).join('\n');
  const notesMarkdown = (plan.verificationNotes || []).map((n) => `- ${n}`).join('\n');

  const rawBody = [
    `## Automated Gemini Worker Proposal`,
    ``,
    `- **Task Issue:** #${issue.number} — ${issue.title}`,
    `- **Category:** \`${plan.seoCategory}\``,
    `- **Model Used:** \`${modelUsed}\``,
    `- **Target Branch:** \`main\` (PR review required — never auto-merged or deployed to production)`,
    ``,
    `### Summary of Changes`,
    plan.summary,
    ``,
    `### Modified Files`,
    filesMarkdown,
    ``,
    `### Automated Verification Results`,
    checksMarkdown,
    ...(notesMarkdown ? [``, `### Reviewer Verification Notes`, notesMarkdown] : []),
    ``,
    `### Safety & SEO Honesty Guardrails`,
    `- Protected files (Firebase rules, authentication, API security, workflows, package manifests, secrets) were verified untouched.`,
    `- **SEO Measurement Notice:** No search ranking, impression, or traffic improvement is claimed from this PR; live impact must be measured post-merge in Google Search Console.`,
    `- Vercel Preview deployment will be generated automatically for this Pull Request. Production deployment requires explicit human merge approval.`,
    ``,
    `Ref #${issue.number}`,
  ].join('\n');

  return redactSecrets(rawBody, extraSecretsToRedact);
}

export function buildIssueReportComment(params: {
  status: 'pr_opened' | 'dry_run_passed' | 'blocked' | 'failed';
  attemptNumber: number;
  maxAttempts?: number;
  modelUsed?: string;
  branchName?: string;
  prUrl?: string;
  modifiedFiles?: string[];
  checks?: VerificationCheckSummary[];
  reason?: string;
  extraSecretsToRedact?: string[];
}): string {
  const {
    status,
    attemptNumber,
    maxAttempts = MAX_ATTEMPTS_PER_ISSUE,
    modelUsed,
    branchName,
    prUrl,
    modifiedFiles = [],
    checks = [],
    reason,
    extraSecretsToRedact = [],
  } = params;

  const headingMap: Record<typeof status, string> = {
    pr_opened: '### Gemini Worker — Pull Request Ready for Review',
    dry_run_passed: '### Gemini Worker — Dry Run Succeeded (No Push / No PR)',
    blocked: '### Gemini Worker — Task Blocked by Safety Policy',
    failed: '### Gemini Worker — Execution Failed',
  };

  const lines: string[] = [
    `${ATTEMPT_MARKER_PREFIX} ${attemptNumber} -->`,
    headingMap[status],
    '',
    `- **Attempt:** ${attemptNumber} / ${maxAttempts}`,
  ];

  if (modelUsed) lines.push(`- **Model:** \`${modelUsed}\``);
  if (branchName) lines.push(`- **Branch:** \`${branchName}\``);
  if (prUrl) lines.push(`- **Pull Request:** ${prUrl}`);
  if (reason) lines.push(`- **Details:** ${reason}`);

  if (modifiedFiles.length > 0) {
    lines.push('', '**Files Changed:**', ...modifiedFiles.map((f) => `- \`${f}\``));
  }

  if (checks.length > 0) {
    lines.push(
      '',
      '**Verification Checks:**',
      ...checks.map((c) => `- ${c.passed ? 'PASS' : 'FAIL'} — **${c.name}**: ${c.details}`)
    );
  }

  if (status === 'failed' && attemptNumber >= maxAttempts) {
    lines.push(
      '',
      `> Maximum automatic retry limit (${maxAttempts}) reached. Applied \`${WORKER_LABELS.FAILED}\` to prevent infinite retries. Fix the underlying issue and remove \`${WORKER_LABELS.FAILED}\` to re-queue.`
    );
  }

  return redactSecrets(lines.join('\n'), extraSecretsToRedact);
}
