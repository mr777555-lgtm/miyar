/** حدود موحّدة لقوائم API: لا استعلام غير محدود، ولا صفحة سالبة. */
export type Paging = { page: number; take: number; skip: number };

export function parsePaging(
  params: URLSearchParams,
  defaultTake = 200,
  maxTake = 500,
): Paging {
  const rawPage = Number(params.get("page") ?? "1");
  const rawTake = Number(params.get("limit") ?? String(defaultTake));
  const page = Number.isInteger(rawPage) && rawPage > 0 ? Math.min(rawPage, 100_000) : 1;
  const take = Number.isInteger(rawTake) && rawTake > 0 ? Math.min(rawTake, maxTake) : defaultTake;
  return { page, take, skip: (page - 1) * take };
}

export function paginationMeta(total: number, paging: Paging) {
  return {
    page: paging.page,
    pageSize: paging.take,
    total,
    totalPages: Math.max(1, Math.ceil(total / paging.take)),
  };
}

export function pagingSchemaDoc(defaultTake: number, maxTake: number): string {
  return `?page=1&limit=${defaultTake} (الحد الأقصى ${maxTake})`;
}
