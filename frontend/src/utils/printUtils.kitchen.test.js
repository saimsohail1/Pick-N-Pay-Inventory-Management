import { createOrderTicketHTML, createUnpaidBillHTML } from './printUtils';

describe('kitchen ticket / bill labels', () => {
  test('eat-in without table prints EAT IN on staff ticket', () => {
    const html = createOrderTicketHTML({
      displayOrderNo: 10,
      orderType: 'EAT_IN',
      tableNumber: null,
      saleItems: [{ quantity: 1, itemName: 'Burger' }],
    });
    expect(html).toContain('EAT IN');
    expect(html).not.toContain('>TAKEAWAY<');
  });

  test('takeaway prints TAKEAWAY on staff ticket', () => {
    const html = createOrderTicketHTML({
      displayOrderNo: 11,
      orderType: 'TAKEAWAY',
      tableNumber: null,
      saleItems: [{ quantity: 1, itemName: 'Burger' }],
    });
    expect(html).toContain('TAKEAWAY');
    expect(html).not.toContain('EAT IN');
  });

  test('unpaid bill labels match order type without requiring a table', () => {
    const eatInBill = createUnpaidBillHTML({
      displayOrderNo: 12,
      orderType: 'EAT_IN',
      tableNumber: null,
      totalAmount: 10,
      items: [{ quantity: 1, itemName: 'Wrap', totalPrice: 10 }],
    });
    const takeawayBill = createUnpaidBillHTML({
      displayOrderNo: 13,
      orderType: 'TAKEAWAY',
      tableNumber: null,
      totalAmount: 10,
      items: [{ quantity: 1, itemName: 'Wrap', totalPrice: 10 }],
    });

    expect(eatInBill).toContain('EAT IN');
    expect(takeawayBill).toContain('TAKEAWAY');
  });
});
