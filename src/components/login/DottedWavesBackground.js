import React, { useEffect, useRef } from 'react';
import { Platform } from 'react-native';

// Fast 2D gradient noise (Perlin-style) for organic wave swells
const PERM = new Uint8Array(512);
const GRAD_X = [1, -1, 1, -1, 1, -1, 0, 0];
const GRAD_Y = [1, 1, -1, -1, 0, 0, 1, -1];
(function initPerm() {
  const p = new Uint8Array(256);
  for (let i = 0; i < 256; i++) p[i] = i;
  let seed = 1337;
  for (let i = 255; i > 0; i--) {
    seed = (seed * 16807) % 2147483647;
    const j = seed % (i + 1);
    const tmp = p[i];
    p[i] = p[j];
    p[j] = tmp;
  }
  for (let i = 0; i < 512; i++) PERM[i] = p[i & 255];
})();

function fade(t) {
  return t * t * t * (t * (t * 6 - 15) + 10);
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function perlin2D(x, y) {
  const xi = Math.floor(x) & 255;
  const yi = Math.floor(y) & 255;
  const xf = x - Math.floor(x);
  const yf = y - Math.floor(y);
  const u = fade(xf);
  const v = fade(yf);

  const aa = PERM[PERM[xi] + yi] & 7;
  const ab = PERM[PERM[xi] + yi + 1] & 7;
  const ba = PERM[PERM[xi + 1] + yi] & 7;
  const bb = PERM[PERM[xi + 1] + yi + 1] & 7;

  const x1 = lerp(GRAD_X[aa] * xf + GRAD_Y[aa] * yf, GRAD_X[ba] * (xf - 1) + GRAD_Y[ba] * yf, u);
  const x2 = lerp(
    GRAD_X[ab] * xf + GRAD_Y[ab] * (yf - 1),
    GRAD_X[bb] * (xf - 1) + GRAD_Y[bb] * (yf - 1),
    u
  );
  return lerp(x1, x2, v);
}

// Parse CSS color into linear RGB and OKLab for smooth perceptual blending
function parseCssColorToRgb(colorStr) {
  if (typeof document === 'undefined') return [82, 39, 255];
  const probe = document.createElement('canvas');
  probe.width = 1;
  probe.height = 1;
  const ctx = probe.getContext('2d');
  if (!ctx) return [82, 39, 255];
  ctx.fillStyle = '#000000';
  ctx.fillStyle = colorStr;
  ctx.fillRect(0, 0, 1, 1);
  const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
  return [r, g, b];
}

function srgbToLinear(c) {
  const v = c / 255;
  return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
}

function linearToSrgb(v) {
  const c = Math.max(0, Math.min(1, v));
  const out = c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
  return Math.round(out * 255);
}

function rgbToOklab(r, g, b) {
  const lr = srgbToLinear(r);
  const lg = srgbToLinear(g);
  const lb = srgbToLinear(b);
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
  return [
    0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s,
  ];
}

function oklabToRgbString(L, a, b) {
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L - 0.0894841775 * a - 1.2914855480 * b;
  const l = l_ * l_ * l_;
  const m = m_ * m_ * m_;
  const s = s_ * s_ * s_;
  const r = linearToSrgb(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s);
  const g = linearToSrgb(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s);
  const bl = linearToSrgb(-0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s);
  return `rgb(${r},${g},${bl})`;
}

function buildOklabPalette(backColor, frontColor, steps = 32) {
  const [r1, g1, b1] = parseCssColorToRgb(backColor);
  const [r2, g2, b2] = parseCssColorToRgb(frontColor);
  const lab1 = rgbToOklab(r1, g1, b1);
  const lab2 = rgbToOklab(r2, g2, b2);
  const palette = new Array(steps);
  for (let i = 0; i < steps; i++) {
    const t = i / (steps - 1);
    palette[i] = oklabToRgbString(
      lerp(lab1[0], lab2[0], t),
      lerp(lab1[1], lab2[1], t),
      lerp(lab1[2], lab2[2], t)
    );
  }
  return palette;
}

/**
 * Dotted Waves animated canvas background (React Bits Pro style) for Expo Web.
 * Renders null on native platforms.
 */
export const DottedWavesBackground = ({
  colors = ['#5227FF', '#B19EEF'],
  backgroundColor = '#0a0a0a',
  pattern = 'noise',
  spacing = 20,
  size = 4,
  jump = 3,
  speed = 0.25,
  frequency = 0.08,
  turbulence = 0.25,
  drift = 0.06,
  direction = 0,
  arms = 2,
  shrink = 1,
  style,
}) => {
  const containerRef = useRef(null);
  const canvasRef = useRef(null);

  const settings = {
    colors,
    backgroundColor,
    pattern,
    spacing: Math.max(8, spacing),
    size: Math.max(1, size),
    jump,
    speed,
    frequency,
    turbulence: Math.max(0, Math.min(2, turbulence)),
    drift,
    direction,
    arms: Math.max(1, Math.min(12, Math.round(arms))),
    shrink: Math.max(0, Math.min(1, shrink)),
  };
  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  const colorKey = `${colors[0]}|${colors[1]}`;
  const paletteRef = useRef({ key: '', list: [] });

  useEffect(() => {
    if (Platform.OS !== 'web') return undefined;
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return undefined;
    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;

    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    let raf = 0;
    let last = 0;
    let time = 0;
    let visible = true;
    let alive = true;
    let width = 1;
    let height = 1;
    let dpr = 1;

    const ensurePalette = (c0, c1) => {
      const k = `${c0}|${c1}`;
      if (paletteRef.current.key !== k) {
        paletteRef.current = { key: k, list: buildOklabPalette(c0, c1, 48) };
      }
      return paletteRef.current.list;
    };

    const resize = () => {
      width = Math.max(1, container.clientWidth);
      height = Math.max(1, container.clientHeight);
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      draw();
    };

    const draw = () => {
      const s = settingsRef.current;
      const palette = ensurePalette(s.colors[0] || '#5227FF', s.colors[1] || '#B19EEF');
      const palLast = palette.length - 1;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);

      const sp = s.spacing;
      const padRows = Math.ceil(Math.abs(s.jump)) + 2;
      const cols = Math.ceil(width / sp) + 2;
      const rows = Math.ceil(height / sp) + padRows * 2;
      const offsetX = (width - (cols - 1) * sp) * 0.5;
      const offsetY = (height - (rows - 1) * sp) * 0.5;

      const rad = (s.direction * Math.PI) / 180;
      const dirX = Math.cos(rad);
      const dirY = Math.sin(rad);
      const driftX = dirX * time * s.drift * 10;
      const driftY = dirY * time * s.drift * 10;
      const phase = time * s.speed * Math.PI * 2;
      const freq = s.frequency;
      const cx = (cols - 1) * 0.5;
      const cy = (rows - 1) * 0.5;
      const maxR = s.size;
      const minScale = 1 - s.shrink;

      // Sort-free layered draw: trough-to-crest feel via size & OKLab color
      for (let r = 0; r < rows; r++) {
        const baseY = offsetY + r * sp;
        for (let c = 0; c < cols; c++) {
          const baseX = offsetX + c * sp;

          let waveVal = 0;
          if (s.pattern === 'wave') {
            const proj = c * dirX + r * dirY;
            waveVal = Math.sin(proj * freq * 3.5 - phase);
          } else if (s.pattern === 'rings') {
            const dx = c - cx;
            const dy = r - cy;
            const dist = Math.sqrt(dx * dx + dy * dy);
            waveVal = Math.sin(dist * freq * 3.5 - phase);
          } else if (s.pattern === 'spiral') {
            const dx = c - cx;
            const dy = r - cy;
            const dist = Math.sqrt(dx * dx + dy * dy);
            const theta = Math.atan2(dy, dx);
            waveVal = Math.sin(dist * freq * 3.0 + theta * s.arms - phase);
          } else {
            // 'noise': organic rolling swells
            const nx = c * freq + driftX;
            const ny = r * freq + driftY;
            const swell = perlin2D(nx, ny + Math.sin(phase * 0.35 + nx * 0.4) * 0.5);
            const wave = Math.sin((c * dirX + r * dirY) * freq * 2.2 - phase + swell * 3.2);
            waveVal = wave * 0.65 + swell * 0.55;
          }

          if (s.turbulence > 0 && s.pattern !== 'noise') {
            const turb = perlin2D(c * freq * 1.6 + driftX, r * freq * 1.6 + driftY);
            waveVal += turb * s.turbulence * 0.65;
          } else if (s.turbulence > 0) {
            const fine = perlin2D(c * freq * 2.3 + driftX * 1.4, r * freq * 2.3 + driftY * 1.4);
            waveVal += fine * s.turbulence * 0.35;
          }

          // Normalize to [0, 1]
          const hNorm = Math.max(0, Math.min(1, waveVal * 0.5 + 0.5));
          const radius = maxR * (minScale + (1 - minScale) * hNorm);
          if (radius <= 0.15) continue;

          const y = baseY - (hNorm - 0.5) * s.jump * sp;
          if (y < -maxR || y > height + maxR) continue;

          const colorIdx = Math.min(palLast, Math.max(0, Math.round(hNorm * palLast)));
          ctx.fillStyle = palette[colorIdx];
          ctx.beginPath();
          ctx.arc(baseX, y, radius, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    };

    const frame = (now) => {
      raf = 0;
      if (!alive || !visible || document.hidden) return;
      const dt = last ? Math.min(0.05, (now - last) / 1000) : 1 / 60;
      last = now;
      if (!reduce) time += dt;
      draw();
      if (!reduce) raf = requestAnimationFrame(frame);
    };

    const wake = () => {
      if (!raf && alive && visible && !document.hidden) {
        raf = requestAnimationFrame(frame);
      }
    };

    const onVisibility = () => {
      last = 0;
      wake();
    };

    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(container);
    const intersection = new IntersectionObserver((entries) => {
      visible = entries.some((entry) => entry.isIntersecting);
      if (visible) {
        last = 0;
        wake();
      }
    });
    intersection.observe(container);
    document.addEventListener('visibilitychange', onVisibility);
    resize();
    wake();

    return () => {
      alive = false;
      cancelAnimationFrame(raf);
      resizeObserver.disconnect();
      intersection.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [colorKey]);

  if (Platform.OS !== 'web') return null;

  return (
    <div
      ref={containerRef}
      style={{
        position: 'absolute',
        inset: 0,
        width: '100%',
        height: '100%',
        backgroundColor,
        pointerEvents: 'none',
        overflow: 'hidden',
        ...style,
      }}
    >
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        style={{
          display: 'block',
          width: '100%',
          height: '100%',
        }}
      />
    </div>
  );
};
