import React, { useCallback, useEffect, useRef, useState } from 'react';

export type ScanOverlayMode = 'hero' | 'batch' | 'single';

interface CaSaarthiScanOverlayProps {
  /** Whether the overlay is currently visible (controlled by parent). */
  visible: boolean;
  /** Called when tapped (mainly for touch devices without hover) to briefly reveal underneath. */
  onDismiss: () => void;
  /** Visual story tailored to the exact box/field it covers. */
  mode: ScanOverlayMode;
  /** Use Hindi micro-labels when rendered on /hi routes. */
  hindi?: boolean;
  /** Optional rounded corner class to match parent container exactly. */
  roundedClassName?: string;
}

export interface IdleScanOverlayHandlers {
  visible: boolean;
  dismiss: () => void;
  containerProps: {
    onMouseEnter: () => void;
    onMouseLeave: () => void;
    onPointerDownCapture: () => void;
  };
}

export const CLICK_RESTORE_DELAY_MS = 20_000;

/**
 * Hover & click-driven frosted glass overlay controller (shared by hero, batch, and single modes):
 * - Cursor enters container -> immediately hides so underlying content is sharp & clickable.
 * - Click / tap inside (or dismiss) -> stays hidden while hovered, and after cursor leaves waits
 *   a full 20 seconds before gently re-appearing with the optical aurora ripple reveal.
 * - Pure hover (no click) -> smoothly returns when cursor leaves with the optical aurora ripple reveal.
 */
export function useIdleScanOverlay(
  busy: boolean,
  _restoreDelayMs = 0
): IdleScanOverlayHandlers {
  const [hovered, setHovered] = useState(false);
  const [clickSuppressed, setClickSuppressed] = useState(false);
  const hoveredRef = useRef(false);
  const clickedInSessionRef = useRef(false);
  const restoreTimerRef = useRef<number | null>(null);
  const busyRef = useRef(busy);
  busyRef.current = busy;

  const clearRestoreTimer = useCallback(() => {
    if (restoreTimerRef.current !== null && typeof window !== 'undefined') {
      window.clearTimeout(restoreTimerRef.current);
      restoreTimerRef.current = null;
    }
  }, []);

  const scheduleRestore = useCallback(() => {
    clearRestoreTimer();
    if (typeof window === 'undefined') return;
    restoreTimerRef.current = window.setTimeout(() => {
      restoreTimerRef.current = null;
      if (hoveredRef.current) return;
      clickedInSessionRef.current = false;
      setClickSuppressed(false);
    }, CLICK_RESTORE_DELAY_MS);
  }, [clearRestoreTimer]);

  const dismiss = useCallback(() => {
    clickedInSessionRef.current = true;
    setClickSuppressed(true);
    clearRestoreTimer();
    if (!hoveredRef.current) {
      scheduleRestore();
    }
  }, [clearRestoreTimer, scheduleRestore]);

  useEffect(() => {
    return () => clearRestoreTimer();
  }, [clearRestoreTimer]);

  const onMouseEnter = useCallback(() => {
    hoveredRef.current = true;
    setHovered(true);
    clearRestoreTimer();
  }, [clearRestoreTimer]);

  const onMouseLeave = useCallback(() => {
    hoveredRef.current = false;
    setHovered(false);
    if (clickedInSessionRef.current) {
      // Wait a full 20 seconds after clicking & moving cursor away before slowly reconnecting
      setClickSuppressed(true);
      scheduleRestore();
      return;
    }
    setClickSuppressed(false);
    clearRestoreTimer();
  }, [clearRestoreTimer, scheduleRestore]);

  const onPointerDownCapture = useCallback(() => {
    clickedInSessionRef.current = true;
    setClickSuppressed(true);
    clearRestoreTimer();
    if (!hoveredRef.current) {
      scheduleRestore();
    }
  }, [clearRestoreTimer, scheduleRestore]);

  return {
    visible: !busy && !hovered && !clickSuppressed,
    dismiss,
    containerProps: {
      onMouseEnter,
      onMouseLeave,
      onPointerDownCapture,
    },
  };
}

interface DriftParticle {
  x: number;
  y: number;
  r: number;
  vx: number;
  vy: number;
  phase: number;
  alpha: number;
  color: string;
  glyph?: string;
}

const MAX_DPR = 2;
const CYCLE_SECONDS = 6.2;
const SIDE_CONNECT_SECONDS = 3.4;

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function easeOutCubic(t: number): number {
  const c = clamp01(t);
  return 1 - (1 - c) * (1 - c) * (1 - c);
}

function easeInOutQuad(t: number): number {
  const c = clamp01(t);
  return c < 0.5 ? 2 * c * c : 1 - Math.pow(-2 * c + 2, 2) / 2;
}

function easeInOutCubic(t: number): number {
  const c = clamp01(t);
  return c < 0.5 ? 4 * c * c * c : 1 - Math.pow(-2 * c + 2, 3) / 2;
}

function segment(progress: number, start: number, end: number): number {
  if (end <= start) return progress >= end ? 1 : 0;
  return clamp01((progress - start) / (end - start));
}

function isDocumentDark(): boolean {
  if (typeof document === 'undefined') return false;
  const root = document.documentElement;
  return root.getAttribute('data-theme') === 'dark' || root.classList.contains('dark');
}

function createParticles(mode: ScanOverlayMode, isDark: boolean): DriftParticle[] {
  const colors = isDark
    ? ['#7dd3fc', '#5eead4', '#a5b4fc', '#fcd34d']
    : ['#0284c7', '#0d9488', '#4f46e5', '#d97706'];
  const glyphs =
    mode === 'batch' ? ['PDF', 'XLS', '₹'] : mode === 'single' ? ['₹', '%', 'HSN'] : ['₹', '%', '✓'];
  const list: DriftParticle[] = [];
  for (let i = 0; i < 14; i++) {
    const r1 = ((i * 9301 + 49297) % 233280) / 233280;
    const r2 = ((i * 4129 + 1237) % 1000) / 1000;
    const r3 = ((i * 2713 + 811) % 1000) / 1000;
    const isGlyph = i % 5 === 0 && i / 5 < glyphs.length;
    list.push({
      x: r1,
      y: 0.1 + r2 * 0.8,
      r: isGlyph ? 8 + r3 * 1.5 : 1 + r3 * 1.4,
      vx: (r3 - 0.5) * 0.012,
      vy: 0.004 + r2 * 0.008,
      phase: r1 * Math.PI * 2,
      alpha: isDark
        ? isGlyph ? 0.24 + r3 * 0.1 : 0.2 + r3 * 0.24
        : isGlyph ? 0.34 + r3 * 0.12 : 0.24 + r3 * 0.2,
      color: colors[i % colors.length],
      glyph: isGlyph ? glyphs[Math.floor(i / 5)] : undefined,
    });
  }
  return list;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function drawProgressLine(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y: number,
  x2: number,
  t: number
) {
  const e = easeOutCubic(t);
  if (e <= 0.01) return;
  const endX = x1 + (x2 - x1) * e;
  ctx.beginPath();
  ctx.moveTo(x1, y);
  ctx.lineTo(endX, y);
  ctx.stroke();
}

function drawProgressCurve(
  ctx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  cx: number,
  cy: number,
  x1: number,
  y1: number,
  t: number,
  color: string,
  lineWidth: number,
  tipColor = '#e0f2fe'
) {
  const e = easeInOutQuad(t);
  if (e <= 0.01) return;
  const steps = 18;
  const maxStep = Math.max(1, Math.round(steps * e));
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = lineWidth;
  ctx.lineCap = 'round';
  ctx.beginPath();
  let tipX = x0;
  let tipY = y0;
  for (let i = 0; i <= maxStep; i++) {
    const s = i / steps;
    const inv = 1 - s;
    const px = inv * inv * x0 + 2 * inv * s * cx + s * s * x1;
    const py = inv * inv * y0 + 2 * inv * s * cy + s * s * y1;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
    tipX = px;
    tipY = py;
  }
  ctx.stroke();

  if (e > 0.04 && e < 0.96) {
    ctx.fillStyle = tipColor;
    ctx.beginPath();
    ctx.arc(tipX, tipY, 2.5, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

/**
 * Theme-aware frosted glass tint paired with backdrop-blur:
 * - Light mode: airy translucent white-teal frost so dropzones stay bright, clean, and crisp.
 * - Dark mode: deep navy-cyan frosted glass matching dark surfaces.
 */
function buildStaticLayer(
  width: number,
  height: number,
  dpr: number,
  isDark: boolean
): HTMLCanvasElement {
  const off = document.createElement('canvas');
  off.width = Math.max(1, Math.round(width * dpr));
  off.height = Math.max(1, Math.round(height * dpr));
  const ctx = off.getContext('2d');
  if (!ctx) return off;

  ctx.scale(dpr, dpr);

  const bg = ctx.createLinearGradient(0, 0, width, height);
  if (isDark) {
    bg.addColorStop(0, 'rgba(8, 28, 44, 0.56)');
    bg.addColorStop(0.5, 'rgba(11, 35, 52, 0.44)');
    bg.addColorStop(1, 'rgba(8, 25, 40, 0.58)');
  } else {
    bg.addColorStop(0, 'rgba(248, 252, 255, 0.88)');
    bg.addColorStop(0.5, 'rgba(240, 249, 255, 0.82)');
    bg.addColorStop(1, 'rgba(236, 253, 245, 0.88)');
  }
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);

  // Soft glow pools along the frosted rim
  const pools = isDark
    ? [
        { x: width * 0.06, y: 0, r: width * 0.30, c: 'rgba(56, 189, 248, 0.20)' },
        { x: width * 0.94, y: height, r: width * 0.30, c: 'rgba(45, 212, 191, 0.18)' },
        { x: width * 0.5, y: height * 0.5, r: width * 0.34, c: 'rgba(99, 102, 241, 0.09)' },
      ]
    : [
        { x: width * 0.08, y: 0, r: width * 0.32, c: 'rgba(14, 165, 233, 0.14)' },
        { x: width * 0.92, y: height, r: width * 0.32, c: 'rgba(20, 184, 166, 0.13)' },
        { x: width * 0.5, y: height * 0.5, r: width * 0.36, c: 'rgba(99, 102, 241, 0.07)' },
      ];
  for (const p of pools) {
    const rg = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.r);
    rg.addColorStop(0, p.c);
    rg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = rg;
    ctx.fillRect(0, 0, width, height);
  }

  // Subtle corner diagonal frost lines
  ctx.strokeStyle = isDark ? 'rgba(186, 238, 255, 0.18)' : 'rgba(14, 116, 144, 0.16)';
  ctx.lineWidth = 0.85;
  ctx.beginPath();
  ctx.moveTo(0, height * 0.28);
  ctx.lineTo(width * 0.12, 0);
  ctx.moveTo(width, height * 0.72);
  ctx.lineTo(width * 0.88, height);
  ctx.stroke();

  // Crisp corner viewfinder brackets
  const bLen = Math.min(13, Math.max(8, height * 0.11));
  const pad = 7;
  ctx.strokeStyle = isDark ? 'rgba(125, 211, 252, 0.68)' : 'rgba(15, 118, 110, 0.62)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(pad, pad + bLen);
  ctx.lineTo(pad, pad);
  ctx.lineTo(pad + bLen, pad);
  ctx.moveTo(width - pad - bLen, pad);
  ctx.lineTo(width - pad, pad);
  ctx.lineTo(width - pad, pad + bLen);
  ctx.moveTo(pad, height - pad - bLen);
  ctx.lineTo(pad, height - pad);
  ctx.lineTo(pad + bLen, height - pad);
  ctx.moveTo(width - pad - bLen, height - pad);
  ctx.lineTo(width - pad, height - pad);
  ctx.lineTo(width - pad, height - pad - bLen);
  ctx.stroke();

  // Top & bottom glossy edge seal
  const topLine = ctx.createLinearGradient(0, 0, width, 0);
  if (isDark) {
    topLine.addColorStop(0, 'rgba(56, 189, 248, 0.12)');
    topLine.addColorStop(0.32, 'rgba(224, 242, 254, 0.56)');
    topLine.addColorStop(0.68, 'rgba(94, 234, 212, 0.48)');
    topLine.addColorStop(1, 'rgba(56, 189, 248, 0.12)');
  } else {
    topLine.addColorStop(0, 'rgba(2, 132, 199, 0.12)');
    topLine.addColorStop(0.32, 'rgba(2, 132, 199, 0.42)');
    topLine.addColorStop(0.68, 'rgba(13, 148, 136, 0.42)');
    topLine.addColorStop(1, 'rgba(99, 102, 241, 0.12)');
  }
  ctx.fillStyle = topLine;
  ctx.fillRect(0, 0, width, 1.5);
  ctx.fillRect(0, height - 1.5, width, 1.5);

  return off;
}

function drawOutputChips(
  ctx: CanvasRenderingContext2D,
  chips: Array<{ t: number; y: number; border: string; dot: string; text: string }>,
  chipX: number,
  chipW: number,
  chipH: number,
  width: number,
  cycleFade: number,
  isDark: boolean
) {
  const fontSize = Math.max(9.5, Math.min(10.5, chipH * 0.5));
  ctx.font = `600 ${fontSize}px "JetBrains Mono", ui-monospace, monospace`;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';

  for (const chip of chips) {
    const e = easeOutCubic(chip.t);
    if (e <= 0.02 || chipX >= width - 14) continue;
    const slideX = (1 - e) * 6;
    ctx.save();
    ctx.globalAlpha = cycleFade * e;
    drawRoundedRect(ctx, chipX + slideX, chip.y, chipW, chipH, 6);
    if (!isDark) {
      ctx.shadowColor = 'rgba(15, 23, 42, 0.10)';
      ctx.shadowBlur = 7;
      ctx.shadowOffsetY = 2;
    }
    ctx.fillStyle = isDark ? 'rgba(7, 23, 36, 0.82)' : 'rgba(255, 255, 255, 0.96)';
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;
    ctx.strokeStyle = chip.border;
    ctx.lineWidth = 1.15;
    ctx.stroke();

    ctx.fillStyle = chip.dot;
    ctx.fillRect(chipX + slideX + 7, chip.y + chipH * 0.5 - 2, 4.5, 4.5);

    ctx.fillStyle = isDark ? 'rgba(240, 249, 255, 0.96)' : 'rgba(15, 23, 42, 0.92)';
    ctx.fillText(chip.text, chipX + slideX + 16, chip.y + chipH * 0.5 + 0.5, chipW - 22);
    ctx.restore();
  }
}

export const CaSaarthiScanOverlay: React.FC<CaSaarthiScanOverlayProps> = ({
  visible,
  onDismiss,
  mode,
  hindi = false,
  roundedClassName = 'rounded-xl',
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const hasHiddenOnceRef = useRef(false);
  const [shouldRender, setShouldRender] = useState(visible);
  const [shown, setShown] = useState(visible);
  const [isDark, setIsDark] = useState<boolean>(() => isDocumentDark());

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const sync = () => setIsDark(isDocumentDark());
    sync();
    const mo = new MutationObserver(sync);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'class'] });
    return () => mo.disconnect();
  }, []);

  useEffect(() => {
    if (visible) {
      setShouldRender(true);
      setShown(true);
      return;
    }

    hasHiddenOnceRef.current = true;
    setShown(false);
    const timer = window.setTimeout(() => setShouldRender(false), 220);
    return () => window.clearTimeout(timer);
  }, [visible]);

  useEffect(() => {
    if (!shouldRender) return;
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas || typeof window === 'undefined') return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    const particles = createParticles(mode, isDark);

    let width = container.clientWidth || 320;
    let height = container.clientHeight || 110;
    let dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
    let backdrop = buildStaticLayer(width, height, dpr, isDark);

    let rafId: number | null = null;
    let isInView = true;
    let isPageVisible = !document.hidden;
    let lastTs = 0;

    // On return after hover/click leave, awaken the frosted glass lens with an aurora iris ripple reveal
    let connectTime = reducedMotion || !hasHiddenOnceRef.current ? SIDE_CONNECT_SECONDS : 0;
    let elapsed = reducedMotion
      ? CYCLE_SECONDS * 0.72
      : hasHiddenOnceRef.current
      ? CYCLE_SECONDS * 0.34
      : CYCLE_SECONDS * 0.54;

    const resize = () => {
      width = container.clientWidth || 320;
      height = container.clientHeight || 110;
      dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
      canvas.width = Math.max(1, Math.round(width * dpr));
      canvas.height = Math.max(1, Math.round(height * dpr));
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      backdrop = buildStaticLayer(width, height, dpr, isDark);
    };

    const drawFrame = (dt: number) => {
      if (dt > 0) {
        if (connectTime < SIDE_CONNECT_SECONDS) {
          connectTime = Math.min(SIDE_CONNECT_SECONDS, connectTime + dt);
          // Keep inner scan drifting smoothly as the aurora ripple awakens the glass
          elapsed += dt * 0.35;
        } else {
          elapsed += dt;
        }
      }

      const connectRaw = clamp01(connectTime / SIDE_CONNECT_SECONDS);
      const isConnecting = connectRaw < 1;

      const cyclePos = (elapsed % CYCLE_SECONDS) / CYCLE_SECONDS;
      const cycleFade =
        cyclePos > 0.89
          ? 1 - easeInOutQuad(segment(cyclePos, 0.89, 1))
          : easeOutCubic(segment(cyclePos, 0, 0.06));

      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);

      const renderPanelContent = (targetCtx: CanvasRenderingContext2D) => {
        // Balanced frosted glass backdrop (soft blurred text underneath, clean contrast above)
        targetCtx.drawImage(backdrop, 0, 0, width, height);

        // Subtle floating domain micro-particles (positions updated once per frame below)
        for (const p of particles) {
          const twinkle = 0.72 + Math.sin(elapsed * 2 + p.phase) * 0.28;
          targetCtx.globalAlpha = p.alpha * twinkle;
          targetCtx.fillStyle = p.color;
          if (p.glyph) {
            targetCtx.font = `700 ${p.r}px "JetBrains Mono", ui-monospace, monospace`;
            targetCtx.textAlign = 'center';
            targetCtx.textBaseline = 'middle';
            targetCtx.fillText(p.glyph, p.x * width, p.y * height);
          } else {
            targetCtx.beginPath();
            targetCtx.arc(p.x * width, p.y * height, p.r, 0, Math.PI * 2);
            targetCtx.fill();
          }
        }
        targetCtx.globalAlpha = 1;
      };

      const drawScene = () => {
        renderPanelContent(ctx);

      const isNarrow = width < 380;
      const padX = Math.max(16, Math.min(34, width * 0.055));

      const tDoc = segment(cyclePos, 0.04, 0.30);
      const tScan = segment(cyclePos, 0.24, 0.56);
      const tArc1 = segment(cyclePos, 0.34, 0.54);
      const tArc2 = segment(cyclePos, 0.42, 0.62);
      const tArc3 = segment(cyclePos, 0.50, 0.70);
      const tChip1 = segment(cyclePos, 0.48, 0.62);
      const tChip2 = segment(cyclePos, 0.56, 0.70);
      const tChip3 = segment(cyclePos, 0.64, 0.78);

      ctx.save();
      ctx.globalAlpha = cycleFade;

      const docFill = isDark ? 'rgba(8, 28, 44, 0.74)' : 'rgba(255, 255, 255, 0.96)';
      const lineMuted = isDark ? 'rgba(226, 242, 252, 0.50)' : 'rgba(100, 116, 139, 0.45)';
      const tipColor = isDark ? '#e0f2fe' : '#0d9488';
      const strokeTeal = isDark ? 'rgba(45, 212, 191, 0.92)' : 'rgba(13, 148, 136, 0.92)';
      const strokeAmber = isDark ? 'rgba(251, 191, 36, 0.85)' : 'rgba(217, 119, 6, 0.88)';
      const strokeEmerald = isDark ? 'rgba(52, 211, 153, 0.92)' : 'rgba(5, 150, 105, 0.92)';
      const strokeSky = isDark ? 'rgba(125, 211, 252, 0.88)' : 'rgba(2, 132, 199, 0.84)';
      const beamLine = isDark ? 'rgba(165, 243, 252, 0.96)' : 'rgba(8, 145, 178, 0.95)';
      const beamMid = isDark ? 'rgba(34, 211, 238, 0.45)' : 'rgba(6, 182, 212, 0.34)';

      if (mode === 'batch') {
        const docH = Math.max(40, Math.min(54, height * 0.56));
        const docW = Math.round(docH * 0.78);
        const stackBaseX = padX + (isNarrow ? 0 : width * 0.03);
        const stackBaseY = (height - docH) * 0.5;

        const chipW = Math.min(isNarrow ? 120 : 150, Math.max(106, width * 0.25));
        const chipH = Math.max(16, Math.min(21, (height - 28) / 3));
        const chipGap = Math.max(5, Math.min(7, (height - 20 - chipH * 3) / 2));
        const chipBlockH = chipH * 3 + chipGap * 2;
        const chipStartY = (height - chipBlockH) * 0.5;
        const chipX = Math.max(
          stackBaseX + docW + 44,
          width - padX - chipW - (isNarrow ? 0 : width * 0.02)
        );

        const labels = ['PDF', 'JPG', 'PNG'];
        const borderColors = isDark
          ? [
              'rgba(129, 140, 248, 0.82)',
              'rgba(56, 189, 248, 0.86)',
              'rgba(45, 212, 191, 0.92)',
            ]
          : [
              'rgba(79, 70, 229, 0.80)',
              'rgba(2, 132, 199, 0.84)',
              'rgba(13, 148, 136, 0.88)',
            ];
        const offsets = [
          { dx: 0, dy: -6 },
          { dx: 15, dy: 0 },
          { dx: 30, dy: 6 },
        ];

        offsets.forEach((off, idx) => {
          const itemT = segment(tDoc, idx * 0.16, 0.55 + idx * 0.18);
          if (itemT <= 0.02) return;
          const e = easeOutCubic(itemT);
          const x = stackBaseX + off.dx * e;
          const y = stackBaseY + off.dy * e;

          ctx.save();
          ctx.globalAlpha = cycleFade * e;
          drawRoundedRect(ctx, x, y, docW, docH, 5);
          if (!isDark) {
            ctx.shadowColor = 'rgba(15, 23, 42, 0.10)';
            ctx.shadowBlur = 8;
            ctx.shadowOffsetY = 2;
          }
          ctx.fillStyle = docFill;
          ctx.fill();
          ctx.shadowColor = 'transparent';
          ctx.shadowBlur = 0;
          ctx.shadowOffsetY = 0;
          ctx.strokeStyle = borderColors[idx];
          ctx.lineWidth = 1.25;
          ctx.stroke();

          ctx.font = `700 8px "JetBrains Mono", monospace`;
          ctx.fillStyle = borderColors[idx];
          ctx.textBaseline = 'top';
          ctx.textAlign = 'left';
          ctx.fillText(labels[idx], x + 5, y + 5);

          ctx.strokeStyle = lineMuted;
          ctx.lineWidth = 1.1;
          drawProgressLine(ctx, x + 5, y + 19, x + docW - 6, itemT);
          drawProgressLine(ctx, x + 5, y + 26, x + docW - 10, itemT);
          drawProgressLine(ctx, x + 5, y + 33, x + docW - 7, itemT);
          ctx.restore();
        });

        const emitX = stackBaseX + 30 + docW;
        if (chipX > emitX + 12) {
          const midX = (emitX + chipX) * 0.5;
          drawProgressCurve(
            ctx,
            stackBaseX + docW,
            stackBaseY - 6 + docH * 0.3,
            midX - 8,
            stackBaseY - 12,
            chipX - 2,
            chipStartY + chipH * 0.5,
            tArc1,
            isDark ? 'rgba(129, 140, 248, 0.78)' : 'rgba(79, 70, 229, 0.72)',
            1.35,
            tipColor
          );
          drawProgressCurve(
            ctx,
            stackBaseX + 15 + docW,
            stackBaseY + docH * 0.5,
            midX,
            height * 0.5,
            chipX - 2,
            chipStartY + chipH + chipGap + chipH * 0.5,
            tArc2,
            isDark ? 'rgba(56, 189, 248, 0.80)' : 'rgba(2, 132, 199, 0.76)',
            1.35,
            tipColor
          );
          drawProgressCurve(
            ctx,
            emitX,
            stackBaseY + 6 + docH * 0.72,
            midX + 6,
            stackBaseY + docH + 14,
            chipX - 2,
            chipStartY + (chipH + chipGap) * 2 + chipH * 0.5,
            tArc3,
            isDark ? 'rgba(52, 211, 153, 0.84)' : 'rgba(5, 150, 105, 0.78)',
            1.4,
            tipColor
          );
        }

        if (tScan > 0 && tScan < 1) {
          const beamX = stackBaseX + (docW + 34) * easeInOutQuad(tScan);
          const g = ctx.createLinearGradient(beamX - 10, 0, beamX + 4, 0);
          g.addColorStop(0, 'rgba(6, 182, 212, 0)');
          g.addColorStop(0.75, beamMid);
          g.addColorStop(1, 'rgba(6, 182, 212, 0)');
          ctx.fillStyle = g;
          ctx.fillRect(beamX - 10, stackBaseY - 10, 14, docH + 20);
          ctx.strokeStyle = beamLine;
          ctx.lineWidth = 1.25;
          ctx.beginPath();
          ctx.moveTo(beamX, stackBaseY - 8);
          ctx.lineTo(beamX, stackBaseY + docH + 8);
          ctx.stroke();
        }

        drawOutputChips(
          ctx,
          [
            {
              t: tChip1,
              y: chipStartY,
              border: isDark ? 'rgba(129, 140, 248, 0.70)' : 'rgba(79, 70, 229, 0.55)',
              dot: isDark ? '#818cf8' : '#4f46e5',
              text: 'PDF · 1–10 Pages',
            },
            {
              t: tChip2,
              y: chipStartY + chipH + chipGap,
              border: isDark ? 'rgba(56, 189, 248, 0.70)' : 'rgba(2, 132, 199, 0.55)',
              dot: isDark ? '#38bdf8' : '#0284c7',
              text: 'Batch Queue',
            },
            {
              t: tChip3,
              y: chipStartY + (chipH + chipGap) * 2,
              border: isDark ? 'rgba(52, 211, 153, 0.72)' : 'rgba(5, 150, 105, 0.55)',
              dot: isDark ? '#34d399' : '#059669',
              text: 'Master Excel',
            },
          ],
          chipX,
          chipW,
          chipH,
          width,
          cycleFade,
          isDark
        );
      } else if (mode === 'single') {
        const invH = Math.max(66, Math.min(110, height * 0.66));
        const invW = Math.round(invH * 0.78);
        const invX = padX + (isNarrow ? 0 : width * 0.04);
        const invY = (height - invH) * 0.5;

        const chipW = Math.min(isNarrow ? 124 : 156, Math.max(112, width * 0.36));
        const chipH = Math.max(18, Math.min(24, (invH - 12) / 3));
        const chipGap = Math.max(6, (invH - chipH * 3) / 2);
        const chipX = Math.max(invX + invW + 26, width - padX - chipW - (isNarrow ? 0 : width * 0.04));

        if (tDoc > 0.01) {
          ctx.save();
          drawRoundedRect(ctx, invX, invY, invW, invH, 7);
          if (!isDark) {
            ctx.shadowColor = 'rgba(15, 23, 42, 0.11)';
            ctx.shadowBlur = 10;
            ctx.shadowOffsetY = 3;
          }
          ctx.fillStyle = isDark
            ? `rgba(8, 28, 44, ${(easeOutCubic(tDoc) * 0.72).toFixed(3)})`
            : `rgba(255, 255, 255, ${(easeOutCubic(tDoc) * 0.96).toFixed(3)})`;
          ctx.fill();
          ctx.restore();

          const perimeter = (invW + invH) * 2;
          ctx.save();
          drawRoundedRect(ctx, invX, invY, invW, invH, 7);
          ctx.strokeStyle = strokeSky;
          ctx.lineWidth = 1.35;
          ctx.setLineDash([perimeter * easeOutCubic(tDoc), perimeter]);
          ctx.stroke();
          ctx.restore();

          ctx.strokeStyle = strokeTeal;
          ctx.lineWidth = 2.6;
          ctx.lineCap = 'round';
          drawProgressLine(ctx, invX + 9, invY + 12, invX + invW * 0.62, segment(tDoc, 0.14, 0.46));

          ctx.strokeStyle = strokeAmber;
          ctx.lineWidth = 1.5;
          drawProgressLine(ctx, invX + 9, invY + 22, invX + invW - 10, segment(tDoc, 0.25, 0.56));

          ctx.strokeStyle = lineMuted;
          ctx.lineWidth = 1.2;
          [0.36, 0.49, 0.62, 0.75].forEach((ratio, idx) => {
            drawProgressLine(
              ctx,
              invX + 9,
              invY + invH * ratio,
              invX + invW - 10 - (idx % 2 === 1 ? 10 : 0),
              segment(tDoc, 0.34 + idx * 0.08, 0.72 + idx * 0.07)
            );
          });

          ctx.strokeStyle = strokeEmerald;
          ctx.lineWidth = 2.2;
          drawProgressLine(ctx, invX + invW * 0.36, invY + invH - 11, invX + invW - 9, segment(tDoc, 0.66, 1));
        }

        if (tScan > 0 && tScan < 1) {
          const scanY = invY + 5 + (invH - 10) * easeInOutQuad(tScan);
          const beamGlow = ctx.createLinearGradient(0, scanY - 14, 0, scanY + 6);
          beamGlow.addColorStop(0, 'rgba(6, 182, 212, 0)');
          beamGlow.addColorStop(0.75, beamMid);
          beamGlow.addColorStop(1, 'rgba(6, 182, 212, 0)');
          ctx.fillStyle = beamGlow;
          ctx.fillRect(invX + 1, Math.max(invY, scanY - 14), invW - 2, 18);

          ctx.strokeStyle = beamLine;
          ctx.lineWidth = 1.65;
          ctx.beginPath();
          ctx.moveTo(invX + 2, scanY);
          ctx.lineTo(invX + invW - 2, scanY);
          ctx.stroke();
        }

        const rightMidX = invX + invW;
        const chipYs = [
          invY + chipH * 0.5,
          invY + chipH + chipGap + chipH * 0.5,
          invY + (chipH + chipGap) * 2 + chipH * 0.5,
        ];
        if (chipX > rightMidX + 10) {
          const midX = (rightMidX + chipX) * 0.5;
          drawProgressCurve(
            ctx,
            rightMidX + 1,
            invY + 22,
            midX,
            invY - 6,
            chipX - 2,
            chipYs[0],
            tArc1,
            isDark ? 'rgba(251, 191, 36, 0.80)' : 'rgba(217, 119, 6, 0.78)',
            1.35,
            tipColor
          );
          drawProgressCurve(
            ctx,
            rightMidX + 1,
            invY + invH * 0.52,
            midX + 4,
            invY + invH * 0.64,
            chipX - 2,
            chipYs[1],
            tArc2,
            isDark ? 'rgba(56, 189, 248, 0.80)' : 'rgba(2, 132, 199, 0.78)',
            1.35,
            tipColor
          );
          drawProgressCurve(
            ctx,
            rightMidX + 1,
            invY + invH - 11,
            midX,
            invY + invH + 8,
            chipX - 2,
            chipYs[2],
            tArc3,
            isDark ? 'rgba(52, 211, 153, 0.82)' : 'rgba(5, 150, 105, 0.78)',
            1.35,
            tipColor
          );
        }

        drawOutputChips(
          ctx,
          [
            {
              t: tChip1,
              y: invY,
              border: isDark ? 'rgba(251, 191, 36, 0.70)' : 'rgba(217, 119, 6, 0.58)',
              dot: isDark ? '#fbbf24' : '#d97706',
              text: 'Invoice # & Date',
            },
            {
              t: tChip2,
              y: invY + chipH + chipGap,
              border: isDark ? 'rgba(56, 189, 248, 0.70)' : 'rgba(2, 132, 199, 0.58)',
              dot: isDark ? '#38bdf8' : '#0284c7',
              text: 'HSN & Tax Split',
            },
            {
              t: tChip3,
              y: invY + (chipH + chipGap) * 2,
              border: isDark ? 'rgba(52, 211, 153, 0.72)' : 'rgba(5, 150, 105, 0.58)',
              dot: isDark ? '#34d399' : '#059669',
              text: 'Exact Text OCR',
            },
          ],
          chipX,
          chipW,
          chipH,
          width,
          cycleFade,
          isDark
        );
      } else {
        const invH = Math.max(54, Math.min(72, height * 0.68));
        const invW = Math.min(isNarrow ? 58 : 80, invH * 0.82);
        const invX = isNarrow ? padX : padX + width * 0.03;
        const invY = (height - invH) * 0.5;

        const chipW = Math.min(
          isNarrow ? width - invX - invW - padX - 18 : 148,
          Math.max(108, width * 0.35)
        );
        const chipH = Math.max(16, Math.min(22, (invH - 12) / 3));
        const chipGap = Math.max(5, (invH - chipH * 3) / 2);
        const chipX = Math.max(
          invX + invW + 22,
          width - padX - chipW - (isNarrow ? 0 : width * 0.03)
        );

        if (tDoc > 0.01) {
          ctx.save();
          drawRoundedRect(ctx, invX, invY, invW, invH, 7);
          if (!isDark) {
            ctx.shadowColor = 'rgba(15, 23, 42, 0.11)';
            ctx.shadowBlur = 9;
            ctx.shadowOffsetY = 2;
          }
          ctx.fillStyle = isDark
            ? `rgba(8, 28, 44, ${(easeOutCubic(tDoc) * 0.72).toFixed(3)})`
            : `rgba(255, 255, 255, ${(easeOutCubic(tDoc) * 0.96).toFixed(3)})`;
          ctx.fill();
          ctx.restore();

          const perimeter = (invW + invH) * 2;
          ctx.save();
          drawRoundedRect(ctx, invX, invY, invW, invH, 7);
          ctx.strokeStyle = strokeSky;
          ctx.lineWidth = 1.3;
          ctx.setLineDash([perimeter * easeOutCubic(tDoc), perimeter]);
          ctx.stroke();
          ctx.restore();

          ctx.strokeStyle = strokeTeal;
          ctx.lineWidth = 2.4;
          ctx.lineCap = 'round';
          drawProgressLine(ctx, invX + 8, invY + 11, invX + invW * 0.62, segment(tDoc, 0.15, 0.5));

          ctx.strokeStyle = strokeAmber;
          ctx.lineWidth = 1.4;
          drawProgressLine(ctx, invX + 8, invY + 19, invX + invW - 10, segment(tDoc, 0.28, 0.62));

          ctx.strokeStyle = lineMuted;
          ctx.lineWidth = 1.2;
          [0.43, 0.57, 0.71].forEach((ratio, idx) => {
            drawProgressLine(
              ctx,
              invX + 8,
              invY + invH * ratio,
              invX + invW - 10 - (idx === 1 ? 8 : 0),
              segment(tDoc, 0.38 + idx * 0.1, 0.75 + idx * 0.08)
            );
          });

          ctx.strokeStyle = strokeEmerald;
          ctx.lineWidth = 2;
          drawProgressLine(ctx, invX + invW * 0.38, invY + invH - 9, invX + invW - 8, segment(tDoc, 0.68, 1));
        }

        if (tScan > 0 && tScan < 1) {
          const scanY = invY + 4 + (invH - 8) * easeInOutQuad(tScan);
          const beamGlow = ctx.createLinearGradient(0, scanY - 12, 0, scanY + 6);
          beamGlow.addColorStop(0, 'rgba(6, 182, 212, 0)');
          beamGlow.addColorStop(0.75, beamMid);
          beamGlow.addColorStop(1, 'rgba(6, 182, 212, 0)');
          ctx.fillStyle = beamGlow;
          ctx.fillRect(invX + 1, Math.max(invY, scanY - 12), invW - 2, 16);

          ctx.strokeStyle = beamLine;
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(invX + 2, scanY);
          ctx.lineTo(invX + invW - 2, scanY);
          ctx.stroke();
        }

        const rightMidX = invX + invW;
        const chipYs = [
          invY + chipH * 0.5,
          invY + chipH + chipGap + chipH * 0.5,
          invY + (chipH + chipGap) * 2 + chipH * 0.5,
        ];
        if (chipX > rightMidX + 10) {
          const midX = (rightMidX + chipX) * 0.5;
          drawProgressCurve(
            ctx,
            rightMidX + 1,
            invY + 19,
            midX,
            invY - 6,
            chipX - 2,
            chipYs[0],
            tArc1,
            isDark ? 'rgba(103, 232, 249, 0.80)' : 'rgba(8, 145, 178, 0.78)',
            1.3,
            tipColor
          );
          drawProgressCurve(
            ctx,
            rightMidX + 1,
            invY + invH * 0.52,
            midX + 4,
            invY + invH * 0.66,
            chipX - 2,
            chipYs[1],
            tArc2,
            isDark ? 'rgba(110, 231, 183, 0.80)' : 'rgba(5, 150, 105, 0.78)',
            1.3,
            tipColor
          );
          drawProgressCurve(
            ctx,
            rightMidX + 1,
            invY + invH - 9,
            midX,
            invY + invH + 8,
            chipX - 2,
            chipYs[2],
            tArc3,
            isDark ? 'rgba(165, 180, 252, 0.80)' : 'rgba(79, 70, 229, 0.76)',
            1.3,
            tipColor
          );
        }

        drawOutputChips(
          ctx,
          [
            {
              t: tChip1,
              y: invY,
              border: isDark ? 'rgba(45, 212, 191, 0.70)' : 'rgba(13, 148, 136, 0.56)',
              dot: isDark ? '#2dd4bf' : '#0d9488',
              text: hindi ? 'GSTIN ✓ Mod-36' : 'GSTIN · Mod-36 ✓',
            },
            {
              t: tChip2,
              y: invY + chipH + chipGap,
              border: isDark ? 'rgba(52, 211, 153, 0.70)' : 'rgba(5, 150, 105, 0.56)',
              dot: isDark ? '#34d399' : '#059669',
              text: 'TallyPrime XML',
            },
            {
              t: tChip3,
              y: invY + (chipH + chipGap) * 2,
              border: isDark ? 'rgba(129, 140, 248, 0.72)' : 'rgba(79, 70, 229, 0.56)',
              dot: isDark ? '#818cf8' : '#4f46e5',
              text: hindi ? 'GSTR-2B मिलान' : 'GSTR-2B Match',
            },
          ],
          chipX,
          chipW,
          chipH,
          width,
          cycleFade,
          isDark
        );
      }

        ctx.restore();
      };

      // Update particle drift once per frame
      if (dt > 0) {
        for (const p of particles) {
          p.x = (p.x + p.vx * dt + 1) % 1;
          p.y = (p.y + p.vy * dt) % 1;
        }
      }

      if (!isConnecting) {
        ctx.save();
        ctx.scale(dpr, dpr);
        drawScene();
        ctx.restore();
      } else {
        // Signature optical aurora ripple reveal:
        // 1. Living iris light wave expands organically from center with cyan -> emerald -> indigo rim
        // 2. Trailing echo ring + softly rotating precision aperture arcs at the heart
        // 3. Soft corner lock-on pings as the wave kisses each corner
        // 4. Silky diagonal crystal prism sheen polishing the freshly awakened frosted glass
        const t = connectRaw;
        const waveT = segment(t, 0.04, 0.80);
        const waveEase = easeInOutCubic(waveT);
        const sceneFade = easeOutCubic(segment(t, 0.06, 0.42));
        const halfW = width * 0.5;
        const halfH = height * 0.5;
        const maxR = Math.hypot(halfW, halfH) * 1.12;
        const waveR = Math.max(2, maxR * waveEase);
        const rx = waveR * (1 + (width > height ? 0.14 * (1 - waveEase) : 0));
        const ry = waveR * (1 + (height > width ? 0.14 * (1 - waveEase) : 0));

        ctx.save();
        ctx.scale(dpr, dpr);

        // Soft ambient breathing glow bed behind the expanding wave (makes dark boxes feel alive immediately)
        const bedAlpha = Math.sin(clamp01(t / 0.85) * Math.PI) * 0.32;
        if (bedAlpha > 0.01) {
          const bedG = ctx.createRadialGradient(halfW, halfH, 0, halfW, halfH, Math.max(24, rx * 1.25));
          bedG.addColorStop(0, `rgba(56, 189, 248, ${(bedAlpha * 0.85).toFixed(3)})`);
          bedG.addColorStop(0.5, `rgba(45, 212, 191, ${(bedAlpha * 0.45).toFixed(3)})`);
          bedG.addColorStop(1, 'rgba(99, 102, 241, 0)');
          ctx.fillStyle = bedG;
          ctx.fillRect(0, 0, width, height);
        }

        // Clip to the expanding smooth elliptical iris wave to reveal the frosted glass scene
        ctx.save();
        ctx.beginPath();
        ctx.ellipse(halfW, halfH, Math.max(1, rx), Math.max(1, ry), 0, 0, Math.PI * 2);
        ctx.clip();

        // Gentle optical zoom settle (1.035 -> 1.0) so the glass lens feels like it focuses crisp
        const lensScale = 1.035 - 0.035 * easeOutCubic(waveT);
        ctx.save();
        ctx.globalAlpha = sceneFade;
        ctx.translate(halfW, halfH);
        ctx.scale(lensScale, lensScale);
        ctx.translate(-halfW, -halfH);
        drawScene();
        ctx.restore();

        // Subtle iridescent soft aura band trailing just inside the wave front
        const blendOp: GlobalCompositeOperation = isDark ? 'lighter' : 'source-over';
        const innerBandAlpha = Math.sin(waveT * Math.PI) * (isDark ? 0.34 : 0.22);
        if (innerBandAlpha > 0.015 && rx > 16) {
          ctx.save();
          ctx.globalCompositeOperation = blendOp;
          const trailR = Math.max(1, rx);
          const auraG = ctx.createRadialGradient(halfW, halfH, Math.max(0, trailR * 0.56), halfW, halfH, trailR);
          auraG.addColorStop(0, 'rgba(56, 189, 248, 0)');
          auraG.addColorStop(0.62, `rgba(99, 102, 241, ${(innerBandAlpha * 0.38).toFixed(3)})`);
          auraG.addColorStop(0.84, `rgba(13, 148, 136, ${(innerBandAlpha * 0.62).toFixed(3)})`);
          auraG.addColorStop(0.96, isDark
            ? `rgba(186, 242, 255, ${(innerBandAlpha * 0.95).toFixed(3)})`
            : `rgba(2, 132, 199, ${(innerBandAlpha * 0.75).toFixed(3)})`);
          auraG.addColorStop(1, 'rgba(255, 255, 255, 0)');
          ctx.fillStyle = auraG;
          ctx.translate(halfW, halfH);
          ctx.scale(1, ry / Math.max(1, rx));
          ctx.translate(-halfW, -halfH);
          ctx.beginPath();
          ctx.arc(halfW, halfH, trailR, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }

        // Silky diagonal crystal prism sheen sweeping across after the iris opens
        const sheenT = segment(t, 0.54, 0.98);
        if (sheenT > 0 && sheenT < 1) {
          const sheenAlpha = Math.sin(sheenT * Math.PI) * (isDark ? 0.34 : 0.24);
          const sheenEase = easeInOutQuad(sheenT);
          const sx = -width * 0.35 + sheenEase * width * 1.7;
          const bandW = Math.max(60, width * 0.22);
          const sg = ctx.createLinearGradient(sx - bandW, 0, sx + bandW, height * 0.45);
          sg.addColorStop(0, 'rgba(56, 189, 248, 0)');
          sg.addColorStop(0.32, isDark
            ? `rgba(125, 211, 252, ${(sheenAlpha * 0.45).toFixed(3)})`
            : `rgba(14, 165, 233, ${(sheenAlpha * 0.36).toFixed(3)})`);
          sg.addColorStop(0.5, `rgba(255, 255, 255, ${(sheenAlpha * 0.95).toFixed(3)})`);
          sg.addColorStop(0.68, isDark
            ? `rgba(94, 234, 212, ${(sheenAlpha * 0.48).toFixed(3)})`
            : `rgba(20, 184, 166, ${(sheenAlpha * 0.36).toFixed(3)})`);
          sg.addColorStop(1, 'rgba(99, 102, 241, 0)');
          ctx.save();
          ctx.globalCompositeOperation = blendOp;
          ctx.fillStyle = sg;
          ctx.fillRect(0, 0, width, height);
          ctx.restore();
        }

        ctx.restore(); // end elliptical clip

        // Secondary delicate echo ripple ring trailing ahead/around the primary rim
        const echoT = segment(t, 0.0, 0.68);
        const echoAlpha = Math.sin(echoT * Math.PI) * (isDark ? 0.42 : 0.35);
        if (echoAlpha > 0.015) {
          const echoScale = 0.22 + 0.98 * easeOutCubic(echoT);
          ctx.save();
          ctx.globalCompositeOperation = blendOp;
          ctx.strokeStyle = isDark
            ? `rgba(94, 234, 212, ${echoAlpha.toFixed(3)})`
            : `rgba(13, 148, 136, ${echoAlpha.toFixed(3)})`;
          ctx.lineWidth = 1.25;
          ctx.beginPath();
          ctx.ellipse(halfW, halfH, Math.max(4, maxR * 0.72 * echoScale), Math.max(4, maxR * 0.66 * echoScale), 0, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }

        // Primary luminous prism wave ring tracing the reveal front
        const ringAlpha = Math.sin(waveT * Math.PI) * (isDark ? 0.92 : 0.78);
        if (ringAlpha > 0.02) {
          const ringGrad = ctx.createLinearGradient(halfW - rx, halfH - ry, halfW + rx, halfH + ry);
          if (isDark) {
            ringGrad.addColorStop(0, `rgba(56, 189, 248, ${ringAlpha.toFixed(3)})`);
            ringGrad.addColorStop(0.35, `rgba(224, 248, 255, ${(ringAlpha * 0.98).toFixed(3)})`);
            ringGrad.addColorStop(0.7, `rgba(45, 212, 191, ${ringAlpha.toFixed(3)})`);
            ringGrad.addColorStop(1, `rgba(129, 140, 248, ${(ringAlpha * 0.9).toFixed(3)})`);
          } else {
            ringGrad.addColorStop(0, `rgba(2, 132, 199, ${ringAlpha.toFixed(3)})`);
            ringGrad.addColorStop(0.35, `rgba(14, 165, 233, ${(ringAlpha * 0.9).toFixed(3)})`);
            ringGrad.addColorStop(0.7, `rgba(13, 148, 136, ${ringAlpha.toFixed(3)})`);
            ringGrad.addColorStop(1, `rgba(79, 70, 229, ${(ringAlpha * 0.85).toFixed(3)})`);
          }
          ctx.save();
          ctx.globalCompositeOperation = blendOp;
          ctx.strokeStyle = ringGrad;
          ctx.lineWidth = 1.8 + Math.sin(waveT * Math.PI) * 1.4;
          ctx.beginPath();
          ctx.ellipse(halfW, halfH, Math.max(1, rx), Math.max(1, ry), 0, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }

        // Subtle orbiting stardust sparks riding along the luminous wave front
        const sparkAlpha = Math.sin(waveT * Math.PI) * (isDark ? 0.9 : 0.72);
        if (sparkAlpha > 0.04) {
          ctx.save();
          ctx.globalCompositeOperation = blendOp;
          const sparkCount = 12;
          for (let i = 0; i < sparkCount; i++) {
            const angle = (i / sparkCount) * Math.PI * 2 + t * 1.65;
            const sx = halfW + Math.cos(angle) * rx;
            const sy = halfH + Math.sin(angle) * ry;
            if (sx < -6 || sx > width + 6 || sy < -6 || sy > height + 6) continue;
            const dotR = i % 3 === 0 ? 2.4 : 1.5;
            ctx.fillStyle = isDark
              ? i % 3 === 0
                ? `rgba(224, 248, 255, ${sparkAlpha.toFixed(3)})`
                : i % 3 === 1
                ? `rgba(45, 212, 191, ${(sparkAlpha * 0.85).toFixed(3)})`
                : `rgba(129, 140, 248, ${(sparkAlpha * 0.8).toFixed(3)})`
              : i % 3 === 0
              ? `rgba(2, 132, 199, ${sparkAlpha.toFixed(3)})`
              : i % 3 === 1
              ? `rgba(13, 148, 136, ${(sparkAlpha * 0.85).toFixed(3)})`
              : `rgba(79, 70, 229, ${(sparkAlpha * 0.8).toFixed(3)})`;
            ctx.beginPath();
            ctx.arc(sx, sy, dotR, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.restore();
        }

        // Precision rotating optical focus reticle at the center (ignites & gracefully dissolves)
        const reticleT = segment(t, 0.0, 0.56);
        const reticleAlpha = Math.sin(reticleT * Math.PI) * (isDark ? 0.88 : 0.72);
        if (reticleAlpha > 0.02) {
          const baseR = Math.min(26, Math.max(14, Math.min(width, height) * 0.24));
          const retR = baseR * (0.65 + 0.85 * easeOutCubic(reticleT));
          const rot = reticleT * Math.PI * 1.25;
          ctx.save();
          ctx.globalCompositeOperation = blendOp;
          ctx.translate(halfW, halfH);
          ctx.rotate(rot);
          ctx.lineWidth = 1.6;
          ctx.lineCap = 'round';
          for (let i = 0; i < 4; i++) {
            const a0 = i * (Math.PI * 0.5) + 0.16;
            const a1 = a0 + 0.82;
            ctx.strokeStyle = isDark
              ? i % 2 === 0
                ? `rgba(125, 211, 252, ${reticleAlpha.toFixed(3)})`
                : `rgba(94, 234, 212, ${(reticleAlpha * 0.9).toFixed(3)})`
              : i % 2 === 0
              ? `rgba(2, 132, 199, ${reticleAlpha.toFixed(3)})`
              : `rgba(13, 148, 136, ${(reticleAlpha * 0.9).toFixed(3)})`;
            ctx.beginPath();
            ctx.arc(0, 0, retR, a0, a1);
            ctx.stroke();
          }
          // Tiny luminous focal core dot
          const coreG = ctx.createRadialGradient(0, 0, 0, 0, 0, Math.max(6, retR * 0.55));
          coreG.addColorStop(0, isDark
            ? `rgba(240, 251, 255, ${(reticleAlpha * 0.95).toFixed(3)})`
            : `rgba(14, 165, 233, ${(reticleAlpha * 0.65).toFixed(3)})`);
          coreG.addColorStop(0.35, `rgba(14, 165, 233, ${(reticleAlpha * 0.35).toFixed(3)})`);
          coreG.addColorStop(1, 'rgba(56, 189, 248, 0)');
          ctx.fillStyle = coreG;
          ctx.beginPath();
          ctx.arc(0, 0, Math.max(6, retR * 0.55), 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }

        // Delicate viewfinder corner lock-on pings as the wave touches all 4 corners
        const pingT = segment(t, 0.52, 0.86);
        const pingAlpha = Math.sin(pingT * Math.PI) * (isDark ? 0.78 : 0.62);
        if (pingAlpha > 0.02) {
          const pad = 7;
          const corners = [
            [pad, pad],
            [width - pad, pad],
            [pad, height - pad],
            [width - pad, height - pad],
          ];
          const pR = 2 + easeOutCubic(pingT) * 10;
          ctx.save();
          ctx.globalCompositeOperation = blendOp;
          ctx.strokeStyle = isDark
            ? `rgba(125, 211, 252, ${pingAlpha.toFixed(3)})`
            : `rgba(13, 148, 136, ${pingAlpha.toFixed(3)})`;
          ctx.lineWidth = 1.25;
          for (const [cx, cy] of corners) {
            ctx.beginPath();
            ctx.arc(cx, cy, pR, 0, Math.PI * 2);
            ctx.stroke();
          }
          ctx.restore();
        }

        ctx.restore();
      }
    };

    const tick = (ts: number) => {
      rafId = null;
      if (!isInView || !isPageVisible || reducedMotion) return;
      if (!lastTs) lastTs = ts;
      const dt = Math.min(0.05, Math.max(0.001, (ts - lastTs) / 1000));
      lastTs = ts;
      drawFrame(dt);
      rafId = window.requestAnimationFrame(tick);
    };

    const start = () => {
      if (reducedMotion || !isInView || !isPageVisible || rafId !== null) return;
      lastTs = 0;
      rafId = window.requestAnimationFrame(tick);
    };

    const stop = () => {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
    };

    resize();
    drawFrame(0);

    const resizeObserver =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            resize();
            drawFrame(0);
          })
        : null;
    resizeObserver?.observe(container);

    const io =
      typeof IntersectionObserver !== 'undefined'
        ? new IntersectionObserver(
            (entries) => {
              isInView = entries[0] ? entries[0].isIntersecting : true;
              if (isInView) start();
              else stop();
            },
            { threshold: 0.05 }
          )
        : null;
    io?.observe(container);

    const onVis = () => {
      isPageVisible = !document.hidden;
      if (isPageVisible) start();
      else stop();
    };
    document.addEventListener('visibilitychange', onVis);

    start();

    return () => {
      stop();
      resizeObserver?.disconnect();
      io?.disconnect();
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [shouldRender, mode, hindi, isDark]);

  if (!shouldRender) return null;

  return (
    <div
      ref={containerRef}
      aria-hidden="true"
      onClick={() => onDismiss()}
      onDragOver={(e) => {
        e.preventDefault();
        onDismiss();
      }}
      className={`absolute inset-0 z-20 ${roundedClassName} overflow-hidden select-none border transition-[opacity,backdrop-filter,border-color,box-shadow] ${
        shown
          ? isDark
            ? 'opacity-100 pointer-events-auto backdrop-blur-[3.5px] border-cyan-300/45 shadow-[inset_0_0_22px_rgba(125,211,252,0.18)] duration-1000 ease-out'
            : 'opacity-100 pointer-events-auto backdrop-blur-[6px] border-teal-600/30 shadow-[inset_0_0_24px_rgba(13,148,136,0.08)] duration-1000 ease-out'
          : 'opacity-0 pointer-events-none backdrop-blur-none border-teal-600/0 shadow-none duration-200 ease-out'
      }`}
    >
      <canvas ref={canvasRef} className="block w-full h-full pointer-events-none" />
    </div>
  );
};
