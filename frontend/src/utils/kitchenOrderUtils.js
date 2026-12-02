/** Shared kitchen-order helpers for till ORDERS UI. */

export const normalizeOrderType = (order) => {
  const raw = order?.orderType;
  if (raw == null || raw === '') return 'TAKEAWAY';
  return String(raw).trim().toUpperCase();
};

export const isEatInOrder = (order) => normalizeOrderType(order) === 'EAT_IN';

export const isTakeawayOrder = (order) => normalizeOrderType(order) === 'TAKEAWAY';

export const partitionOpenOrders = (orders = []) => {
  const list = Array.isArray(orders) ? orders : [];
  return {
    eatInOrders: list.filter(isEatInOrder),
    takeawayOrders: list.filter(isTakeawayOrder),
  };
};

export const orderServiceLabel = (order) => {
  if (isEatInOrder(order)) {
    return order?.tableNumber ? `Table ${order.tableNumber}` : 'Eat In';
  }
  return 'Takeaway';
};

export const orderCardLabel = (order) => {
  if (isEatInOrder(order)) {
    return order?.tableNumber ? `TABLE ${order.tableNumber}` : 'EAT IN';
  }
  return 'TAKEAWAY';
};
