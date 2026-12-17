import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import ItemSearchBox from './ItemSearchBox';

jest.mock('../services/api', () => ({ itemsAPI: { search: jest.fn(), getByBarcode: jest.fn() } }));

const lostMary = { id: 1, name: 'Lost Mary Pineapple', barcode: '6932570153715', price: 19.99, stockQuantity: 12 };
const lostMaryGrape = { id: 2, name: 'Lost Mary Grape', barcode: '6932570153999', price: 19.99, stockQuantity: 4 };
const notFound = () => Promise.reject({ response: { status: 404 } });

const setup = (props = {}) => {
  const onSelect = jest.fn();
  const searchItems = props.searchItems || jest.fn(() => Promise.resolve({ data: [lostMary, lostMaryGrape] }));
  const lookupBarcode = props.lookupBarcode || jest.fn(notFound);
  const user = userEvent.setup();
  render(<ItemSearchBox onSelect={onSelect} searchItems={searchItems} lookupBarcode={lookupBarcode} />);
  return { user, onSelect, searchItems, lookupBarcode, box: screen.getByRole('combobox', { name: 'Search items' }) };
};

describe('ItemSearchBox', () => {
  it('shows matching items with barcode, price and stock as you type', async () => {
    const { user, box, searchItems } = setup();

    await user.type(box, 'lost');

    expect(await screen.findByText('Lost Mary Pineapple')).toBeInTheDocument();
    expect(screen.getByText(/6932570153715 · €19.99 · 12 in stock/)).toBeInTheDocument();
    expect(searchItems).toHaveBeenLastCalledWith('lost');
  });

  it('waits for typing to pause instead of searching on every key', async () => {
    const { user, box, searchItems } = setup();

    await user.type(box, 'lost mary');

    await screen.findByText('Lost Mary Pineapple');
    expect(searchItems.mock.calls.length).toBeLessThan(3);
  });

  it('adds an item when it is tapped and clears the box', async () => {
    const { user, box, onSelect } = setup();
    await user.type(box, 'grape');

    await user.click(await screen.findByText('Lost Mary Grape'));

    expect(onSelect).toHaveBeenCalledWith(lostMaryGrape);
    expect(box).toHaveValue('');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });

  it('picks the highlighted item with the arrow keys and Enter', async () => {
    const { user, box, onSelect } = setup();
    await user.type(box, 'lost');
    await screen.findByText('Lost Mary Grape');

    await user.keyboard('{ArrowDown}{Enter}');

    expect(onSelect).toHaveBeenCalledWith(lostMaryGrape);
  });

  it('adds a full barcode straight away on Enter', async () => {
    const lookupBarcode = jest.fn(() => Promise.resolve({ data: lostMary }));
    const searchItems = jest.fn(() => new Promise(() => {})); // never answers
    const { user, box, onSelect } = setup({ lookupBarcode, searchItems });

    await user.type(box, ' 6932570153715 {Enter}');

    await waitFor(() => expect(onSelect).toHaveBeenCalledWith(lostMary));
    expect(lookupBarcode).toHaveBeenCalledWith('6932570153715');
  });

  it('does not pick a stale suggestion when a barcode is scanned in quickly', async () => {
    const lookupBarcode = jest.fn((code) =>
      code === '6932570153999' ? Promise.resolve({ data: lostMaryGrape }) : notFound());
    const { user, box, onSelect } = setup({ lookupBarcode });
    await user.type(box, '6932570153');
    await screen.findByText('Lost Mary Pineapple'); // suggestions for the partial code

    await user.type(box, '999{Enter}');

    await waitFor(() => expect(onSelect).toHaveBeenCalledWith(lostMaryGrape));
    expect(onSelect).toHaveBeenCalledTimes(1);
  });

  it('adds the only match on Enter when the text is not a barcode', async () => {
    const searchItems = jest.fn(() => Promise.resolve({ data: [lostMaryGrape] }));
    const { user, box, onSelect } = setup({ searchItems });

    await user.type(box, 'grape{Enter}');

    await waitFor(() => expect(onSelect).toHaveBeenCalledWith(lostMaryGrape));
  });

  it('says when nothing matches', async () => {
    const { user, box } = setup({ searchItems: jest.fn(() => Promise.resolve({ data: [] })) });

    await user.type(box, 'zzz');

    expect(await screen.findByText('No items found')).toBeInTheDocument();
  });

  it('says when the backend cannot be reached, and works again once it can', async () => {
    const searchItems = jest.fn()
      .mockImplementationOnce(() => Promise.reject(new Error('Network Error')))
      .mockImplementation(() => Promise.resolve({ data: [lostMary] }));
    const { user, box } = setup({ searchItems });

    await user.type(box, 'lost');
    expect(await screen.findByText(/Search is not available right now/)).toBeInTheDocument();

    await user.type(box, ' m');
    expect(await screen.findByText('Lost Mary Pineapple')).toBeInTheDocument();
    expect(screen.queryByText(/Search is not available/)).not.toBeInTheDocument();
  });

  it('ignores an old reply that arrives after a newer one', async () => {
    let answerOld;
    const searchItems = jest.fn((text) => (text === 'lo'
      ? new Promise((resolve) => { answerOld = resolve; })
      : Promise.resolve({ data: [lostMaryGrape] })));
    const { user, box } = setup({ searchItems });

    await user.type(box, 'lo');
    await waitFor(() => expect(searchItems).toHaveBeenCalledWith('lo'));
    await user.type(box, 'st grape');
    await screen.findByText('Lost Mary Grape');

    answerOld({ data: [lostMary] });

    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByText('Lost Mary Pineapple')).not.toBeInTheDocument();
  });

  it('closes the list with Escape and on clearing the text', async () => {
    const { user, box } = setup();
    await user.type(box, 'lost');
    await screen.findByRole('listbox');

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();

    await user.clear(box);
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });

  it('does nothing on Enter in an empty box', async () => {
    const { user, box, onSelect, lookupBarcode } = setup();

    await user.type(box, '   {Enter}');

    expect(lookupBarcode).not.toHaveBeenCalled();
    expect(onSelect).not.toHaveBeenCalled();
  });
});
