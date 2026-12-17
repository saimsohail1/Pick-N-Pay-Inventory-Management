// Helpers for the till's barcode box and item search.

/** Most suggestions shown under the search box. */
export const MAX_SUGGESTIONS = 12;

/**
 * Cleans what a scanner typed: scanners can add a carriage return, line feed,
 * tab or spaces around the code. Returns '' when nothing usable is left.
 */
export const normalizeBarcode = (raw) => {
  if (raw === null || raw === undefined) return '';
  return String(raw).replace(/[\r\n\t]/g, '').trim();
};

/**
 * True when a failed lookup means "no such item" rather than "could not ask".
 * A 404 is a genuine miss. A 400 happens when the barcode has characters the
 * server refuses in a URL (such as an encoded slash), which also means no item.
 * Anything else (no reply, timeout, server error) is a connection problem.
 */
export const isNotFoundError = (err) => {
  const status = err && err.response && err.response.status;
  return status === 404 || status === 400;
};

/**
 * Orders suggestions: exact barcode first, then names that start with the
 * text, then the rest, keeping the server's order within each group.
 */
export const rankSearchResults = (list, query, limit = MAX_SUGGESTIONS) => {
  if (!Array.isArray(list)) return [];
  const text = (query || '').trim();
  const lower = text.toLowerCase();
  const rank = (item) => {
    if (text && (item.barcode || '').trim() === text) return 0;
    if (lower && (item.name || '').toLowerCase().startsWith(lower)) return 1;
    return 2;
  };
  return list
    .map((item, index) => ({ item, index, rank: rank(item) }))
    .sort((a, b) => a.rank - b.rank || a.index - b.index)
    .slice(0, limit)
    .map((entry) => entry.item);
};

/** How many of this item are already in the cart. */
export const quantityInCart = (cart, itemId) =>
  (cart || [])
    .filter((line) => line.itemId != null && line.itemId === itemId)
    .reduce((sum, line) => sum + (Number(line.quantity) || 0), 0);

/** True when adding one more would take the cart past the stock count. */
export const exceedsStock = (item, cart) => {
  const stock = Number(item && item.stockQuantity);
  if (!Number.isFinite(stock)) return false;
  return quantityInCart(cart, item.id) + 1 > stock;
};
