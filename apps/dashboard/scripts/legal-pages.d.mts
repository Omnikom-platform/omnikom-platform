// Types of legal-pages.mjs (vite.config.ts imports it).
import type { Plugin } from 'vite';
export function writeLegalPages(dist: string, legal?: string): void;
export const legalPages: () => Plugin;
