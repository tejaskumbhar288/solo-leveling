// Node can strip types from a .ts file but will not guess an extension, and the workspace
// sources import each other without one. This resolve hook adds the extension back, so the
// real API can be served straight from source for a browser drive:
//   node --experimental-strip-types --import ./test/register-ts.mjs test/e2e-server.mjs
export async function resolve(specifier, context, next) {
  try {
    return await next(specifier, context);
  } catch (err) {
    if (specifier.startsWith('.') || specifier.startsWith('/')) {
      for (const suffix of ['.ts', '/index.ts', '.tsx']) {
        try { return await next(specifier + suffix, context); } catch { /* try the next */ }
      }
    }
    throw err;
  }
}
