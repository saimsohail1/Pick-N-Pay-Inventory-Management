import React, { useEffect, useRef, useState } from 'react';
import { Form } from 'react-bootstrap';
import { itemsAPI } from '../services/api';
import { isNotFoundError, normalizeBarcode, rankSearchResults } from '../utils/itemSearch';

const SEARCH_DELAY_MS = 200;

/**
 * Till item search: type part of a name or barcode and pick from the list,
 * or press Enter. A full barcode scanned into this box also works.
 *
 * onSelect(item) is called with the chosen item; the box then clears itself.
 */
const ItemSearchBox = ({
  onSelect,
  searchItems = (text) => itemsAPI.search(text),
  lookupBarcode = (code) => itemsAPI.getByBarcode(code),
  placeholder = 'Search by name or barcode',
}) => {
  const [text, setText] = useState('');
  const [results, setResults] = useState([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [highlight, setHighlight] = useState(-1);
  const [resultsFor, setResultsFor] = useState(''); // the text the suggestions belong to
  const requestRef = useRef(0);
  const blurTimerRef = useRef(null);

  const runSearch = async (query) => {
    const request = ++requestRef.current;
    setLoading(true);
    setFailed(false);
    try {
      const response = await searchItems(query);
      if (request !== requestRef.current) return null; // a newer search has started
      const ranked = rankSearchResults(response && response.data, query);
      setResults(ranked);
      setResultsFor(query);
      setHighlight(ranked.length > 0 ? 0 : -1);
      setOpen(true);
      return ranked;
    } catch (err) {
      if (request !== requestRef.current) return null;
      setResults([]);
      setResultsFor('');
      setHighlight(-1);
      setFailed(true);
      setOpen(true);
      return [];
    } finally {
      if (request === requestRef.current) setLoading(false);
    }
  };

  // Search as the cashier types, after a short pause.
  useEffect(() => {
    const query = text.trim();
    if (!query) {
      requestRef.current += 1; // drop any search still on its way back
      setResults([]);
      setOpen(false);
      setLoading(false);
      setFailed(false);
      setHighlight(-1);
      return undefined;
    }
    const timer = setTimeout(() => runSearch(query), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [text]);

  useEffect(() => () => clearTimeout(blurTimerRef.current), []);

  const choose = (item) => {
    if (!item) return;
    requestRef.current += 1;
    setText('');
    setResults([]);
    setOpen(false);
    setLoading(false);
    setFailed(false);
    setHighlight(-1);
    onSelect(item);
  };

  const handleKeyDown = async (event) => {
    if (event.key === 'Escape') {
      setOpen(false);
      return;
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      if (results.length === 0) return;
      event.preventDefault();
      setOpen(true);
      const step = event.key === 'ArrowDown' ? 1 : -1;
      setHighlight((current) => (current + step + results.length) % results.length);
      return;
    }
    if (event.key !== 'Enter') return;
    event.preventDefault();

    // A highlighted suggestion wins, but only if the list is for exactly what is typed now.
    if (open && highlight >= 0 && highlight < results.length && resultsFor === event.target.value.trim()) {
      choose(results[highlight]);
      return;
    }

    const query = normalizeBarcode(event.target.value);
    if (!query) return;

    // A scanned or typed full barcode goes straight in.
    try {
      const response = await lookupBarcode(query);
      if (response && response.data) {
        choose(response.data);
        return;
      }
    } catch (err) {
      if (!isNotFoundError(err)) {
        setFailed(true);
        setOpen(true);
        return;
      }
    }

    const found = await runSearch(query);
    if (found && found.length === 1) {
      choose(found[0]);
    }
  };

  const showList = open && text.trim() !== '';

  return (
    <Form.Group style={{ position: 'relative' }}>
      <Form.Control
        type="text"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={handleKeyDown}
        onFocus={() => {
          clearTimeout(blurTimerRef.current);
          if (text.trim()) setOpen(true);
        }}
        onBlur={() => {
          blurTimerRef.current = setTimeout(() => setOpen(false), 150);
        }}
        placeholder={placeholder}
        autoComplete="off"
        aria-label="Search items"
        role="combobox"
        aria-expanded={showList}
        aria-controls="item-search-results"
        style={{ fontSize: '1rem', borderColor: '#333333', backgroundColor: '#2a2a2a', color: '#ffffff' }}
      />
      {showList && (
        <div
          id="item-search-results"
          role="listbox"
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            top: '100%',
            zIndex: 1050,
            backgroundColor: '#1f1f1f',
            border: '1px solid #555',
            borderRadius: '4px',
            maxHeight: '300px',
            overflowY: 'auto',
          }}
        >
          {loading && results.length === 0 && (
            <div className="px-3 py-2 small" style={{ color: '#aaaaaa' }}>Searching...</div>
          )}
          {!loading && failed && (
            <div className="px-3 py-2 small" style={{ color: '#ff8080' }}>
              Search is not available right now. Check the backend is running.
            </div>
          )}
          {!loading && !failed && results.length === 0 && (
            <div className="px-3 py-2 small" style={{ color: '#aaaaaa' }}>No items found</div>
          )}
          {results.map((item, index) => (
            <button
              key={item.id}
              type="button"
              role="option"
              aria-selected={index === highlight}
              // Keep focus in the box so it doesn't close before the click lands.
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => choose(item)}
              onMouseEnter={() => setHighlight(index)}
              className="w-100 text-start"
              style={{
                display: 'block',
                background: index === highlight ? '#3a3a3a' : 'transparent',
                border: 'none',
                borderBottom: '1px solid #333',
                color: '#ffffff',
                padding: '0.6rem 0.75rem',
              }}
            >
              <div style={{ fontSize: '0.95rem', fontWeight: 600 }}>{item.name}</div>
              <div style={{ fontSize: '0.75rem', color: '#aaaaaa' }}>
                {item.barcode ? `${item.barcode} · ` : ''}€{parseFloat(item.price || 0).toFixed(2)}
                {item.stockQuantity != null ? ` · ${item.stockQuantity} in stock` : ''}
              </div>
            </button>
          ))}
        </div>
      )}
    </Form.Group>
  );
};

export default ItemSearchBox;
