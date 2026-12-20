export interface ListMeta {
  page: number;
  per_page: number;
  total: number;
  total_pages: number;
}

export interface ResponseMeta {
  request_id: string;
  timestamp: string;
  page?: number;
  per_page?: number;
  total?: number;
  total_pages?: number;
}

export function buildListMeta(
  page: number,
  perPage: number,
  total: number,
): ListMeta {
  const totalPages = total > 0 ? Math.ceil(total / perPage) : 0;
  return { page, per_page: perPage, total, total_pages: totalPages };
}

export function buildMeta(
  requestId: string,
  now: Date,
  pagination?: ListMeta,
): ResponseMeta {
  const base: ResponseMeta = {
    request_id: requestId,
    timestamp: now.toISOString(),
  };
  if (pagination) {
    return { ...base, ...pagination };
  }
  return base;
}
