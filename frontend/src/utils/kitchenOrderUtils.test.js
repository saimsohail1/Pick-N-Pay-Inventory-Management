import {
  normalizeOrderType,
  isEatInOrder,
  isTakeawayOrder,
  partitionOpenOrders,
  orderServiceLabel,
  orderCardLabel,
  formatOrderTime,
} from './kitchenOrderUtils';

describe('kitchenOrderUtils', () => {
  test('normalizeOrderType defaults missing values to TAKEAWAY', () => {
    expect(normalizeOrderType(null)).toBe('TAKEAWAY');
    expect(normalizeOrderType({})).toBe('TAKEAWAY');
    expect(normalizeOrderType({ orderType: '' })).toBe('TAKEAWAY');
    expect(normalizeOrderType({ orderType: ' eat_in ' })).toBe('EAT_IN');
    expect(normalizeOrderType({ orderType: 'TAKEAWAY' })).toBe('TAKEAWAY');
  });

  test('partitionOpenOrders keeps takeaway-only orders out of eat-in', () => {
    const orders = [
      { id: 1, orderType: 'TAKEAWAY', displayOrderNo: 27 },
      { id: 2, orderType: 'EAT_IN', displayOrderNo: 28, tableNumber: null },
      { id: 3, orderType: 'takeaway', displayOrderNo: 29 },
    ];

    const { eatInOrders, takeawayOrders } = partitionOpenOrders(orders);

    expect(eatInOrders.map((o) => o.id)).toEqual([2]);
    expect(takeawayOrders.map((o) => o.id)).toEqual([1, 3]);
    expect(eatInOrders).toHaveLength(1);
    expect(takeawayOrders).toHaveLength(2);
  });

  test('takeaway-only queue leaves eat-in empty', () => {
    const { eatInOrders, takeawayOrders } = partitionOpenOrders([
      { id: 27, orderType: 'TAKEAWAY', totalAmount: 36.98 },
    ]);

    expect(eatInOrders).toEqual([]);
    expect(takeawayOrders).toHaveLength(1);
    expect(isTakeawayOrder(takeawayOrders[0])).toBe(true);
    expect(isEatInOrder(takeawayOrders[0])).toBe(false);
    expect(orderCardLabel(takeawayOrders[0])).toBe('TAKEAWAY');
    expect(orderServiceLabel(takeawayOrders[0])).toBe('Takeaway');
  });

  test('eat-in without table is still eat-in', () => {
    const order = { id: 5, orderType: 'EAT_IN', tableNumber: null };
    expect(isEatInOrder(order)).toBe(true);
    expect(isTakeawayOrder(order)).toBe(false);
    expect(orderCardLabel(order)).toBe('EAT IN');
    expect(orderServiceLabel(order)).toBe('Eat In');
  });

  test('eat-in with legacy table number keeps table label', () => {
    const order = { id: 6, orderType: 'EAT_IN', tableNumber: 4 };
    expect(orderCardLabel(order)).toBe('TABLE 4');
    expect(orderServiceLabel(order)).toBe('Table 4');
  });

  test('formatOrderTime shows compact clock time', () => {
    expect(formatOrderTime({ createdAt: '2026-12-02T14:32:05' })).toMatch(/14:32/);
    expect(formatOrderTime({})).toBe('');
  });
});
