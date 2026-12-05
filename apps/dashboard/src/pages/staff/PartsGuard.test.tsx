// The gather press holds one run across a re-draw of the board: the guard is a ref, not a memo that a new queueRun arrow resets.
// The dashboard's vitest runs in node with no DOM library, so the stand-in below gives react-dom elements, text and the root's event listeners; rendering, state and effects are the real react-dom's.
import { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';
import { PartsBoard } from './PartsBoard';
import { client, parts } from './parts.test.kit';
import { WORDS } from './parts-view';

const doc = vi.hoisted(() => {
  class N {
    parentNode: N | null = null;
    childNodes: N[] = [];
    nodeValue: string | null = null;
    listeners: Array<(e: unknown) => void> = [];
    constructor(readonly nodeType: number, readonly nodeName: string, readonly ownerDocument: unknown) {}
    get firstChild(): N | null { return this.childNodes[0] ?? null; }
    get lastChild(): N | null { return this.childNodes[this.childNodes.length - 1] ?? null; }
    appendChild(c: N) { return this.insertBefore(c, null); }
    insertBefore(c: N, ref: N | null) { c.parentNode?.removeChild(c); const at = ref ? this.childNodes.indexOf(ref) : -1; if (at < 0) this.childNodes.push(c); else this.childNodes.splice(at, 0, c); c.parentNode = this; return c; }
    removeChild(c: N) { this.childNodes.splice(this.childNodes.indexOf(c), 1); c.parentNode = null; return c; }
    contains(n: N | null) { for (let x = n; x; x = x.parentNode) if (x === this) return true; return false; }
    get textContent(): string { return this.nodeType === 3 ? (this.nodeValue ?? '') : this.childNodes.map(c => c.textContent).join(''); }
    set textContent(text: string) { for (const c of this.childNodes) c.parentNode = null; this.childNodes = []; if (text) this.appendChild((this.ownerDocument as D).createTextNode(text)); }
    addEventListener(_t: string, fn: (e: unknown) => void) { this.listeners.push(fn); }
    removeEventListener(_t: string, fn: (e: unknown) => void) { this.listeners = this.listeners.filter(x => x !== fn); }
  }
  class E extends N {
    readonly namespaceURI = 'http://www.w3.org/1999/xhtml';
    readonly style: Record<string, string> = {};
    readonly attrs = new Map<string, string>();
    constructor(readonly tagName: string, d: D) { super(1, tagName, d); }
    setAttribute(k: string, v: unknown) { this.attrs.set(k, String(v)); }
    getAttribute(k: string) { return this.attrs.get(k) ?? null; }
    removeAttribute(k: string) { this.attrs.delete(k); }
  }
  class D extends N {
    readonly documentElement: E;
    readonly body: E;
    activeElement: E | null = null;
    constructor() { super(9, '#document', null); this.documentElement = this.appendChild(this.createElement('html')) as E; this.body = this.documentElement.appendChild(this.createElement('body')) as E; }
    createElement(tag: string) { return new E(tag.toUpperCase(), this); }
    createTextNode(text: string) { const n = new N(3, '#text', this); n.nodeValue = text; return n; }
  }
  const document = new D();
  Object.assign(globalThis, { window: Object.assign(new EventTarget(), { document, HTMLIFrameElement: class {} }), document, IS_REACT_ACT_ENVIRONMENT: true });
  return { document };
});

type Host = { tagName?: string; textContent: string; childNodes: Host[]; listeners: Array<(e: unknown) => void> };
const find = (n: Host, tag: string, words: string): Host | null => (n.tagName === tag && n.textContent === words ? n : n.childNodes.map(c => find(c, tag, words)).find(Boolean) ?? null);
/** A click as the browser sends it: the root's listeners (capture and bubble) get the event aimed at the button. */
const click = (root: Host, target: Host) => act(() => { for (const fn of root.listeners) fn({ type: 'click', target, bubbles: true, cancelable: true, defaultPrevented: false, isTrusted: true, timeStamp: 0, preventDefault() {}, stopPropagation() {} }); });

describe('the gather guard across a re-draw', () => {
  const one = parts.map((p, i) => ({ ...p, data: i === 0 ? ('missing' as const) : ('held' as const) }));
  it('a second press while the first is in flight reaches the server once, also after the board is drawn again with a new queueRun', async () => {
    const calls: string[] = [];
    let release: () => void = () => undefined;
    const pending = new Promise<void>(r => { release = r; });
    let redraw: () => void = () => undefined;
    function Page() {
      const [n, setN] = useState(0);
      redraw = () => setN(x => x + 1);
      // a new arrow on each draw, as the page passes it
      return <PartsBoard board={{ clients: [{ ...client, parts: one }] }} setPart={async () => {}} applyPlan={async () => {}} queueRun={async kind => { calls.push(kind + n); await pending; }} />;
    }
    const host = (doc.document as unknown as { body: { appendChild(c: unknown): Host } }).body.appendChild(doc.document.createElement('div'));
    const root = createRoot(host as unknown as Element);
    act(() => root.render(<Page />));
    click(host, find(host, 'BUTTON', WORDS.gather)!);
    act(() => redraw());
    click(host, find(host, 'BUTTON', WORDS.gather)!);
    expect(calls).toHaveLength(1);
    release();
    await act(async () => { await pending; });
    act(() => root.unmount());
  });
});
