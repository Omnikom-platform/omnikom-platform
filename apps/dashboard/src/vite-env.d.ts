/// <reference types="vite/client" />
// The file names of the skill's industry rules, made at build time by scripts/industry-slugs.mjs.
declare module 'virtual:industry-slugs' {
  const slugs: string[];
  export default slugs;
}
// The run's station order and what each step waits for (ids only), made at build time by scripts/run-order.mjs.
declare module 'virtual:run-order' {
  const order: { stations: { id: string; what: string }[]; steps: { id: string; station: string; what: string; dependsOn: string[] }[]; profileStep: string };
  export default order;
}
interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL: string;
  readonly VITE_SUPABASE_PUBLISHABLE_KEY: string;
  readonly VITE_FUNCTIONS_BASE?: string;
  readonly VITE_ASK_EMAIL?: string;
}
interface ImportMeta {
  readonly env: ImportMetaEnv;
}
