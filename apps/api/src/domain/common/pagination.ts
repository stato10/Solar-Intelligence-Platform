export interface PaginationParams {
  page?: number;
  limit?: number;
}

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface PaginatedResult<T> {
  items: T[];
  pagination: PaginationMeta;
}

/** A page window in database terms (OFFSET / LIMIT). */
export interface PageWindow {
  page: number;
  limit: number;
  skip: number;
  take: number;
}

/** A page of rows plus the total row count for the same filter. */
export interface PageOf<T> {
  items: T[];
  total: number;
}

const DEFAULT_PAGE = 1;
const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 100;

export function resolvePageWindow(params: PaginationParams): PageWindow {
  const page = Math.max(Math.trunc(params.page ?? DEFAULT_PAGE), 1);
  const limit = Math.min(Math.max(Math.trunc(params.limit ?? DEFAULT_LIMIT), 1), MAX_LIMIT);
  return { page, limit, skip: (page - 1) * limit, take: limit };
}

export function toPaginatedResult<T>(pageOf: PageOf<T>, window: PageWindow): PaginatedResult<T> {
  return {
    items: pageOf.items,
    pagination: {
      page: window.page,
      limit: window.limit,
      total: pageOf.total,
      totalPages: Math.max(Math.ceil(pageOf.total / window.limit), 1)
    }
  };
}
