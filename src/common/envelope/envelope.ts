/**
 * Standard success envelope for the REST corrections (S7).
 *
 * Every list answers `200 { data: T[], meta: { total, nextCursor } }`,
 * every singleton get/create/update answers `200/201 { data: T }`, and
 * delete stays `204` with no body. Error responses keep the existing
 * `{ error: … }` envelope untouched.
 *
 * `paginate` reuses the `listTenants` cursor semantics (default: all
 * records; `nextCursor: null` on the last page) and is shared so every
 * list resource builds its page identically.
 */

export interface ListMeta {
  total: number;
  nextCursor: string | null;
}

export interface EnvelopeList<T> {
  data: T[];
  meta: ListMeta;
}

export interface EnvelopeItem<T> {
  data: T;
}

/** Wraps a single resource (get / create / update) as `{ data: T }`. */
export function envelopeItem<T>(data: T): EnvelopeItem<T> {
  return { data };
}

/** Wraps a page of resources as `{ data: T[], meta: { total, nextCursor } }`. */
export function envelopeList<T>(
  data: T[],
  total: number,
  nextCursor: string | null,
): EnvelopeList<T> {
  return { data, meta: { total, nextCursor } };
}

/**
 * Cursor pagination with the `listTenants` semantics:
 * - `limit` defaults to all records.
 * - `cursor` starts after the record whose id matches it.
 * - `nextCursor` is `null` on the last page.
 *
 * `getId` extracts the opaque cursor value from each record (e.g. `id`,
 * `uid`, `code`, `String(day)`).
 */
export function paginate<T>(
  records: T[],
  params: { limit?: number; cursor?: string } = {},
  getId: (item: T) => string,
): EnvelopeList<T> {
  const total = records.length;
  const { limit, cursor } = params;

  let startIndex = 0;
  if (cursor) {
    const cursorIndex = records.findIndex((r) => getId(r) === cursor);
    startIndex = cursorIndex >= 0 ? cursorIndex + 1 : records.length;
  }

  let page = records.slice(startIndex);
  const cap = params.limit ?? records.length;
  page = page.slice(0, cap);

  const last = page[page.length - 1];
  const nextCursor =
    page.length === cap && startIndex + page.length < total
      ? (last && getId(last)) ?? null
      : null;

  return envelopeList(page, total, nextCursor);
}
