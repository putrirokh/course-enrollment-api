// Pagination parsing - the shared validator for ?limit= and ?offset=.
//
// Every list endpoint accepts the same two query params with the same
// rules, so the parsing lives in ONE place:
//
//   GET /courses?limit=10&offset=20
//     limit  - page size, default 20, at least 1, at most 100
//     offset - rows to skip before the page starts, default 0
//
// The 100 cap is a protection: without it, one client could ask for
// limit=1000000 and make the server fetch the whole table for every
// request. Pagination is supposed to KEEP responses small.

import { HttpError } from "../errors";
import type { Page, PageRequest, Paginated } from "../types";

export const DEFAULT_PAGE_LIMIT = 20;
export const MAX_PAGE_LIMIT = 100;

/**
 * Wraps a store page into the API response envelope - the shape
 * every list endpoint returns since v2:
 *   { data: [...], pagination: { total, limit, offset } }
 */
export function envelope<T>(page: Page<T>, request: PageRequest): Paginated<T> {
  return {
    data: page.data,
    pagination: {
      total: page.total,
      limit: request.limit,
      offset: request.offset,
    },
  };
}

/**
 * Reads limit/offset out of a request's query object and validates
 * them. Absent params fall back to the defaults; anything present
 * but malformed throws HttpError(400) - the central error handler
 * turns that into the JSON error response.
 */
export function parsePagination(query: Record<string, unknown>): PageRequest {
  return {
    limit: parseLimit(query.limit),
    offset: parseOffset(query.offset),
  };
}

function parseLimit(value: unknown): number {
  const limit = parseNonNegativeInt(value, "limit", DEFAULT_PAGE_LIMIT);
  if (limit === 0) {
    throw new HttpError(400, "limit must be at least 1");
  }
  if (limit > MAX_PAGE_LIMIT) {
    throw new HttpError(
      400,
      `limit must be at most ${MAX_PAGE_LIMIT}`,
    );
  }
  return limit;
}

function parseOffset(value: unknown): number {
  return parseNonNegativeInt(value, "offset", 0);
}

/**
 * One query value to a non-negative integer, or a 400.
 * The regex rejects negatives, decimals and words in one stroke;
 * the typeof check rejects repeated params like ?limit=1&limit=2
 * (Express delivers those as an array).
 */
function parseNonNegativeInt(
  value: unknown,
  name: string,
  fallback: number,
): number {
  // Absent OR empty (the request "?limit=" produces "") means unset.
  if (value === undefined || value === "") {
    return fallback;
  }
  if (typeof value !== "string") {
    throw new HttpError(400, `${name} must be a single integer value`);
  }
  if (!/^\d+$/.test(value)) {
    throw new HttpError(400, `${name} must be a non-negative integer`);
  }
  const parsed = Number(value);
  // Guard against absurd sizes BEFORE they reach SQL.
  if (!Number.isSafeInteger(parsed)) {
    throw new HttpError(400, `${name} is too large`);
  }
  return parsed;
}
