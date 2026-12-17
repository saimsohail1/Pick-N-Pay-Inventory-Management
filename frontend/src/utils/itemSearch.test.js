import {
  exceedsStock,
  isNotFoundError,
  MAX_SUGGESTIONS,
  normalizeBarcode,
  quantityInCart,
  rankSearchResults,
} from './itemSearch';

describe('normalizeBarcode', () => {
  it('strips what scanners add around the code', () => {
    expect(normalizeBarcode('  5000112637922\r\n')).toBe('5000112637922');
    expect(normalizeBarcode('\t693257\t')).toBe('693257');
  });

  it('keeps spaces and dashes inside the code', () => {
    expect(normalizeBarcode(' AB-12 34 ')).toBe('AB-12 34');
  });

  it('gives an empty string for nothing usable', () => {
    expect(normalizeBarcode(null)).toBe('');
    expect(normalizeBarcode(undefined)).toBe('');
    expect(normalizeBarcode('  \r\n')).toBe('');
  });

  it('accepts numbers', () => {
    expect(normalizeBarcode(12345)).toBe('12345');
  });
});

describe('isNotFoundError', () => {
  it('treats 404 and 400 as no such item', () => {
    expect(isNotFoundError({ response: { status: 404 } })).toBe(true);
    expect(isNotFoundError({ response: { status: 400 } })).toBe(true);
  });

  it('treats no reply, timeouts and server errors as connection problems', () => {
    expect(isNotFoundError({ message: 'Network Error' })).toBe(false);
    expect(isNotFoundError({ code: 'ECONNABORTED' })).toBe(false);
    expect(isNotFoundError({ response: { status: 500 } })).toBe(false);
    expect(isNotFoundError(undefined)).toBe(false);
  });
});

describe('rankSearchResults', () => {
  const items = [
    { id: 1, name: 'Big Mint', barcode: '111' },
    { id: 2, name: 'Mint Gum', barcode: '222' },
    { id: 3, name: 'Spearmint', barcode: 'mint' },
  ];

  it('puts an exact barcode first, then names starting with the text', () => {
    expect(rankSearchResults(items, 'mint').map((i) => i.id)).toEqual([3, 2, 1]);
  });

  it('keeps the server order inside each group', () => {
    const list = [
      { id: 1, name: 'Elf Bar Blue' },
      { id: 2, name: 'Elf Bar Apple' },
    ];
    expect(rankSearchResults(list, 'elf').map((i) => i.id)).toEqual([1, 2]);
  });

  it('limits the list', () => {
    const many = Array.from({ length: 40 }, (_, i) => ({ id: i, name: `Item ${i}` }));
    expect(rankSearchResults(many, 'item')).toHaveLength(MAX_SUGGESTIONS);
  });

  it('copes with a missing list or missing fields', () => {
    expect(rankSearchResults(null, 'x')).toEqual([]);
    expect(rankSearchResults([{ id: 1 }], 'x')).toEqual([{ id: 1 }]);
  });
});

describe('stock checks against the cart', () => {
  const cart = [
    { itemId: 7, quantity: 2 },
    { itemId: null, quantity: 5 }, // quick sale line
    { itemId: 7, quantity: 1 },
  ];

  it('counts how many of an item are in the cart', () => {
    expect(quantityInCart(cart, 7)).toBe(3);
    expect(quantityInCart(cart, 8)).toBe(0);
    expect(quantityInCart(undefined, 7)).toBe(0);
  });

  it('allows adding up to the stock count and no further', () => {
    expect(exceedsStock({ id: 7, stockQuantity: 4 }, cart)).toBe(false);
    expect(exceedsStock({ id: 7, stockQuantity: 3 }, cart)).toBe(true);
    expect(exceedsStock({ id: 8, stockQuantity: 0 }, cart)).toBe(true);
    expect(exceedsStock({ id: 8, stockQuantity: 1 }, [])).toBe(false);
  });

  it('does not block an item with no stock figure', () => {
    expect(exceedsStock({ id: 9 }, cart)).toBe(false);
  });
});
