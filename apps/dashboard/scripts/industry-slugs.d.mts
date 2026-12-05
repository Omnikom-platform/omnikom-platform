// Types of industry-slugs.mjs (vite.config.ts imports it).
import type { Plugin } from 'vite';
export function industrySlugs(dir?: string): string[];
export const industrySlugsPlugin: (dir?: string) => Plugin;
