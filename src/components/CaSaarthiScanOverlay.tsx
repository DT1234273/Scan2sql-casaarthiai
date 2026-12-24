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

/**
 * Hover-driven frosted glass overlay controller:
 * - Cursor enters container -> immediately disappears so underlying content is sharp & clickable.
 * - Cursor leaves container -> immediately returns with side-to-center connect animation (unless busy).
 * - Touch tap (no hover) -> briefly dismisses so mobile users can tap underneath, then returns.
 */
export function useIdleScanOverlay(
  busy: boolean,
  _restoreDelayMs = 0
): IdleScanOverlayHandlers {
  const [hovered, setHovered] = useState(false);
  const [touchDismissed, setTouchDismissed] = useState(false);
  const touchTimerRef = useRef<number | null>(null);
  const busyRef = useRef(busy);
  busyRef.current = busy;

  const clearTouchTimer = useCallback(() => {
    if (touchTimerRef.current !== null && typeof window !== 'undefined') {
      window.clearTimeout(touchTimerRef.current);
      touchTimerRef.current = null;
    }
  }, []);

  const dismiss = useCallback(() => {
    // Do not permanently lock hidden on click; mouseleave restores immediately on desktop,
    // and touch devices gently restore after a brief window.
    setTouchDismissed(true);
    clearTouchTimer();
    if (typeof window !== 'undefined') {
      touchTimerRef.current = window.setTimeout(() => {
        touchTimerRef.current = null;
        setTouchDismissed(false);
      }, 4500);
    }
  }, [clearTouchTimer]);

  useEffect(() => {
    return () => clearTouchTimer();
  }, [clearTouchTimer]);

  const onMouseEnter = useCallback(() => {
    setHovered(true);
    clearTouchTimer();
  }, [clearTouchTimer]);

  const onMouseLeave = useCallback(() => {
    setHovered(false);
    // Clear any temporary touch/click suppression so the animation returns instantaneously on leave
    setTouchDismissed(false);
    clearTouchTimer();
  }, [clearTouchTimer]);

  const onPointerDownCapture = useCallback(() => {
    // Allow direct click-through without locking the overlay permanently hidden
    if (!hovered && typeof window !== 'undefined') {
      dismiss();
    }
  }, [hovered, dismiss]);

  return {
    visible: !busy && !hovered && !touchDismissed,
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
const SIDE_CONNECT_SECONDS = 0.85;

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

function segment(progress: number, start: number, end: number): number {
  if (end <= start) return progress >= end ? 1 : 0;
  return clamp01((progress - start) / (end - start));
}

function createParticles(mode: ScanOverlayMode): DriftParticle[] {
  const colors = ['#7dd3fc', '#5eead4', '#a5b4fc', '#fcd34d'];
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
      r: isGlyph ? 7.5 + r3 * 1.5 : 0.85 + r3 * 1.4,
      vx: (r3 - 0.5) * 0.012,
      vy: 0.004 + r2 * 0.008,
      phase: r1 * Math.PI * 2,
      alpha: isGlyph ? 0.2 + r3 * 0.08 : 0.18 + r3 * 0.24,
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
  lineWidth: number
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
    ctx.fillStyle = '#e0f2fe';
    ctx.beginPath();
    ctx.arc(tipX, tipY, 2.2, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

/**
 * Balanced frosted glass tint paired with backdrop-blur-[3.5px]:
 * underlying text appears softly blurred behind the glass without clashing/merging with foreground graphics.
 */
function buildStaticLayer(width: number, height: number, dpr: number): HTMLCanvasElement {
  const off = document.createElement('canvas');
  off.width = Math.max(1, Math.round(width * dpr));
  off.height = Math.max(1, Math.round(height * dpr));
  const ctx = off.getContext('2d');
  if (!ctx) return off;

  ctx.scale(dpr, dpr);

  const bg = ctx.createLinearGradient(0, 0, width, height);
  bg.addColorStop(0, 'rgba(8, 28, 44, 0.56)');
  bg.addColorStop(0.5, 'rgba(11, 35, 52, 0.44)');
  bg.addColorStop(1, 'rgba(8, 25, 40, 0.58)');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);

  // Soft icy glow pools along the frosted rim
  const pools = [
    { x: width * 0.06, y: 0, r: width * 0.30, c: 'rgba(56, 189, 248, 0.20)' },
    { x: width * 0.94, y: height, r: width * 0.30, c: 'rgba(45, 212, 191, 0.18)' },
    { x: width * 0.5, y: height * 0.5, r: width * 0.34, c: 'rgba(99, 102, 241, 0.09)' },
  ];
  for (const p of pools) {
    const rg = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.r);
    rg.addColorStop(0, p.c);
    rg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = rg;
    ctx.fillRect(0, 0, width, height);
  }

  // Subtle corner diagonal frost lines
  ctx.strokeStyle = 'rgba(186, 238, 255, 0.18)';
  ctx.lineWidth = 0.75;
  ctx.beginPath();
  ctx.moveTo(0, height * 0.28);
  ctx.lineTo(width * 0.12, 0);
  ctx.moveTo(width, height * 0.72);
  ctx.lineTo(width * 0.88, height);
  ctx.stroke();

  // Crisp corner viewfinder brackets
  const bLen = Math.min(13, Math.max(8, height * 0.11));
  const pad = 7;
  ctx.strokeStyle = 'rgba(125, 211, 252, 0.62)';
  ctx.lineWidth = 1.35;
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
  topLine.addColorStop(0, 'rgba(56, 189, 248, 0.12)');
  topLine.addColorStop(0.32, 'rgba(224, 242, 254, 0.56)');
  topLine.addColorStop(0.68, 'rgba(94, 234, 212, 0.48)');
  topLine.addColorStop(1, 'rgba(56, 189, 248, 0.12)');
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
  cycleFade: number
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
    ctx.fillStyle = 'rgba(7, 23, 36, 0.78)';
    ctx.fill();
    ctx.strokeStyle = chip.border;
    ctx.lineWidth = 1.05;
    ctx.stroke();

    ctx.fillStyle = chip.dot;
    ctx.fillRect(chipX + slideX + 7, chip.y + chipH * 0.5 - 2, 4, 4);

    ctx.fillStyle = 'rgba(240, 249, 255, 0.96)';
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
    const particles = createParticles(mode);

    let width = container.clientWidth || 320;
    let height = container.clientHeight || 110;
    let dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
    let backdrop = buildStaticLayer(width, height, dpr);

    let rafId: number | null = null;
    let isInView = true;
    let isPageVisible = !document.hidden;
    let lastTs = 0;

    // On instant return after mouseleave, play smooth side-to-center connection reveal!
    let connectTime = reducedMotion || !hasHiddenOnceRef.current ? SIDE_CONNECT_SECONDS : 0;
    let elapsed = reducedMotion
      ? CYCLE_SECONDS * 0.72
      : hasHiddenOnceRef.current
      ? 0.08
      : 1.3;

    const resize = () => {
      width = container.clientWidth || 320;
      height = container.clientHeight || 110;
      dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
      canvas.width = Math.max(1, Math.round(width * dpr));
      canvas.height = Math.max(1, Math.round(height * dpr));
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      backdrop = buildStaticLayer(width, height, dpr);
    };

    const drawFrame = (dt: number) => {
      if (dt > 0) {
        if (connectTime < SIDE_CONNECT_SECONDS) {
          connectTime = Math.min(SIDE_CONNECT_SECONDS, connectTime + dt);
        }
        elapsed += dt;
      }

      const connectRaw = clamp01(connectTime / SIDE_CONNECT_SECONDS);
      const connectEase = easeInOutQuad(connectRaw);
      const isConnecting = connectRaw < 1;

      const cyclePos = (elapsed % CYCLE_SECONDS) / CYCLE_SECONDS;
      const cycleFade =
        cyclePos > 0.89
          ? 1 - easeInOutQuad(segment(cyclePos, 0.89, 1))
          : easeOutCubic(segment(cyclePos, 0, 0.06));

      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);

      const halfW = width * 0.5;
      const wingW = halfW * connectEase;

      ctx.save();
      ctx.scale(dpr, dpr);

      if (isConnecting) {
        ctx.beginPath();
        ctx.rect(0, 0, wingW + 1, height);
        ctx.rect(width - wingW - 1, 0, wingW + 1, height);
        ctx.clip();
      }

      // Balanced frosted glass backdrop (soft blurred text underneath, clean contrast above)
      ctx.drawImage(backdrop, 0, 0, width, height);

      // Subtle floating domain micro-particles
      for (const p of particles) {
        if (dt > 0) {
          p.x = (p.x + p.vx * dt + 1) % 1;
          p.y = (p.y + p.vy * dt) % 1;
        }
        const twinkle = 0.72 + Math.sin(elapsed * 2 + p.phase) * 0.28;
        ctx.globalAlpha = p.alpha * twinkle;
        ctx.fillStyle = p.color;
        if (p.glyph) {
          ctx.font = `700 ${p.r}px "JetBrains Mono", ui-monospace, monospace`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(p.glyph, p.x * width, p.y * height);
        } else {
          ctx.beginPath();
          ctx.arc(p.x * width, p.y * height, p.r, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.globalAlpha = 1;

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
        const borderColors = [
          'rgba(129, 140, 248, 0.80)',
          'rgba(56, 189, 248, 0.84)',
          'rgba(45, 212, 191, 0.90)',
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
          ctx.fillStyle = 'rgba(8, 28, 44, 0.72)';
          ctx.fill();
          ctx.strokeStyle = borderColors[idx];
          ctx.lineWidth = 1.2;
          ctx.stroke();

          ctx.font = `700 8px "JetBrains Mono", monospace`;
          ctx.fillStyle = borderColors[idx];
          ctx.textBaseline = 'top';
          ctx.textAlign = 'left';
          ctx.fillText(labels[idx], x + 5, y + 5);

          ctx.strokeStyle = 'rgba(226, 242, 252, 0.48)';
          ctx.lineWidth = 1;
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
            'rgba(129, 140, 248, 0.75)',
            1.15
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
            'rgba(56, 189, 248, 0.78)',
            1.15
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
            'rgba(52, 211, 153, 0.82)',
            1.2
          );
        }

        if (tScan > 0 && tScan < 1) {
          const beamX = stackBaseX + (docW + 34) * easeInOutQuad(tScan);
          const g = ctx.createLinearGradient(beamX - 10, 0, beamX + 4, 0);
          g.addColorStop(0, 'rgba(56, 189, 248, 0)');
          g.addColorStop(0.75, 'rgba(56, 189, 248, 0.44)');
          g.addColorStop(1, 'rgba(56, 189, 248, 0)');
          ctx.fillStyle = g;
          ctx.fillRect(beamX - 10, stackBaseY - 10, 14, docH + 20);
        }

        drawOutputChips(
          ctx,
          [
            {
              t: tChip1,
              y: chipStartY,
              border: 'rgba(129, 140, 248, 0.68)',
              dot: '#818cf8',
              text: 'PDF · 1–10 Pages',
            },
            {
              t: tChip2,
              y: chipStartY + chipH + chipGap,
              border: 'rgba(56, 189, 248, 0.68)',
              dot: '#38bdf8',
              text: 'Batch Queue',
            },
            {
              t: tChip3,
              y: chipStartY + (chipH + chipGap) * 2,
              border: 'rgba(52, 211, 153, 0.72)',
              dot: '#34d399',
              text: 'Master Excel',
            },
          ],
          chipX,
          chipW,
          chipH,
          width,
          cycleFade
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
          drawRoundedRect(ctx, invX, invY, invW, invH, 7);
          ctx.fillStyle = `rgba(8, 28, 44, ${(easeOutCubic(tDoc) * 0.70).toFixed(3)})`;
          ctx.fill();

          const perimeter = (invW + invH) * 2;
          ctx.save();
          ctx.strokeStyle = 'rgba(125, 211, 252, 0.85)';
          ctx.lineWidth = 1.25;
          ctx.setLineDash([perimeter * easeOutCubic(tDoc), perimeter]);
          ctx.stroke();
          ctx.restore();

          ctx.strokeStyle = 'rgba(45, 212, 191, 0.9)';
          ctx.lineWidth = 2.6;
          ctx.lineCap = 'round';
          drawProgressLine(ctx, invX + 9, invY + 12, invX + invW * 0.62, segment(tDoc, 0.14, 0.46));

          ctx.strokeStyle = 'rgba(251, 191, 36, 0.82)';
          ctx.lineWidth = 1.4;
          drawProgressLine(ctx, invX + 9, invY + 22, invX + invW - 10, segment(tDoc, 0.25, 0.56));

          ctx.strokeStyle = 'rgba(224, 242, 254, 0.55)';
          ctx.lineWidth = 1.1;
          [0.36, 0.49, 0.62, 0.75].forEach((ratio, idx) => {
            drawProgressLine(
              ctx,
              invX + 9,
              invY + invH * ratio,
              invX + invW - 10 - (idx % 2 === 1 ? 10 : 0),
              segment(tDoc, 0.34 + idx * 0.08, 0.72 + idx * 0.07)
            );
          });

          ctx.strokeStyle = 'rgba(52, 211, 153, 0.92)';
          ctx.lineWidth = 2.2;
          drawProgressLine(ctx, invX + invW * 0.36, invY + invH - 11, invX + invW - 9, segment(tDoc, 0.66, 1));
        }

        if (tScan > 0 && tScan < 1) {
          const scanY = invY + 5 + (invH - 10) * easeInOutQuad(tScan);
          const beamGlow = ctx.createLinearGradient(0, scanY - 14, 0, scanY + 6);
          beamGlow.addColorStop(0, 'rgba(34, 211, 238, 0)');
          beamGlow.addColorStop(0.75, 'rgba(34, 211, 238, 0.45)');
          beamGlow.addColorStop(1, 'rgba(34, 211, 238, 0)');
          ctx.fillStyle = beamGlow;
          ctx.fillRect(invX + 1, Math.max(invY, scanY - 14), invW - 2, 18);

          ctx.strokeStyle = 'rgba(165, 243, 252, 0.96)';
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
            invY + 22,
            midX,
            invY - 6,
            chipX - 2,
            chipYs[0],
            tArc1,
            'rgba(251, 191, 36, 0.78)',
            1.15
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
            'rgba(56, 189, 248, 0.78)',
            1.15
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
            'rgba(52, 211, 153, 0.80)',
            1.15
          );
        }

        drawOutputChips(
          ctx,
          [
            {
              t: tChip1,
              y: invY,
              border: 'rgba(251, 191, 36, 0.68)',
              dot: '#fbbf24',
              text: 'Invoice # & Date',
            },
            {
              t: tChip2,
              y: invY + chipH + chipGap,
              border: 'rgba(56, 189, 248, 0.68)',
              dot: '#38bdf8',
              text: 'HSN & Tax Split',
            },
            {
              t: tChip3,
              y: invY + (chipH + chipGap) * 2,
              border: 'rgba(52, 211, 153, 0.70)',
              dot: '#34d399',
              text: 'Exact Text OCR',
            },
          ],
          chipX,
          chipW,
          chipH,
          width,
          cycleFade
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
          drawRoundedRect(ctx, invX, invY, invW, invH, 7);
          ctx.fillStyle = `rgba(8, 28, 44, ${(easeOutCubic(tDoc) * 0.70).toFixed(3)})`;
          ctx.fill();

          const perimeter = (invW + invH) * 2;
          ctx.save();
          ctx.strokeStyle = 'rgba(125, 211, 252, 0.82)';
          ctx.lineWidth = 1.2;
          ctx.setLineDash([perimeter * easeOutCubic(tDoc), perimeter]);
          ctx.stroke();
          ctx.restore();

          ctx.strokeStyle = 'rgba(45, 212, 191, 0.9)';
          ctx.lineWidth = 2.4;
          ctx.lineCap = 'round';
          drawProgressLine(ctx, invX + 8, invY + 11, invX + invW * 0.62, segment(tDoc, 0.15, 0.5));

          ctx.strokeStyle = 'rgba(251, 191, 36, 0.8)';
          ctx.lineWidth = 1.4;
          drawProgressLine(ctx, invX + 8, invY + 19, invX + invW - 10, segment(tDoc, 0.28, 0.62));

          ctx.strokeStyle = 'rgba(226, 242, 252, 0.52)';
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

          ctx.strokeStyle = 'rgba(52, 211, 153, 0.92)';
          ctx.lineWidth = 2;
          drawProgressLine(ctx, invX + invW * 0.38, invY + invH - 9, invX + invW - 8, segment(tDoc, 0.68, 1));
        }

        if (tScan > 0 && tScan < 1) {
          const scanY = invY + 4 + (invH - 8) * easeInOutQuad(tScan);
          const beamGlow = ctx.createLinearGradient(0, scanY - 12, 0, scanY + 6);
          beamGlow.addColorStop(0, 'rgba(34, 211, 238, 0)');
          beamGlow.addColorStop(0.75, 'rgba(34, 211, 238, 0.45)');
          beamGlow.addColorStop(1, 'rgba(34, 211, 238, 0)');
          ctx.fillStyle = beamGlow;
          ctx.fillRect(invX + 1, Math.max(invY, scanY - 12), invW - 2, 16);

          ctx.strokeStyle = 'rgba(165, 243, 252, 0.96)';
          ctx.lineWidth = 1.4;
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
            'rgba(103, 232, 249, 0.78)',
            1.15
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
            'rgba(110, 231, 183, 0.78)',
            1.15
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
            'rgba(165, 180, 252, 0.78)',
            1.15
          );
        }

        drawOutputChips(
          ctx,
          [
            {
              t: tChip1,
              y: invY,
              border: 'rgba(45, 212, 191, 0.68)',
              dot: '#2dd4bf',
              text: hindi ? 'GSTIN ✓ Mod-36' : 'GSTIN · Mod-36 ✓',
            },
            {
              t: tChip2,
              y: invY + chipH + chipGap,
              border: 'rgba(52, 211, 153, 0.68)',
              dot: '#34d399',
              text: 'TallyPrime XML',
            },
            {
              t: tChip3,
              y: invY + (chipH + chipGap) * 2,
              border: 'rgba(129, 140, 248, 0.70)',
              dot: '#818cf8',
              text: hindi ? 'GSTR-2B मिलान' : 'GSTR-2B Match',
            },
          ],
          chipX,
          chipW,
          chipH,
          width,
          cycleFade
        );
      }

      ctx.restore();
      ctx.restore(); // end side-to-center clip

      if (isConnecting) {
        const seamFade = Math.sin(connectRaw * Math.PI);
        ctx.save();
        ctx.scale(dpr, dpr);

        const drawSeam = (sx: number, direction: 1 | -1) => {
          const glow = ctx.createLinearGradient(sx - direction * 18, 0, sx, 0);
          glow.addColorStop(0, 'rgba(56, 189, 248, 0)');
          glow.addColorStop(1, `rgba(125, 211, 252, ${(seamFade * 0.44).toFixed(3)})`);
          ctx.fillStyle = glow;
          ctx.fillRect(direction === 1 ? sx - 18 : sx, 0, 18, height);

          ctx.strokeStyle = `rgba(186, 242, 255, ${(seamFade * 0.94).toFixed(3)})`;
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.moveTo(sx, 0);
          ctx.lineTo(sx, height);
          ctx.stroke();
        };

        drawSeam(wingW, 1);
        drawSeam(width - wingW, -1);

        if (connectRaw > 0.86) {
          const flash = (1 - Math.abs(connectRaw - 0.93) / 0.07) * 0.42;
          if (flash > 0.02) {
            const rg = ctx.createRadialGradient(halfW, height * 0.5, 0, halfW, height * 0.5, height * 0.9);
            rg.addColorStop(0, `rgba(186, 242, 255, ${flash.toFixed(3)})`);
            rg.addColorStop(1, 'rgba(186, 242, 255, 0)');
            ctx.fillStyle = rg;
            ctx.fillRect(0, 0, width, height);
          }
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
  }, [shouldRender, mode, hindi]);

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
      className={`absolute inset-0 z-20 ${roundedClassName} overflow-hidden select-none backdrop-blur-[3.5px] border border-cyan-300/45 shadow-[inset_0_0_22px_rgba(125,211,252,0.18)] transition-opacity duration-200 ease-out ${
        shown ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
      }`}
    >
      <canvas ref={canvasRef} className="block w-full h-full pointer-events-none" />
    </div>
  );
};
