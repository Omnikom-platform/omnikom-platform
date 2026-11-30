// Types for factory/lib/render.mjs as the dashboard's instant frame calls it (book row B15).
/** The look's stylesheet links as the shell's assets.style (the frame links the dashboard's own sheets; the build inlines the CSS instead, WG-1). */
export function styleLinks(hrefs: string[]): unknown;
export function renderRow(o: Record<string, unknown>): Promise<{ path: string; html: string }>;
