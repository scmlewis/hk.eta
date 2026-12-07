#!/usr/bin/env node
/**
 * Generates HK.ETA PWA icons (192x192, 512x512) and Open Graph social card (1200x630)
 * into public/ using sharp.
 */
import sharp from 'sharp';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = resolve(__dirname, '../public');

const iconSvg = (size) => `
<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 512 512" fill="none">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="512" y2="512" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#0f172a"/>
      <stop offset="100%" stop-color="#0b0f1a"/>
    </linearGradient>
    <linearGradient id="accent" x1="96" y1="96" x2="416" y2="416" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#38bdf8"/>
      <stop offset="100%" stop-color="#3b82f6"/>
    </linearGradient>
  </defs>
  <rect width="512" height="512" fill="url(#bg)"/>
  <rect x="64" y="64" width="384" height="384" rx="96" fill="#111827" stroke="url(#accent)" stroke-width="18"/>
  <path d="M172 152 V360" stroke="url(#accent)" stroke-width="44" stroke-linecap="round"/>
  <path d="M340 152 V360" stroke="url(#accent)" stroke-width="44" stroke-linecap="round"/>
  <path d="M172 256 H340" stroke="#f1f5f9" stroke-width="38" stroke-linecap="round"/>
  <circle cx="256" cy="256" r="40" fill="#10b981"/>
</svg>`;

const ogSvg = `
<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630" fill="none">
  <defs>
    <linearGradient id="ogBg" x1="0" y1="0" x2="1200" y2="630" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#0b0f1a"/>
      <stop offset="60%" stop-color="#0f172a"/>
      <stop offset="100%" stop-color="#172554"/>
    </linearGradient>
    <linearGradient id="ogAccent" x1="110" y1="180" x2="310" y2="380" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#38bdf8"/>
      <stop offset="100%" stop-color="#3b82f6"/>
    </linearGradient>
  </defs>
  <rect width="1200" height="630" fill="url(#ogBg)"/>
  <!-- Emblem -->
  <rect x="108" y="185" width="210" height="210" rx="52" fill="#111827" stroke="url(#ogAccent)" stroke-width="10"/>
  <path d="M167 233 V347" stroke="url(#ogAccent)" stroke-width="24" stroke-linecap="round"/>
  <path d="M259 233 V347" stroke="url(#ogAccent)" stroke-width="24" stroke-linecap="round"/>
  <path d="M167 290 H259" stroke="#f1f5f9" stroke-width="20" stroke-linecap="round"/>
  <circle cx="213" cy="290" r="22" fill="#10b981"/>
  <!-- Brand Wordmark -->
  <text x="370" y="278" fill="#f8fafc" font-family="system-ui, -apple-system, Segoe UI, sans-serif" font-size="96" font-weight="800" letter-spacing="-2">HK.ETA</text>
  <text x="372" y="344" fill="#94a3b8" font-family="system-ui, -apple-system, Segoe UI, sans-serif" font-size="34" font-weight="600">Hong Kong Real-Time Transit Arrival Times</text>
  <!-- Mode Pills -->
  <rect x="372" y="390" width="122" height="48" rx="14" fill="rgba(225,29,72,0.18)" stroke="rgba(225,29,72,0.5)" stroke-width="2"/>
  <text x="433" y="422" text-anchor="middle" fill="#fda4af" font-family="system-ui, sans-serif" font-size="22" font-weight="700">MTR</text>

  <rect x="510" y="390" width="154" height="48" rx="14" fill="rgba(245,158,11,0.18)" stroke="rgba(245,158,11,0.5)" stroke-width="2"/>
  <text x="587" y="422" text-anchor="middle" fill="#fcd34d" font-family="system-ui, sans-serif" font-size="22" font-weight="700">Light Rail</text>

  <rect x="680" y="390" width="218" height="48" rx="14" fill="rgba(239,68,68,0.18)" stroke="rgba(239,68,68,0.5)" stroke-width="2"/>
  <text x="789" y="422" text-anchor="middle" fill="#fca5a5" font-family="system-ui, sans-serif" font-size="22" font-weight="700">KMB · CTB · NLB</text>

  <rect x="914" y="390" width="146" height="48" rx="14" fill="rgba(34,197,94,0.18)" stroke="rgba(34,197,94,0.5)" stroke-width="2"/>
  <text x="987" y="422" text-anchor="middle" fill="#86efac" font-family="system-ui, sans-serif" font-size="22" font-weight="700">Minibus</text>
</svg>`;

async function main() {
  await Promise.all([
    sharp(Buffer.from(iconSvg(192))).png().toFile(resolve(PUBLIC_DIR, 'pwa-192x192.png')),
    sharp(Buffer.from(iconSvg(512))).png().toFile(resolve(PUBLIC_DIR, 'pwa-512x512.png')),
    sharp(Buffer.from(ogSvg)).png().toFile(resolve(PUBLIC_DIR, 'og-image.png')),
  ]);
  console.log('Generated HK.ETA PWA icons (192, 512) and og-image.png -> public/');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
