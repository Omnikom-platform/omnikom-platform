// Test helper of psql-env.mjs: a module-resolve hook that swaps node:child_process for psql-spawn-stub.mjs in the child node process.
export async function resolve(specifier, context, next) {
  if (specifier === 'node:child_process' && !String(context.parentURL || '').endsWith('psql-spawn-stub.mjs')) {
    return { url: new URL('./psql-spawn-stub.mjs', import.meta.url).href, shortCircuit: true };
  }
  return next(specifier, context);
}
