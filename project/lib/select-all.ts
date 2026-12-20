/**
 * Every row of a query, page by page (20 Dec 2026, C20). Supabase returns at
 * most 1000 rows per request, so a list loaded in one request silently stops
 * at 1000; the monthly report pages through everything, and so must the
 * screens it is compared with. `page(from, to)` runs the query with
 * .range(from, to) and a stable order.
 */
export async function selectAll<T>(
  page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>,
  size = 1000,
): Promise<{ data: T[]; error: unknown }> {
  const out: T[] = [];
  for (let from = 0; ; from += size) {
    const { data, error } = await page(from, from + size - 1);
    if (error) return { data: out, error };
    out.push(...(data || []));
    if (!data || data.length < size) return { data: out, error: null };
  }
}
