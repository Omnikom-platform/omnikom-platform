// Types of run-order.mjs (vite.config.ts imports it).
import type { Plugin } from 'vite';
export interface RunOrderData { stations: { id: string; what: string }[]; steps: { id: string; station: string; what: string; dependsOn: string[] }[]; profileStep: string }
export function runOrder(file?: string): RunOrderData;
export const runOrderPlugin: (file?: string) => Plugin;
