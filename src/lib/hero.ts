import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export interface HeroImage {
  w: number;
  url: string;
}

export interface HeroVariantManifest {
  width: number;
  height: number;
  aspect: number;
  images: { avif: HeroImage[]; webp: HeroImage[] };
  aux: string;
  depth: string;
  geometry: Record<string, unknown>;
  align?: { anchor: number[]; scale: number[]; shift: number[] };
}

export interface HeroManifest {
  version: number;
  variants: Record<string, HeroVariantManifest>;
  scenes: { id: number; desktop: string; mobile: string | null; aerial?: string | null }[];
  maps?: Record<string, { url: string; width: number; height: number; aspect: number }>;
  clips?: Record<string, { duration: number; fps: number; lum?: number[]; desktop: { url: string; alt?: { url: string } }; mobile: { url: string; alt?: { url: string } }; portrait?: { url: string; alt?: { url: string } } }>;
}

/** Below this width the optional `scene-N-m` images are used. */
export const MOBILE_QUERY = '(max-width: 767px)';

let cached: HeroManifest | null = null;

/** Written by `scripts/hero-assets.mjs` (runs before dev and build). */
export function getHeroManifest(): HeroManifest {
  if (cached && !import.meta.env.DEV) return cached;
  const file = join(process.cwd(), 'public', 'assets', 'hero', 'manifest.json');
  try {
    cached = JSON.parse(readFileSync(file, 'utf8')) as HeroManifest;
  } catch {
    throw new Error('Hero manifest missing. Run `npm run hero` to build the hero assets.');
  }
  return cached;
}

export const srcset = (images: HeroImage[]) => images.map((i) => `${i.url} ${i.w}w`).join(', ');

/** The images are drawn with object-fit: cover, so on tall screens they need more pixels than 100vw. */
export const coverSizes = (aspect: number) => `max(100vw, ${Math.ceil(aspect * 100)}vh)`;
