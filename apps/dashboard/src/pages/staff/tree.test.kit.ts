// Shared by the staff screen tests: a view is a plain function, so a test calls it and reads the element tree it returns.
import { isValidElement, type ReactElement, type ReactNode } from 'react';

export type El = ReactElement<Record<string, unknown> & { children?: ReactNode }>;
/** Every host or component element of a tree, depth first. */
export function walk(node: ReactNode, out: El[] = []): El[] {
  if (Array.isArray(node)) node.forEach(n => walk(n, out));
  else if (isValidElement(node)) { out.push(node as El); walk((node.props as { children?: ReactNode }).children, out); }
  return out;
}
/** The words of a tree, joined. */
export const text = (node: ReactNode): string => (Array.isArray(node) ? node.map(text).join('') : isValidElement(node) ? text((node.props as { children?: ReactNode }).children) : node == null || typeof node === 'boolean' ? '' : String(node));
