export async function pool(items, worker, concurrency = 4) {
  const results = new Array(items.length); let i = 0;
  const runners = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (i < items.length) { const idx = i++; try { results[idx] = await worker(items[idx], idx); } catch (e) { results[idx] = { error: String(e.message).slice(0, 140) }; } }
  });
  await Promise.all(runners);
  return results;
}
