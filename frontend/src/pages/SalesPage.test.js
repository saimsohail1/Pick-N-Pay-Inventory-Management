import React from 'react';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import SalesPage from './SalesPage';
import { categoriesAPI, itemsAPI, salesAPI } from '../services/api';

// The real page, with the backend, login, camera scanner and printer replaced.
jest.mock('../services/api', () => ({
  itemsAPI: { getAvailable: jest.fn(), getByBarcode: jest.fn(), search: jest.fn() },
  salesAPI: { create: jest.fn() },
  categoriesAPI: { getAll: jest.fn(() => Promise.resolve({ data: [] })) },
  companySettingsAPI: { get: jest.fn(() => Promise.resolve({ data: { companyName: 'Test Shop' } })) },
}));
jest.mock('../contexts/AuthContext', () => ({
  useAuth: () => ({ user: { id: 1, username: 'admin', role: 'ADMIN' }, logout: jest.fn() }),
}));
jest.mock('../components/BarcodeScanner', () => () => null);
jest.mock('../components/SimpleBarcodeScanner', () => () => null);
jest.mock('../components/EditItemDialog', () => () => null);
jest.mock('../utils/printUtils', () => ({
  directPrint: jest.fn(),
  createReceiptHTML: jest.fn(),
  printReceiptRaw: jest.fn(),
}));
jest.mock('jsbarcode', () => jest.fn());

const lostMary = { id: 1, name: 'Lost Mary Pineapple', barcode: '6932570153715', price: 19.99, stockQuantity: 12, vatRate: 23 };
const lastElfBar = { id: 2, name: 'Elf Bar Last One', barcode: '6975000000001', price: 6, stockQuantity: 1, vatRate: 23 };
const crisps = { id: 3, name: 'Tayto Cheese & Onion', barcode: '5099000000002', price: 1.5, stockQuantity: 40, vatRate: 0 };
const catalogue = [lostMary, lastElfBar, crisps];

const byBarcode = (code) => {
  const item = catalogue.find((i) => i.barcode === code);
  return item ? Promise.resolve({ data: item }) : Promise.reject({ response: { status: 404 } });
};

beforeEach(() => {
  jest.clearAllMocks();
  localStorage.clear();
  itemsAPI.getAvailable.mockResolvedValue({ data: catalogue });
  itemsAPI.getByBarcode.mockImplementation(byBarcode);
  itemsAPI.search.mockImplementation((text) => Promise.resolve({
    data: catalogue.filter((i) => i.name.toLowerCase().includes(text.toLowerCase())),
  }));
  salesAPI.create.mockImplementation((sale) => Promise.resolve({ data: { id: 501, ...sale } }));
});

const renderTill = () => {
  const user = userEvent.setup();
  render(<MemoryRouter><SalesPage /></MemoryRouter>);
  return { user, barcode: screen.getByRole('textbox', { name: 'Barcode' }) };
};

const scan = async (user, box, code) => {
  await user.click(box);
  await user.keyboard(`${code}{Enter}`);
};

/** Types into item search the way a cashier would: after the till has settled from the last scan. */
const typeInSearch = async (user, barcodeBox, text) => {
  await waitFor(() => expect(barcodeBox).toHaveFocus());
  const search = screen.getByRole('combobox', { name: 'Search items' });
  await user.type(search, text);
  return search;
};

/** Pays by card from the checkout dialog; returns the sale sent to the backend. */
const payByCard = async (user) => {
  await user.click(screen.getByRole('button', { name: /^Checkout$/ }));
  await user.click(await screen.findByRole('button', { name: /^CARD €/ }));
  await waitFor(() => expect(salesAPI.create).toHaveBeenCalledTimes(1));
  return salesAPI.create.mock.calls[0][0];
};

const addManualSale = async (user, amount) => {
  await user.click(screen.getByRole('button', { name: /Manual Sales/ }));
  await user.type(screen.getByPlaceholderText('0.00'), amount);
  await user.click(screen.getByRole('button', { name: /Add to Cart/ }));
};

describe('Sales page barcode box', () => {
  it('adds a scanned item to the cart and keeps the box ready for the next scan', async () => {
    const { user, barcode } = renderTill();

    await scan(user, barcode, '6932570153715');

    expect(await screen.findAllByText('Lost Mary Pineapple')).not.toHaveLength(0);
    expect(itemsAPI.getByBarcode).toHaveBeenCalledWith('6932570153715');
    expect(barcode).toHaveValue('');
    await waitFor(() => expect(barcode).toHaveFocus());
  });

  it('ignores spaces a scanner adds and an empty Enter', async () => {
    const { user, barcode } = renderTill();

    await scan(user, barcode, '   ');
    expect(itemsAPI.getByBarcode).not.toHaveBeenCalled();

    await scan(user, barcode, '  6932570153715  ');
    await waitFor(() => expect(itemsAPI.getByBarcode).toHaveBeenCalledWith('6932570153715'));
  });

  it('looks each scan up once', async () => {
    const { user, barcode } = renderTill();

    await scan(user, barcode, '6932570153715');
    await screen.findAllByText('Lost Mary Pineapple');

    expect(itemsAPI.getByBarcode).toHaveBeenCalledTimes(1);
  });

  it('counts the same item scanned twice as quantity 2 and sells it that way', async () => {
    const { user, barcode } = renderTill();

    await scan(user, barcode, '6932570153715');
    await screen.findAllByText('Lost Mary Pineapple');
    await scan(user, barcode, '6932570153715');
    await waitFor(() => expect(itemsAPI.getByBarcode).toHaveBeenCalledTimes(2));

    const sale = await payByCard(user);
    expect(sale.paymentMethod).toBe('CARD');
    expect(sale.saleItems).toEqual([
      expect.objectContaining({ itemId: 1, quantity: 2, unitPrice: 19.99, vatRate: 23 }),
    ]);
    expect(sale.totalAmount).toBeCloseTo(39.98, 2);
  });

  it('offers to register an unknown barcode', async () => {
    const { user, barcode } = renderTill();

    await scan(user, barcode, '0000000000000');

    expect(await screen.findByText('Register this item?')).toBeInTheDocument();
    expect(screen.getByText('Barcode: 0000000000000')).toBeInTheDocument();
  });

  it('says the backend is not answering instead of offering to register, and scans again afterwards', async () => {
    itemsAPI.getByBarcode.mockImplementationOnce(() => Promise.reject(new Error('Network Error')));
    const { user, barcode } = renderTill();

    await scan(user, barcode, '6932570153715');

    expect(await screen.findByText(/Could not look up barcode 6932570153715/)).toBeInTheDocument();
    expect(screen.queryByText('Register this item?')).not.toBeInTheDocument();

    await scan(user, barcode, '6932570153715');
    expect(await screen.findAllByText('Lost Mary Pineapple')).not.toHaveLength(0);
  });

  it('stops at the stock count instead of failing at payment', async () => {
    const { user, barcode } = renderTill();

    await scan(user, barcode, '6975000000001');
    await screen.findAllByText('Elf Bar Last One');
    await scan(user, barcode, '6975000000001');

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/Out of Stock/)).toBeInTheDocument();
    expect(dialog).toHaveTextContent('Only 1 of Elf Bar Last One in stock, and 1 already in the cart.');

    await user.click(within(dialog).getByRole('button', { name: /OK/ }));
    const sale = await payByCard(user);
    expect(sale.saleItems).toEqual([expect.objectContaining({ itemId: 2, quantity: 1 })]);
  });

  it('keeps each item’s own VAT rate, including 0%', async () => {
    const { user, barcode } = renderTill();

    await scan(user, barcode, '5099000000002');
    await screen.findAllByText('Tayto Cheese & Onion');

    const sale = await payByCard(user);
    expect(sale.saleItems[0].vatRate).toBe(0);
  });
});

describe('Sales page item search', () => {
  it('adds a searched item and hands focus back to the barcode box', async () => {
    const { user, barcode } = renderTill();

    await typeInSearch(user, barcode, 'tayto');
    await user.click(await screen.findByRole('option', { name: /Tayto Cheese & Onion/ }));

    expect(await screen.findAllByText('Tayto Cheese & Onion')).not.toHaveLength(0);
    await waitFor(() => expect(barcode).toHaveFocus());

    const sale = await payByCard(user);
    expect(sale.saleItems).toEqual([expect.objectContaining({ itemId: 3, quantity: 1, vatRate: 0 })]);
  });

  it('applies the stock limit to searched items too', async () => {
    const { user, barcode } = renderTill();
    await scan(user, barcode, '6975000000001');
    await screen.findAllByText('Elf Bar Last One');

    await typeInSearch(user, barcode, 'elf bar');
    await user.click(await screen.findByRole('option', { name: /Elf Bar Last One/ }));

    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('Only 1 of Elf Bar Last One in stock, and 1 already in the cart.');
  });
});

describe('Sales page card payment', () => {
  it('records one sale even if CARD is tapped twice', async () => {
    let finish;
    salesAPI.create.mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
    const { user, barcode } = renderTill();
    await scan(user, barcode, '6932570153715');
    await screen.findAllByText('Lost Mary Pineapple');

    await user.click(screen.getByRole('button', { name: /^Checkout$/ }));
    await user.dblClick(await screen.findByRole('button', { name: /^CARD €/ }));

    finish({ data: { id: 900 } });
    expect(await screen.findByText('Card payment completed successfully!')).toBeInTheDocument();
    expect(salesAPI.create).toHaveBeenCalledTimes(1);
  });

  it('is not stuck after a refused sale: the cart stays and the next sale goes through', async () => {
    salesAPI.create.mockImplementationOnce(() =>
      Promise.reject({ response: { status: 400, data: 'Error creating sale: Insufficient stock for item: Lost Mary Pineapple' } }));
    const { user, barcode } = renderTill();
    await scan(user, barcode, '6932570153715');
    await screen.findAllByText('Lost Mary Pineapple');

    await payByCard(user);
    expect(await screen.findByText(/Insufficient stock for item: Lost Mary Pineapple/)).toBeInTheDocument();

    salesAPI.create.mockClear();
    const sale = await payByCard(user);
    expect(sale.saleItems).toEqual([expect.objectContaining({ itemId: 1, quantity: 1 })]);
    expect(await screen.findByText('Card payment completed successfully!')).toBeInTheDocument();
  });
});

describe('Sales page "Complete Sale" step', () => {
  it('saves a scanned-item card sale straight away, without the Sale Notes step', async () => {
    const { user, barcode } = renderTill();
    await scan(user, barcode, '6932570153715');
    await screen.findAllByText('Lost Mary Pineapple');

    await payByCard(user);

    expect(screen.queryByRole('button', { name: /Complete Sale/ })).not.toBeInTheDocument();
    expect(await screen.findByText('Card payment completed successfully!')).toBeInTheDocument();
  });

  it('saves an exact-cash sale straight away', async () => {
    const { user, barcode } = renderTill();
    await scan(user, barcode, '5099000000002');
    await screen.findAllByText('Tayto Cheese & Onion');

    await user.click(screen.getByRole('button', { name: /^Checkout$/ }));
    await user.click(await screen.findByRole('button', { name: /^CASH €/ }));

    await waitFor(() => expect(salesAPI.create).toHaveBeenCalledTimes(1));
    expect(salesAPI.create.mock.calls[0][0].paymentMethod).toBe('CASH');
    expect(screen.queryByRole('button', { name: /Complete Sale/ })).not.toBeInTheDocument();
  });

  it('saves a quick sale straight away', async () => {
    categoriesAPI.getAll.mockResolvedValueOnce({ data: [{ id: 1, name: 'Quick Sale', displayOnPos: true }] });
    const { user } = renderTill();
    await user.click(await screen.findByRole('button', { name: /Quick Sale/ }));
    await user.click(await screen.findByRole('button', { name: /^€5\.00$/ }));
    await screen.findAllByText(/Quick Sale \(€5\.00\)/);

    const sale = await payByCard(user);

    expect(sale.saleItems).toEqual([expect.objectContaining({ itemId: null, unitPrice: 5 })]);
    expect(screen.queryByRole('button', { name: /Complete Sale/ })).not.toBeInTheDocument();
  });

  it('still asks for Sale Notes and Complete Sale when the cart has a manual sale', async () => {
    const { user } = renderTill();
    await addManualSale(user, '12.50');
    await screen.findAllByText(/Manual Sale \(€12\.50\)/);

    await user.click(screen.getByRole('button', { name: /^Checkout$/ }));
    await user.click(await screen.findByRole('button', { name: /^CARD €/ }));

    const complete = await screen.findByRole('button', { name: /Complete Sale/ });
    expect(salesAPI.create).not.toHaveBeenCalled();
    await user.type(screen.getByPlaceholderText(/Enter notes for this sale/), 'Phone repair');
    await user.click(complete);

    await waitFor(() => expect(salesAPI.create).toHaveBeenCalledTimes(1));
    const sale = salesAPI.create.mock.calls[0][0];
    expect(sale.notes).toBe('Phone repair');
    expect(sale.saleItems).toEqual([expect.objectContaining({ itemId: null, unitPrice: 12.5, vatRate: 0 })]);
  });

  it('asks for Complete Sale when a manual sale is mixed with scanned items', async () => {
    const { user, barcode } = renderTill();
    await scan(user, barcode, '6932570153715');
    await screen.findAllByText('Lost Mary Pineapple');
    await addManualSale(user, '3');

    await user.click(screen.getByRole('button', { name: /^Checkout$/ }));
    await user.click(await screen.findByRole('button', { name: /^CARD €/ }));

    expect(await screen.findByRole('button', { name: /Complete Sale/ })).toBeInTheDocument();
    expect(salesAPI.create).not.toHaveBeenCalled();
  });
});
