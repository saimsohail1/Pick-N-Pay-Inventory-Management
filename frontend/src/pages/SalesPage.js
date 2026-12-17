import React, { useState, useEffect, useRef } from 'react';
import { useTimeoutManager } from '../hooks/useTimeoutManager';
import {
  Row,
  Col,
  Card,
  Button,
  Table,
  Modal,
  Alert,
  Spinner,
  Form,
  Badge,
  Container,
  InputGroup
} from 'react-bootstrap';
import { useForm, Controller } from 'react-hook-form';
import { useNavigate } from 'react-router-dom';
import { itemsAPI, salesAPI, categoriesAPI, companySettingsAPI } from '../services/api';
import { useAuth } from '../contexts/AuthContext';
import BarcodeScanner from '../components/BarcodeScanner';
import FullscreenIndicator from '../components/FullscreenIndicator';
import SimpleBarcodeScanner from '../components/SimpleBarcodeScanner';
import EditItemDialog from '../components/EditItemDialog';
import ItemSearchBox from '../components/ItemSearchBox';
import { exceedsStock, isNotFoundError, normalizeBarcode, quantityInCart } from '../utils/itemSearch';
import JsBarcode from 'jsbarcode';
import { directPrint, createReceiptHTML, printReceiptRaw } from '../utils/printUtils';

const SalesPage = () => {
  const [cart, setCart] = useState([]);
  const [items, setItems] = useState([]);
  const [categories, setCategories] = useState([]);
  const [companyName, setCompanyName] = useState("Inventory System");
  const [companyAddress, setCompanyAddress] = useState('');
  const [lastSale, setLastSale] = useState(null);
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [success, setSuccess] = useState(null);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [simpleScannerOpen, setSimpleScannerOpen] = useState(false);
  const [addItemDialogOpen, setAddItemDialogOpen] = useState(false);
  const [quickPrice, setQuickPrice] = useState('');
  const [barcodeInput, setBarcodeInput] = useState('');
  const [isScanning, setIsScanning] = useState(false);
  const barcodeInputRef = useRef(null);
  const paymentInProgressRef = useRef(false);
  const cashPaymentTimeoutRef = useRef(null);
  const [checkoutDialogOpen, setCheckoutDialogOpen] = useState(false);
  const [cashAmount, setCashAmount] = useState('');
  const [selectedNotes, setSelectedNotes] = useState({});
  const [saleNotes, setSaleNotes] = useState(''); // Notes for the sale
  const [selectedVatRate, setSelectedVatRate] = useState(null); // Selected VAT rate for the sale
  const [notesVatDialogOpen, setNotesVatDialogOpen] = useState(false); // Dialog for notes and VAT selection
  const [pendingPaymentMethod, setPendingPaymentMethod] = useState(null); // Store payment method while showing notes/VAT dialog
  const [cashConfirmDialogOpen, setCashConfirmDialogOpen] = useState(false);
  const [changeDue, setChangeDue] = useState(0);
  const [splitPaymentDialogOpen, setSplitPaymentDialogOpen] = useState(false);
  const [splitCashAmount, setSplitCashAmount] = useState('');
  const [splitCardAmount, setSplitCardAmount] = useState('');
  const [itemNotFoundDialogOpen, setItemNotFoundDialogOpen] = useState(false);
  const [scannedBarcode, setScannedBarcode] = useState('');
  const [registerItemDialogOpen, setRegisterItemDialogOpen] = useState(false);
  const [vatManuallyChanged, setVatManuallyChanged] = useState(false);
  const [newItem, setNewItem] = useState({
    name: '',
    barcode: '',
    price: '',
    stockQuantity: '',
    vatRate: '23.00', // Default 23% VAT
    categoryId: ''
  });
  const [selectedCartItem, setSelectedCartItem] = useState(null);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [itemToDelete, setItemToDelete] = useState(null);
  const [currentView, setCurrentView] = useState('categories'); // 'categories', 'categoryItems', 'quickSale', or 'manualSale'
  const [selectedCategory, setSelectedCategory] = useState(null);
  const [categoryItems, setCategoryItems] = useState([]);
  const [manualSaleAmount, setManualSaleAmount] = useState('');
  const [heldTransactions, setHeldTransactions] = useState([]);
  const [showHeldTransactions, setShowHeldTransactions] = useState(false);
  const [selectedHeldTransaction, setSelectedHeldTransaction] = useState(null);
  const [discountDialogOpen, setDiscountDialogOpen] = useState(false);
  const [appliedDiscount, setAppliedDiscount] = useState(null);
  const [customDiscountAmount, setCustomDiscountAmount] = useState('');
  const [outOfStockDialogOpen, setOutOfStockDialogOpen] = useState(false);
  const [outOfStockItem, setOutOfStockItem] = useState(null);
  const [editItemDialogOpen, setEditItemDialogOpen] = useState(false);
  const [itemToEdit, setItemToEdit] = useState(null);
  const [printLabelDialogOpen, setPrintLabelDialogOpen] = useState(false);
  const [itemToPrint, setItemToPrint] = useState(null);
  const [itemFormCache, setItemFormCache] = useState({}); // Cache for item registration forms by barcode
  const lastClickRef = React.useRef({});
  const { addTimeout } = useTimeoutManager();

  const { control, handleSubmit, reset, watch, formState: { errors } } = useForm({
    defaultValues: {
      itemId: '',
      quantity: 1,
      unitPrice: 0,
    },
  });

  const selectedItemId = watch('itemId');
  const quickSalePrices = [0.05, 0.10, 0.20, 0.50, 1, 2, 3, 4, 5, 6, 7, 8, 10, 11, 13, 15, 20, 40];

  useEffect(() => {
    fetchItems();
    fetchCategories();
    fetchCompanyName();
  }, []);


  // Auto-focus barcode input on mount and keep it focused
  useEffect(() => {
    if (barcodeInputRef.current) {
      barcodeInputRef.current.focus();
    }
  }, []);

  // Refocus barcode input after modals close, cart operations, etc.
  useEffect(() => {
    if (!scannerOpen && !simpleScannerOpen && !addItemDialogOpen && !itemNotFoundDialogOpen && 
        !registerItemDialogOpen && !checkoutDialogOpen && !cashConfirmDialogOpen && !notesVatDialogOpen &&
        !splitPaymentDialogOpen && !outOfStockDialogOpen && !editItemDialogOpen && !printLabelDialogOpen) {
      // Small delay to ensure modal is fully closed
      const timer = setTimeout(() => {
        const active = document.activeElement;
        const typingElsewhere = active && active !== barcodeInputRef.current &&
          ['INPUT', 'TEXTAREA', 'SELECT'].includes(active.tagName);
        // Don't pull focus away from a box the cashier is typing in (such as item search)
        if (barcodeInputRef.current && active !== barcodeInputRef.current && !typingElsewhere) {
          barcodeInputRef.current.focus();
        }
      }, 100);
      return () => clearTimeout(timer);
    }
  }, [scannerOpen, simpleScannerOpen, addItemDialogOpen, itemNotFoundDialogOpen, 
      registerItemDialogOpen, checkoutDialogOpen, cashConfirmDialogOpen, notesVatDialogOpen,
      splitPaymentDialogOpen, outOfStockDialogOpen, editItemDialogOpen, printLabelDialogOpen]);

  // Keep barcode input focused continuously (when no modals are open)
  useEffect(() => {
    if (!scannerOpen && !simpleScannerOpen && !addItemDialogOpen && !itemNotFoundDialogOpen && 
        !registerItemDialogOpen && !checkoutDialogOpen && !cashConfirmDialogOpen && !notesVatDialogOpen &&
        !splitPaymentDialogOpen && !outOfStockDialogOpen && !editItemDialogOpen && !printLabelDialogOpen) {
      const handleFocusLoss = () => {
        // Only refocus if user clicked outside an input/button or on the document
        setTimeout(() => {
          if (barcodeInputRef.current && 
              document.activeElement !== barcodeInputRef.current && 
              document.activeElement?.tagName !== 'INPUT' && 
              document.activeElement?.tagName !== 'BUTTON' &&
              document.activeElement?.tagName !== 'SELECT' &&
              document.activeElement?.tagName !== 'TEXTAREA') {
            barcodeInputRef.current.focus();
          }
        }, 100);
      };
      
      // Listen for clicks that might steal focus
      document.addEventListener('click', handleFocusLoss);
      document.addEventListener('focusin', handleFocusLoss);
      
      return () => {
        document.removeEventListener('click', handleFocusLoss);
        document.removeEventListener('focusin', handleFocusLoss);
      };
    }
  }, [scannerOpen, simpleScannerOpen, addItemDialogOpen, itemNotFoundDialogOpen, 
      registerItemDialogOpen, checkoutDialogOpen, cashConfirmDialogOpen, notesVatDialogOpen,
      splitPaymentDialogOpen, outOfStockDialogOpen, editItemDialogOpen, printLabelDialogOpen]);




  useEffect(() => {
    if (selectedItemId) {
      const selectedItem = items.find(item => item.id === parseInt(selectedItemId));
      if (selectedItem) {
        reset({
          itemId: selectedItemId,
          quantity: 1,
          unitPrice: selectedItem.price
        });
      }
    }
  }, [selectedItemId, items, reset]);

  // Helper function to save form data to cache
  const saveFormToCache = (barcode, formData) => {
    if (barcode && barcode.trim() !== '') {
      setItemFormCache(prev => ({
        ...prev,
        [barcode]: { ...formData }
      }));
    }
  };

  // Helper function to load form data from cache
  const loadFormFromCache = (barcode) => {
    if (barcode && barcode.trim() !== '' && itemFormCache[barcode]) {
      return { ...itemFormCache[barcode] };
    }
    return null;
  };

  // Helper function to clear form cache for a specific barcode
  const clearFormCache = (barcode) => {
    if (barcode && barcode.trim() !== '') {
      setItemFormCache(prev => {
        const newCache = { ...prev };
        delete newCache[barcode];
        return newCache;
      });
    }
  };

  const fetchItems = async () => {
    try {
      const response = await itemsAPI.getAvailable();
      setItems(response.data);
    } catch (err) {
      setError('Failed to load items');
    }
  };

  const fetchCategories = async () => {
    try {
      const response = await categoriesAPI.getAll();
      // Filter categories to only show those with displayOnPos = true (or null for backward compatibility)
      const posCategories = response.data.filter(category => category.displayOnPos !== false);
      
      // Sort categories to put "Quick Sale" first, then alphabetically
      const sortedCategories = posCategories.sort((a, b) => {
        if (a.name === 'Quick Sale') return -1;
        if (b.name === 'Quick Sale') return 1;
        return a.name.localeCompare(b.name);
      });
      
      setCategories(sortedCategories);
    } catch (err) {
      console.error('Failed to load categories:', err);
      // Set empty categories if API fails - only Quick Sale will be available
      setCategories([]);
    }
  };

  const fetchCompanyName = async () => {
    try {
      const response = await companySettingsAPI.get();
      setCompanyName(response.data.companyName || "Inventory System");
      setCompanyAddress(response.data.address || '');
    } catch (error) {
      console.error('Failed to fetch company name:', error);
      // Keep default name if fetch fails
    }
  };
  
  const handlePrintLastSale = async () => {
    if (!lastSale) {
      setError('No recent sale to print');
      setTimeout(() => setError(null), 3000);
      return;
    }
    
    try {
      // Fetch latest company settings before printing
      let currentCompanySettings = { companyName: companyName, address: companyAddress };
      try {
        const response = await companySettingsAPI.get();
        const settingsData = response.data || response;
        if (settingsData) {
          currentCompanySettings = {
            companyName: settingsData.companyName || "Inventory System",
            address: settingsData.address || '',
            vatNumber: settingsData.vatNumber || '',
            phone: settingsData.phone || '',
            website: settingsData.website || '',
            eircode: settingsData.eircode || ''
          };
        }
      } catch (err) {
        console.error("Failed to fetch company settings for print:", err);
        // Use existing state if fetch fails
      }
      
      // ALWAYS use raw ESC/POS printing (bypasses print spooler - NO drawer opening)
      if (window.electron && window.electron.ipcRenderer) {
        try {
          console.log('🖨️ Printing receipt using raw ESC/POS (no drawer will open)');
          await printReceiptRaw(
            lastSale,
            currentCompanySettings.companyName,
            currentCompanySettings.address,
            null, // printerName
            null, // cashierName
            currentCompanySettings.vatNumber,
            currentCompanySettings.phone, // phone
            currentCompanySettings.website, // website
            currentCompanySettings.eircode // eircode
          );
          setSuccess('Receipt printed successfully!');
          setTimeout(() => setSuccess(null), 3000);
          return;
        } catch (rawPrintError) {
          console.error('❌ Raw ESC/POS print failed:', rawPrintError);
          setError(`Print failed: ${rawPrintError.message || 'Please check printer connection'}`);
          setTimeout(() => setError(null), 5000);
          return;
        }
      } else {
        // Not in Electron - show error
        setError('Receipt printing is only available in Electron app');
        setTimeout(() => setError(null), 5000);
      }
    } catch (error) {
      console.error('Print error:', error);
      alert('Printing failed. Please check your printer connection and allow popups for this site.');
    }
  };

  // Helper function to add or update item in cart
  const addOrUpdateCartItem = (newItem, quantity = 1) => {
    setCart(currentCart => {
      const existingItemIndex = currentCart.findIndex(cartItem => 
        cartItem.itemId === newItem.itemId || 
        (newItem.barcode && cartItem.itemBarcode === newItem.barcode && newItem.barcode !== 'N/A')
      );

      if (existingItemIndex >= 0) {
        // Update quantity of existing item (copy the line rather than changing it in place)
        const updatedCart = [...currentCart];
        const existing = updatedCart[existingItemIndex];
        const newQuantity = existing.quantity + (Number(quantity) || 1);
        updatedCart[existingItemIndex] = {
          ...existing,
          quantity: newQuantity,
          totalPrice: existing.unitPrice * newQuantity
        };
        return updatedCart;
      } else {
        // Add new item to cart at the beginning (latest first)
        return [newItem, ...currentCart];
      }
    });
  };

  // Helper function for quick sale items and manual sales (special case)
  const addOrUpdateQuickSaleItem = (price, label = 'Quick Sale') => {
    const validPrice = parseFloat(price) || 0;
    if (isNaN(validPrice) || validPrice <= 0) {
      console.error('Invalid price for quick sale item:', price);
      return;
    }
    
    setCart(currentCart => {
      const existingItemIndex = currentCart.findIndex(
        item => item.itemId === null && item.unitPrice === validPrice && item.itemName?.startsWith(label)
      );

      if (existingItemIndex >= 0) {
        // Update quantity of existing sale item
        const updatedCart = [...currentCart];
        const existingItem = updatedCart[existingItemIndex];
        const currentQuantity = existingItem?.quantity || 0;
        const currentUnitPrice = existingItem?.unitPrice || 0;
        updatedCart[existingItemIndex].quantity = currentQuantity + 1;
        updatedCart[existingItemIndex].totalPrice = currentUnitPrice * (currentQuantity + 1);
        return updatedCart;
      } else {
        // Add new sale item at the beginning (latest first)
        // Default VAT: 0% for Manual Sale, 23% for Quick Sale
        const defaultVatRate = label === 'Manual Sale' ? 0.00 : 23.00;
        const saleItem = {
          id: Date.now() + Math.random(),
          itemId: null,
          itemName: `${label} (€${validPrice.toFixed(2)})`,
          itemBarcode: 'N/A',
          quantity: 1,
          unitPrice: validPrice,
          totalPrice: validPrice,
          vatRate: defaultVatRate
        };
        return [saleItem, ...currentCart];
      }
    });
  };

  // Puts one of a looked-up item in the cart, unless that would sell more than is in stock.
  const addItemToCart = (item) => {
    if (exceedsStock(item, cart)) {
      setOutOfStockItem({ ...item, inCart: quantityInCart(cart, item.id) });
      setOutOfStockDialogOpen(true);
      return false;
    }
    addOrUpdateCartItem({
      id: Date.now() + Math.random(),
      itemId: item.id,
      itemName: item.name,
      itemBarcode: item.barcode,
      quantity: 1,
      unitPrice: item.price,
      totalPrice: item.price,
      vatRate: item.vatRate != null ? item.vatRate : 23.00 // 0 is a valid VAT rate
    });
    setSuccess(`Item "${item.name}" added to cart.`);
    addTimeout(() => setSuccess(null), 2000);
    return true;
  };

  // Puts the cursor back in the barcode box. Unless forced, it leaves alone a
  // different box the cashier has moved to (such as item search).
  const focusBarcodeInput = ({ force = false } = {}) => {
    setTimeout(() => {
      const box = barcodeInputRef.current;
      if (!box) return;
      const active = document.activeElement;
      const typingElsewhere = active && active !== box &&
        ['INPUT', 'TEXTAREA', 'SELECT'].includes(active.tagName);
      if (force || !typingElsewhere) {
        box.focus();
      }
    }, 100);
  };

  const processBarcode = async (rawBarcode) => {
    const barcode = normalizeBarcode(rawBarcode);
    if (!barcode) return;

    let item = null;
    try {
      const response = await itemsAPI.getByBarcode(barcode);
      item = response && response.data;
    } catch (err) {
      if (!isNotFoundError(err)) {
        // The backend didn't answer: say so, rather than offering to register an item that may exist.
        console.error('Barcode lookup failed:', err);
        setError(`Could not look up barcode ${barcode}. Check the backend is running, then scan again.`);
        addTimeout(() => setError(null), 5000);
        return;
      }
    }

    if (!item) {
      // Unknown barcode: offer to register it
      setScannedBarcode(barcode);
      setItemNotFoundDialogOpen(true);
      return;
    }

    setScannerOpen(false);
    setSimpleScannerOpen(false);
    addItemToCart(item);
  };

  const handleSearchSelect = (item) => {
    addItemToCart(item);
    focusBarcodeInput({ force: true }); // ready for the next scan
  };

  const handleAddItemToCart = (data) => {
    const item = items.find(i => i.id === parseInt(data.itemId));
    if (!item) {
      setError('Selected item not found.');
      addTimeout(() => setError(null), 3000);
      return;
    }

    // Check if item is out of stock
    if (item.stockQuantity <= 0) {
      setOutOfStockItem(item);
      setOutOfStockDialogOpen(true);
      setAddItemDialogOpen(false);
      return;
    }

      const newCartItem = {
      id: Date.now() + Math.random(),
        itemId: item.id,
        itemName: item.name,
        itemBarcode: item.barcode,
        quantity: data.quantity,
        unitPrice: data.unitPrice,
        totalPrice: data.unitPrice * data.quantity,
        vatRate: item.vatRate != null ? item.vatRate : 23.00 // Add VAT rate from item (0 is valid)
      };

    addOrUpdateCartItem(newCartItem, data.quantity);
    
    setAddItemDialogOpen(false);
    reset();
    setSuccess(`Added ${data.quantity} x ${item.name} to cart.`);
    setTimeout(() => setSuccess(null), 2000);
  };

  const updateCartItemQuantity = (cartItemId, change) => {
    setCart(currentCart => {
      const updatedCart = currentCart.map(item => {
        if (item.id === cartItemId) {
          const newQuantity = item.quantity + change;
          if (newQuantity > 0) {
            return { ...item, quantity: newQuantity, totalPrice: item.unitPrice * newQuantity };
          }
        }
        return item;
      }).filter(item => item.quantity > 0); // Remove if quantity drops to 0
      
      // Update selectedCartItem if it was modified
      if (selectedCartItem && selectedCartItem.id === cartItemId) {
        const updatedItem = updatedCart.find(item => item.id === cartItemId);
        if (updatedItem) {
          setSelectedCartItem(updatedItem);
        } else {
          // Item was removed, clear selection
          setSelectedCartItem(null);
        }
      }
      
      return updatedCart;
    });
  };

  const removeCartItem = (cartItemId) => {
    setCart(currentCart => currentCart.filter(item => item.id !== cartItemId));
    
    // Clear selection if the selected item was removed
    if (selectedCartItem && selectedCartItem.id === cartItemId) {
      setSelectedCartItem(null);
    }
    
    setSuccess('Item removed from cart.');
    setTimeout(() => setSuccess(null), 2000);
  };

  const calculateSubtotal = () => {
    if (!cart || cart.length === 0) return 0;
    return cart.reduce((sum, item) => {
      const price = item?.totalPrice ?? 0;
      return sum + (isNaN(price) ? 0 : price);
    }, 0);
  };

  const calculateTotalItems = () => {
    if (!cart || cart.length === 0) return 0;
    return cart.reduce((sum, item) => {
      const quantity = item?.quantity ?? 0;
      return sum + (isNaN(quantity) ? 0 : quantity);
    }, 0);
  };

  const calculateDiscountAmount = () => {
    if (!appliedDiscount) return 0;
    
    const subtotal = calculateSubtotal() || 0;
    if (subtotal <= 0) return 0;
    
    if (appliedDiscount.type === 'percentage') {
      const discount = (subtotal * (appliedDiscount.value || 0)) / 100;
      return isNaN(discount) ? 0 : discount;
    } else {
      const discount = Math.min(appliedDiscount.value || 0, subtotal);
      return isNaN(discount) ? 0 : discount;
    }
  };

  const calculateTotal = () => {
    const subtotal = calculateSubtotal() || 0;
    const discountAmount = calculateDiscountAmount() || 0;
    const total = subtotal - discountAmount;
    return isNaN(total) ? 0 : Math.max(0, total);
  };

  const handleDiscountSelect = (discount) => {
    setAppliedDiscount(discount);
    setDiscountDialogOpen(false);
  };

  const handleCustomDiscountApply = () => {
    const amount = parseFloat(customDiscountAmount);
    if (amount > 0 && amount <= calculateSubtotal()) {
      setAppliedDiscount({ type: 'fixed', value: amount });
      setCustomDiscountAmount('');
      setDiscountDialogOpen(false);
    }
  };

  const handleRemoveDiscount = () => {
    setAppliedDiscount(null);
    setCustomDiscountAmount('');
  };

  const calculateDiscountedItemPrice = (item) => {
    if (!item) return 0;
    const itemPrice = item?.totalPrice ?? 0;
    if (isNaN(itemPrice) || itemPrice <= 0) return 0;
    
    if (!appliedDiscount) return itemPrice;
    
    const subtotal = calculateSubtotal();
    if (!subtotal || subtotal <= 0) return itemPrice;
    
    const discountAmount = calculateDiscountAmount();
    const discountRatio = discountAmount / subtotal;
    
    const discountedPrice = itemPrice * (1 - discountRatio);
    return isNaN(discountedPrice) ? itemPrice : Math.max(0, discountedPrice);
  };

  const handleCheckout = () => {
    if (cart.length === 0) {
      setError('Cart is empty. Add items before checkout.');
      addTimeout(() => setError(null), 3000);
      return;
    }
    setCashAmount('');
    setSelectedNotes({});
    setCheckoutDialogOpen(true);
  };

  const handleCloseCheckoutDialog = () => {
    // Clear any pending payment timeout
    if (cashPaymentTimeoutRef.current) {
      clearTimeout(cashPaymentTimeoutRef.current);
      cashPaymentTimeoutRef.current = null;
    }
    // Reset payment state if not in progress
    if (!paymentInProgressRef.current) {
      setCashAmount('');
      setSelectedNotes({});
    }
    setCheckoutDialogOpen(false);
    setCashConfirmDialogOpen(false);
  };

  const handleNoteSelection = (noteValue) => {
    // Prevent note selection from triggering checkout if payment is in progress
    if (paymentInProgressRef.current) {
      return;
    }
    
    setSelectedNotes(prev => ({
      ...prev,
      [noteValue]: (prev[noteValue] || 0) + 1
    }));
    
    // Update cash amount
    const currentAmount = parseFloat(cashAmount || 0);
    setCashAmount((currentAmount + noteValue).toFixed(2));
  };

  const calculateChange = () => {
    const total = calculateTotal() || 0;
    const paid = parseFloat(cashAmount || 0) || 0;
    if (isNaN(paid) || isNaN(total)) {
      return 0;
    }
    // If no cash amount entered, assume exact payment (no change)
    if (paid === 0) {
      return 0;
    }
    const change = paid - total;
    return isNaN(change) ? 0 : Math.max(0, change);
  };

  const calculateChangeNotes = (changeAmount) => {
    const notes = [200, 100, 50, 20, 10, 5];
    const changeNotes = {};
    let remaining = changeAmount;

    notes.forEach(note => {
      if (remaining >= note) {
        const count = Math.floor(remaining / note);
        changeNotes[note] = count;
        remaining -= count * note;
      }
    });

    return changeNotes;
  };

  // The "Sale Notes / Complete Sale" step is only for sales with a manual sale line.
  // Scanned items and quick sales are saved as soon as the payment method is chosen.
  const cartHasManualSale = () =>
    cart.some((line) => line.itemId == null && (line.itemName || '').startsWith('Manual Sale'));

  const startPayment = (method) => {
    if (cartHasManualSale()) {
      setPendingPaymentMethod(method);
      setNotesVatDialogOpen(true);
      return;
    }
    if (method === 'CASH') {
      processCashPayment();
    } else if (method === 'CARD') {
      processCardPayment();
    } else if (method === 'SPLIT') {
      processSplitPayment();
    }
  };

  const handleConfirmCheckout = async (selectedPaymentMethod) => {
              // Prevent double-click or multiple submissions
              if (paymentInProgressRef.current || loading) {
                return;
              }
              
              if (selectedPaymentMethod === 'CASH') {
                // For cash payment, show confirmation dialog with change calculation
                const change = calculateChange();
                setChangeDue(change);
                
                // Only show dialog if there's change due
                if (change > 0) {
                  setCashConfirmDialogOpen(true);
                  
                  // Clear any existing timeout
                  if (cashPaymentTimeoutRef.current) {
                    clearTimeout(cashPaymentTimeoutRef.current);
                  }
                  
                  // Auto-close after 5 seconds
                  cashPaymentTimeoutRef.current = setTimeout(() => {
                    cashPaymentTimeoutRef.current = null;
                    setCashConfirmDialogOpen(false);
                    startPayment('CASH');
                  }, 5000);
                } else {
                  // No change due
                  startPayment('CASH');
                }
              } else if (selectedPaymentMethod === 'SPLIT') {
                // Split payment - show split payment dialog
                setSplitPaymentDialogOpen(true);
              } else {
                // Card payment
                startPayment('CARD');
              }
            };

  const processCashPayment = async () => {
    // Prevent duplicate payment processing
    if (paymentInProgressRef.current) {
      return;
    }
    
    // Clear any pending timeout
    if (cashPaymentTimeoutRef.current) {
      clearTimeout(cashPaymentTimeoutRef.current);
      cashPaymentTimeoutRef.current = null;
    }
    
    paymentInProgressRef.current = true;
    setLoading(true);
    setError(null);
    setSuccess(null);
    setCheckoutDialogOpen(false);
    setNotesVatDialogOpen(false); // Close notes/VAT dialog

    try {
      // Calculate total amount from original prices (actual price customer pays - including VAT)
      let totalAmount = 0;
      const saleItems = cart.map((item) => {
        // Get the actual price the customer pays (with discounts, including original VAT)
        const actualItemPrice = calculateDiscountedItemPrice(item);
        
        // Add to total - this is the actual price paid
        totalAmount += actualItemPrice;
        
        // For sale items, store the actual price paid and the individual item VAT rate
        // The backend will calculate VAT breakdown based on individual item VAT rate
        return {
          itemId: item.itemId,
          quantity: item.quantity,
          unitPrice: item.unitPrice,
          totalPrice: actualItemPrice, // Store actual price paid (including original VAT)
          vatRate: item.vatRate != null ? item.vatRate : 23.00 // Use individual item VAT rate (0 is valid)
        };
      });

      const saleData = {
        totalAmount: totalAmount, // Total is actual price paid (including VAT)
        subtotalAmount: calculateSubtotal(),
        discountAmount: calculateDiscountAmount(),
        discountType: appliedDiscount?.type || null,
        discountValue: appliedDiscount?.value || null,
        paymentMethod: 'CASH',
        saleItems: saleItems,
        userId: user?.id || null,
        notes: saleNotes || null, // Include notes in sale data
        selectedVatRate: null, // No longer using selectedVatRate - each item has its own VAT
        cashAmount: parseFloat(cashAmount || 0),
        changeDue: parseFloat(cashAmount || 0) > 0 ? (parseFloat(cashAmount || 0) - totalAmount) : 0
      };

      const response = await salesAPI.create(saleData);
      
      // Store the last sale for printing
      setLastSale(response.data);
      
      setCart([]);
      setCashAmount('');
      setSelectedNotes({});
      setSaleNotes(''); // Clear sale notes after sale
      setAppliedDiscount(null); // Clear discount after sale
      setSelectedCartItem(null); // Clear selected item after sale
      setCustomDiscountAmount('');
      setSuccess('Cash payment completed successfully!');
      addTimeout(() => setSuccess(null), 3000);
      // Refocus barcode input after payment
      setTimeout(() => {
        if (barcodeInputRef.current) {
          barcodeInputRef.current.focus();
        }
      }, 200);
    } catch (err) {
      console.error('Error creating sale:', err);
      console.error('Error response:', err.response?.data);
      setError(`Failed to complete sale: ${err.response?.data || err.message}`);
      setTimeout(() => setError(null), 5000);
      // Refocus barcode input even on error
      setTimeout(() => {
        if (barcodeInputRef.current) {
          barcodeInputRef.current.focus();
        }
      }, 200);
    } finally {
      setLoading(false);
      paymentInProgressRef.current = false;
    }
  };

  const processCardPayment = async () => {
    // Prevent duplicate payment processing (a double tap must not record two sales)
    if (paymentInProgressRef.current) {
      return;
    }
    paymentInProgressRef.current = true;
    setLoading(true);
    setError(null);
    setSuccess(null);
    setCheckoutDialogOpen(false);
    setNotesVatDialogOpen(false); // Close notes/VAT dialog

    try {
      // Calculate total amount from original prices (actual price customer pays - including VAT)
      let totalAmount = 0;
      const saleItems = cart.map((item) => {
        // Get the actual price the customer pays (with discounts, including original VAT)
        const actualItemPrice = calculateDiscountedItemPrice(item);
        
        // Add to total - this is the actual price paid
        totalAmount += actualItemPrice;
        
        // For sale items, store the actual price paid and the individual item VAT rate
        // The backend will calculate VAT breakdown based on individual item VAT rate
        return {
          itemId: item.itemId,
          quantity: item.quantity,
          unitPrice: item.unitPrice,
          totalPrice: actualItemPrice, // Store actual price paid (including original VAT)
          vatRate: item.vatRate != null ? item.vatRate : 23.00 // Use individual item VAT rate (0 is valid)
        };
      });

      const saleData = {
        totalAmount: totalAmount, // Total is actual price paid (including VAT)
        subtotalAmount: calculateSubtotal(),
        discountAmount: calculateDiscountAmount(),
        discountType: appliedDiscount?.type || null,
        discountValue: appliedDiscount?.value || null,
        paymentMethod: 'CARD',
        saleItems: saleItems,
        userId: user?.id || null,
        notes: saleNotes || null, // Include notes in sale data
        selectedVatRate: null, // No longer using selectedVatRate - each item has its own VAT
      };

      const response = await salesAPI.create(saleData);
      
      // Store the last sale for printing
      setLastSale(response.data);
      
      setCart([]);
      setSaleNotes(''); // Clear sale notes after sale
      setAppliedDiscount(null); // Clear discount after sale
      setCustomDiscountAmount('');
      setSelectedCartItem(null); // Clear selected item after sale
      setSuccess('Card payment completed successfully!');
      addTimeout(() => setSuccess(null), 3000);
      // Refocus barcode input after payment
      setTimeout(() => {
        if (barcodeInputRef.current) {
          barcodeInputRef.current.focus();
        }
      }, 200);
    } catch (err) {
      console.error('Error creating sale:', err);
      console.error('Error response:', err.response?.data);
      setError(`Failed to complete sale: ${err.response?.data || err.message}`);
      setTimeout(() => setError(null), 5000);
      // Refocus barcode input even on error
      setTimeout(() => {
        if (barcodeInputRef.current) {
          barcodeInputRef.current.focus();
        }
      }, 200);
    } finally {
      setLoading(false);
      paymentInProgressRef.current = false;
    }
  };

  const processSplitPayment = async () => {
    // Prevent duplicate payment processing
    if (paymentInProgressRef.current) {
      return;
    }
    
    paymentInProgressRef.current = true;
    setLoading(true);
    setError(null);
    setSuccess(null);
    setCheckoutDialogOpen(false);
    setSplitPaymentDialogOpen(false);
    setNotesVatDialogOpen(false);

    try {
      const totalAmount = calculateTotal() || 0;
      if (isNaN(totalAmount) || totalAmount <= 0) {
        throw new Error('Invalid total amount. Please ensure cart has valid items.');
      }
      
      const cashAmountValue = parseFloat(splitCashAmount || 0) || 0;
      const cardAmountValue = parseFloat(splitCardAmount || 0) || 0;
      
      if (isNaN(cashAmountValue) || isNaN(cardAmountValue)) {
        throw new Error('Invalid payment amounts. Please enter valid numbers.');
      }
      
      const splitTotal = cashAmountValue + cardAmountValue;

      // Validate split amounts
      if (cashAmountValue < 0 || cardAmountValue < 0) {
        throw new Error('Payment amounts cannot be negative');
      }

      if (Math.abs(splitTotal - totalAmount) > 0.01) {
        throw new Error(`Split payment amounts (€${splitTotal.toFixed(2)}) must equal total amount (€${totalAmount.toFixed(2)})`);
      }

      if (cashAmountValue === 0 && cardAmountValue === 0) {
        throw new Error('At least one payment method must have an amount greater than 0');
      }

      // Calculate total amount from original prices (actual price customer pays - including VAT)
      let calculatedTotalAmount = 0;
      const saleItems = cart.map((item) => {
        // Get the actual price the customer pays (with discounts, including original VAT)
        const actualItemPrice = calculateDiscountedItemPrice(item);
        
        // Add to total - this is the actual price paid
        calculatedTotalAmount += actualItemPrice;
        
        // For sale items, store the actual price paid and the individual item VAT rate
        // The backend will calculate VAT breakdown based on individual item VAT rate
        return {
          itemId: item.itemId,
          quantity: item.quantity,
          unitPrice: item.unitPrice,
          totalPrice: actualItemPrice, // Store actual price paid (including original VAT)
          vatRate: item.vatRate != null ? item.vatRate : 23.00 // Use individual item VAT rate (0 is valid)
        };
      });

      // Build payment splits array
      const paymentSplits = [];
      if (cashAmountValue > 0) {
        paymentSplits.push({
          paymentMethod: 'CASH',
          amount: cashAmountValue
        });
      }
      if (cardAmountValue > 0) {
        paymentSplits.push({
          paymentMethod: 'CARD',
          amount: cardAmountValue
        });
      }

      const saleData = {
        totalAmount: calculatedTotalAmount, // Total is actual price paid (including VAT)
        subtotalAmount: calculateSubtotal(),
        discountAmount: calculateDiscountAmount(),
        discountType: appliedDiscount?.type || null,
        discountValue: appliedDiscount?.value || null,
        paymentMethod: 'SPLIT',
        paymentSplits: paymentSplits,
        saleItems: saleItems,
        userId: user?.id || null,
        notes: saleNotes || null, // Include notes in sale data
        selectedVatRate: null, // No longer using selectedVatRate - each item has its own VAT
      };

      const response = await salesAPI.create(saleData);
      
      // Store the last sale for printing
      setLastSale(response.data);
      
      setCart([]);
      setSplitCashAmount('');
      setSplitCardAmount('');
      setSelectedNotes({});
      setSaleNotes(''); // Clear sale notes after sale
      setAppliedDiscount(null); // Clear discount after sale
      setSelectedCartItem(null); // Clear selected item after sale
      setCustomDiscountAmount('');
      setSuccess('Split payment completed successfully!');
      addTimeout(() => setSuccess(null), 3000);
      // Refocus barcode input after payment
      setTimeout(() => {
        if (barcodeInputRef.current) {
          barcodeInputRef.current.focus();
        }
      }, 200);
    } catch (err) {
      console.error('Error creating sale:', err);
      console.error('Error response:', err.response?.data);
      setError(`Failed to complete sale: ${err.response?.data || err.message}`);
      setTimeout(() => setError(null), 5000);
      // Refocus barcode input even on error
      setTimeout(() => {
        if (barcodeInputRef.current) {
          barcodeInputRef.current.focus();
        }
      }, 200);
    } finally {
      setLoading(false);
      paymentInProgressRef.current = false;
    }
  };

  const handleQuickPriceSale = (price, e) => {
    // Use the same logic as plus button
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    
    addOrUpdateQuickSaleItem(price);
    setSuccess(`Quick sale of €${price.toFixed(2)} added to cart.`);
    setTimeout(() => setSuccess(null), 2000);
  };

  const handleManualSale = () => {
    const amount = parseFloat(manualSaleAmount);
    if (isNaN(amount) || amount <= 0) {
      setError('Please enter a valid amount greater than 0.');
      addTimeout(() => setError(null), 3000);
      return;
    }
    
    addOrUpdateQuickSaleItem(amount, 'Manual Sale');
    setSuccess(`Manual sale of €${amount.toFixed(2)} added to cart.`);
    setTimeout(() => setSuccess(null), 2000);
    setManualSaleAmount('');
  };

  const handleCustomQuickPrice = () => {
    const price = parseFloat(quickPrice);
    if (!isNaN(price) && price > 0) {
      handleQuickPriceSale(price);
      setQuickPrice('');
    } else {
      setError('Please enter a valid price for quick sale.');
      addTimeout(() => setError(null), 3000);
    }
  };

  const handleCategoryClick = async (category) => {
    if (category.name === 'Quick Sale') {
      setCurrentView('quickSale');
    } else if (category.name === 'Manual Sales') {
      setCurrentView('manualSale');
    } else {
      try {
        setLoading(true);
        const response = await itemsAPI.getItemsByCategory(category.id);
        setCategoryItems(response.data);
        setSelectedCategory(category);
        setCurrentView('categoryItems');
      } catch (err) {
        console.error('Failed to load category items:', err);
        setError('Failed to load category items. Please try again.');
        addTimeout(() => setError(null), 3000);
      } finally {
        setLoading(false);
      }
    }
  };

  const handleBackToCategories = () => {
    setCurrentView('categories');
    setSelectedCategory(null);
    setCategoryItems([]);
  };

  const handleCategoryItemClick = (item) => {
    // Debounce: prevent duplicate clicks within 500ms
    const clickKey = `item_${item.id}`;
    const now = Date.now();
    if (lastClickRef.current[clickKey] && now - lastClickRef.current[clickKey] < 500) {
      return; // Ignore this click
    }
    lastClickRef.current[clickKey] = now;

    // Check if item is out of stock
    if (item.stockQuantity <= 0) {
      setOutOfStockItem(item);
      setOutOfStockDialogOpen(true);
      return;
    }

    const cartItem = {
      id: Date.now() + Math.random(),
      itemId: item.id,
      itemName: item.name,
      itemBarcode: item.barcode || 'N/A',
      quantity: 1,
      unitPrice: parseFloat(item.price),
      totalPrice: parseFloat(item.price),
      vatRate: item.vatRate != null ? item.vatRate : 23.00 // Add VAT rate from item (0 is valid)
    };

    addOrUpdateCartItem(cartItem);
    setSuccess(`${item.name} added to cart.`);
    setTimeout(() => setSuccess(null), 2000);
  };

  const handleCartItemClick = (item) => {
    setSelectedCartItem(item);
    setSuccess(`Selected: ${item.itemName}`);
    setTimeout(() => setSuccess(null), 2000);
  };

  const handleIncrementSelectedItem = (e) => {
    e.preventDefault();
    e.stopPropagation();
    
    if (!selectedCartItem) {
      setError('Please select an item from the cart first.');
      addTimeout(() => setError(null), 3000);
      return;
    }
    
    updateCartItemQuantity(selectedCartItem.id, 1);
    setSuccess(`Increased quantity for ${selectedCartItem.itemName}`);
    setTimeout(() => setSuccess(null), 2000);
  };

  const handleDecrementSelectedItem = (e) => {
    e.preventDefault();
    e.stopPropagation();
    
    if (!selectedCartItem) {
      setError('Please select an item from the cart first.');
      addTimeout(() => setError(null), 3000);
      return;
    }
    
    // If quantity is 1, show confirmation dialog
    if (selectedCartItem.quantity === 1) {
      setItemToDelete(selectedCartItem);
      setDeleteConfirmOpen(true);
    } else {
      updateCartItemQuantity(selectedCartItem.id, -1);
      setSuccess(`Decreased quantity for ${selectedCartItem.itemName}`);
      setTimeout(() => setSuccess(null), 2000);
    }
  };

  const handleEditSelectedItem = async () => {
    if (!selectedCartItem) {
      setError('Please select an item from the cart first.');
      addTimeout(() => setError(null), 3000);
      return;
    }
    
    // Check if this is a manual sale (no itemId) - these don't exist in the database
    if (selectedCartItem.itemId === null) {
      // For manual sales, use cart item data directly
      const itemToEditData = {
        ...selectedCartItem,
        stockQuantity: selectedCartItem.quantity, // Use cart quantity as stock (not editable for manual sales)
        cartQuantity: selectedCartItem.quantity, // Cart quantity
        isManualSale: true // Flag to indicate this is a manual sale
      };
      
      setItemToEdit(itemToEditData);
      setEditItemDialogOpen(true);
      return;
    }
    
    // Fetch the full item data from database to get actual stock quantity and category
    try {
      setLoading(true);
      const response = await itemsAPI.getById(selectedCartItem.itemId);
      const fullItemData = response.data || response;
      
      // Merge cart item data with database item data
      // Store both cart quantity and DB stock quantity
      const itemToEditData = {
        ...selectedCartItem,
        stockQuantity: fullItemData.stockQuantity, // DB stock quantity (editable - this updates DB)
        cartQuantity: selectedCartItem.quantity, // Cart quantity (for reference only - not editable)
        dbStockQuantity: fullItemData.stockQuantity, // DB stock quantity (same as stockQuantity, for display)
        categoryId: fullItemData.categoryId, // Use actual DB category
        generalExpiryDate: fullItemData.generalExpiryDate,
        batchId: fullItemData.batchId,
        description: fullItemData.description,
        vatRate: fullItemData.vatRate,
        isManualSale: false
      };
      
      setItemToEdit(itemToEditData);
      setEditItemDialogOpen(true);
    } catch (error) {
      console.error('Error fetching item details:', error);
      setError('Failed to load item details. Please try again.');
      addTimeout(() => setError(null), 3000);
    } finally {
      setLoading(false);
    }
  };


  const handleItemDiscountChange = (itemId, discountValue) => {
    const discountAmount = parseFloat(discountValue) || 0;
    
    setCart(prevCart => 
      prevCart.map(item => {
        if (item.id === itemId) {
          const originalPrice = item.originalPrice || item.unitPrice;
          const newUnitPrice = Math.max(0, originalPrice - discountAmount);
          const newTotalPrice = newUnitPrice * item.quantity;
          
          return {
            ...item,
            unitPrice: newUnitPrice,
            totalPrice: newTotalPrice,
            originalPrice: originalPrice,
            discountAmount: discountAmount,
            discountApplied: discountAmount > 0
          };
        }
        return item;
      })
    );
  };

  const handleItemVatChange = (itemId, vatRate) => {
    setCart(prevCart => 
      prevCart.map(item => {
        if (item.id === itemId) {
          return {
            ...item,
            vatRate: parseFloat(vatRate)
          };
        }
        return item;
      })
    );
  };

  const handleManualSalePriceChange = (itemId, newPrice) => {
    const priceValue = parseFloat(newPrice) || 0;
    if (isNaN(priceValue) || priceValue < 0) {
      return; // Invalid price, don't update
    }
    
    setCart(prevCart => 
      prevCart.map(item => {
        if (item.id === itemId && item.itemId === null) { // Only for manual sales
          const updatedItem = {
            ...item,
            unitPrice: priceValue,
            totalPrice: priceValue * item.quantity
          };
          return updatedItem;
        }
        return item;
      })
    );
  };

  const handleSaveEditedItem = async (formData) => {
    if (!itemToEdit) return;

    setLoading(true);
    try {
      // Check if this is a manual sale (no database item)
      if (itemToEdit.isManualSale || itemToEdit.itemId === null) {
        // For manual sales, just update the cart item - no database update needed
        const updatedCart = cart.map(item => {
          if (item.id === itemToEdit.id) {
            const originalCartQuantity = item.quantity;
            const updatedItem = {
              ...item,
              itemName: formData.name || item.itemName,
              unitPrice: parseFloat(formData.price),
              quantity: originalCartQuantity, // Keep cart quantity unchanged
              totalPrice: parseFloat(formData.price) * originalCartQuantity,
              itemBarcode: formData.barcode || item.itemBarcode || 'N/A',
              vatRate: parseFloat(formData.vatRate) || item.vatRate || 0.00
            };
            return updatedItem;
          }
          return item;
        });

        setCart(updatedCart);
        setEditItemDialogOpen(false);
        setSuccess(`Updated ${formData.name || itemToEdit.itemName} in cart.`);
        addTimeout(() => setSuccess(null), 3000);
        setItemToEdit(null);
        setLoading(false);
        return;
      }

      // For regular items, update the database
      // Prepare item data for database update
      // IMPORTANT: Update stockQuantity in database (this is the DB stock, not cart quantity)
      const itemData = {
        name: formData.name,
        barcode: formData.barcode,
        price: parseFloat(formData.price),
        stockQuantity: parseInt(formData.stockQuantity) || itemToEdit.stockQuantity, // Update DB stock quantity
        vatRate: parseFloat(formData.vatRate),
        categoryId: formData.categoryId || null,
        description: formData.description || '',
        batchId: formData.batchId || '',
        generalExpiryDate: formData.generalExpiryDate || null
      };

      // Update the item in the database (including stock quantity)
      await itemsAPI.update(itemToEdit.itemId, itemData);

      // Update the item in the cart
      // IMPORTANT: Keep cart quantity unchanged - it's independent of DB stock
      const updatedCart = cart.map(item => {
        if (item.id === itemToEdit.id) {
          // Keep original cart quantity - do NOT change it
          const originalCartQuantity = item.quantity;
          const updatedItem = {
            ...item,
            itemName: formData.name || item.itemName,
            unitPrice: parseFloat(formData.price),
            quantity: originalCartQuantity, // Keep cart quantity unchanged
            totalPrice: parseFloat(formData.price) * originalCartQuantity,
            itemBarcode: formData.barcode || item.itemBarcode,
            description: formData.description || item.description,
            categoryId: formData.categoryId || item.categoryId,
            vatRate: parseFloat(formData.vatRate) || item.vatRate,
            batchId: formData.batchId || item.batchId,
            generalExpiryDate: formData.generalExpiryDate || item.generalExpiryDate
          };
          return updatedItem;
        }
        return item;
      });

      setCart(updatedCart);
      setEditItemDialogOpen(false);
      setSuccess(`Updated ${formData.name || itemToEdit.itemName} in database (DB stock: ${parseInt(formData.stockQuantity)}). Cart quantity unchanged (${itemToEdit.cartQuantity || itemToEdit.quantity}).`);
    addTimeout(() => setSuccess(null), 3000);
      
      // Show print label dialog
      setItemToPrint({
        name: formData.name,
        barcode: formData.barcode,
        price: parseFloat(formData.price)
      });
      setPrintLabelDialogOpen(true);
      setItemToEdit(null);
    } catch (err) {
      console.error('Failed to update item:', err);
      setError('Failed to update item. Please try again.');
      addTimeout(() => setError(null), 3000);
    } finally {
      setLoading(false);
    }
  };

  const handlePrintItemLabel = async () => {
    if (!itemToPrint) return;
    
    // Generate barcode SVG
    let barcodeDataURL = '';
    if (itemToPrint.barcode) {
      try {
        const canvas = document.createElement('canvas');
        JsBarcode(canvas, itemToPrint.barcode, {
          format: 'CODE128',
          width: 1,
          height: 40,
          displayValue: false,
          margin: 0
        });
        barcodeDataURL = canvas.toDataURL('image/png');
      } catch (error) {
        console.error('Error generating barcode:', error);
      }
    }
    
    const labelHTML = `
      <!DOCTYPE html>
      <html>
      <head>
        <title>Item Label - ${itemToPrint.name}</title>
        <meta charset="UTF-8">
        <style>
          * {
            box-sizing: border-box;
            margin: 0;
            padding: 0;
          }
          
          @media print {
            @page { 
              size: 2in 4in;
              margin: 0;
            }
            body {
              margin: 0;
              padding: 0;
            }
          }
          
          body {
            font-family: 'Arial', sans-serif;
            margin: 0;
            padding: 2px;
            font-weight: bold;
          }
          
          .label-container {
            text-align: center;
            width: 100%;
            padding: 0;
          }
          
          .item-name {
            font-size: 22px;
            font-weight: bold;
            margin-bottom: 3px;
            word-wrap: break-word;
            line-height: 1.2;
          }
          
          .barcode-price-row {
            display: flex;
            justify-content: space-between;
            align-items: center;
            margin: 2px 0;
            gap: 5px;
          }
          
          .barcode-container {
            flex: 1;
            display: flex;
            justify-content: center;
            align-items: center;
          }
          
          .barcode-image {
            max-width: 100%;
            height: auto;
            max-height: 35px;
          }
          
          .item-price {
            font-size: 24px;
            font-weight: bold;
            color: #000;
            white-space: nowrap;
          }
          
          .price-symbol {
            font-size: 18px;
            font-weight: bold;
          }
        </style>
      </head>
      <body>
        <div class="label-container">
          <div class="item-name">${itemToPrint.name}</div>
          <div class="barcode-price-row">
            ${barcodeDataURL ? `
              <div class="barcode-container">
                <img src="${barcodeDataURL}" alt="Barcode" class="barcode-image" />
              </div>
            ` : '<div></div>'}
            <div class="item-price">
              <span class="price-symbol">€</span>${itemToPrint.price.toFixed(2)}
            </div>
          </div>
        </div>
      </body>
      </html>
    `;
    
    // Use silent printing (no dialog) via directPrint
    try {
      await directPrint(labelHTML, `Item Label - ${itemToPrint.name}`);
      setPrintLabelDialogOpen(false);
      setItemToPrint(null);
    } catch (error) {
      console.error('Error printing label:', error);
      setError('Failed to print label');
      setTimeout(() => setError(null), 3000);
    }
  };

  const handleConfirmDelete = () => {
    if (itemToDelete) {
      removeCartItem(itemToDelete.id);
      setSuccess(`Removed ${itemToDelete.itemName} from cart.`);
      setTimeout(() => setSuccess(null), 2000);
    }
    setDeleteConfirmOpen(false);
    setItemToDelete(null);
  };

  const handleCancelDelete = () => {
    setDeleteConfirmOpen(false);
    setItemToDelete(null);
  };

  const handleHoldTransaction = () => {
    if (cart.length === 0) {
      setError('Cart is empty. Nothing to hold.');
      addTimeout(() => setError(null), 3000);
      return;
    }

    const heldTransaction = {
      id: Date.now(),
      items: [...cart],
      total: calculateTotal(),
      subtotal: calculateSubtotal(),
      discountAmount: calculateDiscountAmount(),
      discountType: appliedDiscount?.type || null,
      discountValue: appliedDiscount?.value || null,
      timestamp: new Date().toLocaleString(),
      customerName: 'Walk-in Customer'
    };

    setHeldTransactions(prev => [...prev, heldTransaction]);
    setCart([]);
    setSelectedCartItem(null); // Clear selected item when holding transaction
    setSuccess('Transaction held successfully!');
    addTimeout(() => setSuccess(null), 3000);
    // Refocus barcode input after holding transaction
    setTimeout(() => {
      if (barcodeInputRef.current) {
        barcodeInputRef.current.focus();
      }
    }, 200);
  };

  const handleLoadHeldTransaction = (heldTransaction) => {
    setCart(heldTransaction.items);
    // Restore discount if it was applied to the held transaction
    if (heldTransaction.discountType && heldTransaction.discountValue) {
      setAppliedDiscount({
        type: heldTransaction.discountType,
        value: heldTransaction.discountValue
      });
    } else {
      setAppliedDiscount(null);
    }
    setCustomDiscountAmount(''); // Clear custom discount amount
    setShowHeldTransactions(false);
    setSuccess('Held transaction loaded!');
    addTimeout(() => setSuccess(null), 3000);
  };

  const handleDeleteHeldTransaction = (transactionId) => {
    setHeldTransactions(prev => prev.filter(t => t.id !== transactionId));
    setSuccess('Held transaction deleted!');
    addTimeout(() => setSuccess(null), 3000);
  };

  const handleCheckoutHeldTransaction = (heldTransaction) => {
    setSelectedHeldTransaction(heldTransaction);
    setCart(heldTransaction.items);
    setShowHeldTransactions(false);
    setCheckoutDialogOpen(true);
  };

  return (
    <div 
      className="sales-page-container" 
      style={{ 
        backgroundColor: '#000000', 
        margin: 0, 
        padding: 0, 
        width: '100vw', 
        height: '100vh', 
        maxWidth: '100vw',
        maxHeight: '100vh',
        overflow: 'hidden', 
        position: 'fixed',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        display: 'flex',
        flexDirection: 'column'
      }}
    >
      <style>{`
        /* Reset body and html for full screen */
        html, body {
          margin: 0 !important;
          padding: 0 !important;
          width: 100% !important;
          height: 100% !important;
          overflow: hidden !important;
        }
        
        #root {
          margin: 0 !important;
          padding: 0 !important;
          width: 100vw !important;
          height: 100vh !important;
          overflow: hidden !important;
        }
        
        .sales-page-container {
          font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif;
          width: 100vw !important;
          height: 100vh !important;
          max-width: 100vw !important;
          max-height: 100vh !important;
          position: fixed !important;
          top: 0 !important;
          left: 0 !important;
          right: 0 !important;
          bottom: 0 !important;
          margin: 0 !important;
          padding: 0 !important;
          box-sizing: border-box !important;
          display: flex !important;
          flex-direction: column !important;
          overflow: hidden !important;
          z-index: 1;
        }
        
        /* Enable scrolling for all child containers when zoomed */
        .sales-page-container > * {
          min-width: 0;
          box-sizing: border-box;
        }
        
        /* Make tables and cards scrollable when content overflows */
        .sales-page-container .table-responsive,
        .sales-page-container .table {
          overflow-x: auto;
          overflow-y: visible;
        }
        
        /* Ensure containers don't prevent scrolling */
        .sales-page-container .container-fluid,
        .sales-page-container .row {
          min-width: 0;
          overflow: visible;
        }
        
        .sales-header {
          box-shadow: 0 2px 4px rgba(0,0,0,0.1);
          flex-shrink: 0;
          position: relative;
        }
        .table th {
          background-color: #2a2a2a !important;
          border-bottom: 2px solid #333333;
          font-weight: 600;
          color: #ffffff !important;
        }
        .btn-outline-primary {
          border-color: #ffffff;
          color: #ffffff;
          background-color: transparent;
        }
        .btn-outline-primary:hover {
          background: #3a3a3a;
          border-color: #ffffff;
          color: #ffffff;
        }
        .numeric-keypad .btn {
          min-height: 40px;
          font-size: 1.1rem;
          transition: all 0.2s ease;
        }
        .numeric-keypad .btn:hover {
          transform: scale(1.05);
          box-shadow: 0 2px 4px rgba(0,0,0,0.1);
        }
        .category-btn {
          min-height: 35px;
          font-size: 0.85rem;
          transition: all 0.2s ease;
        }
        .category-btn:hover {
          transform: translateY(-2px);
          box-shadow: 0 4px 8px rgba(0,0,0,0.1);
        }
        .quick-sale-btn {
          min-height: 40px;
          font-size: 0.9rem;
        }
        .cart-item-selected {
          background-color: #3a3a3a !important;
          border-left: 5px solid #ffffff !important;
          box-shadow: 0 3px 6px rgba(255, 255, 255, 0.2) !important;
          font-weight: bold !important;
        }
        .cart-item-row:hover {
          background-color: #3a3a3a !important;
        }
        .cart-item-row:hover.cart-item-selected {
          background-color: #4a4a4a !important;
          box-shadow: 0 4px 8px rgba(255, 255, 255, 0.3) !important;
        }
        
        /* 3D Button Effect - Similar to Dashboard stats-card */
        .btn-3d {
          position: relative;
          overflow: hidden;
          box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.3), 0 2px 4px -1px rgba(0, 0, 0, 0.2);
          transition: all 0.3s ease;
          border: 1px solid #333333 !important;
        }
        
        .btn-3d::before {
          content: '';
          position: absolute;
          top: 0;
          left: 0;
          right: 0;
          height: 4px;
          background: linear-gradient(90deg, #4a4a4a 0%, #3a3a3a 100%);
          z-index: 1;
        }
        
        .btn-3d:hover {
          transform: translateY(-4px);
          box-shadow: 0 8px 16px rgba(255, 255, 255, 0.15), 0 4px 8px rgba(0, 0, 0, 0.3);
          border-color: #4a4a4a !important;
        }
        
        .btn-3d:hover::before {
          background: linear-gradient(90deg, #5a5a5a 0%, #4a4a4a 100%);
        }
        
        .btn-3d:active {
          transform: translateY(-2px);
          box-shadow: 0 4px 8px rgba(255, 255, 255, 0.1), 0 2px 4px rgba(0, 0, 0, 0.2);
        }
        
        .btn-3d:disabled {
          transform: none;
          box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.3), 0 2px 4px -1px rgba(0, 0, 0, 0.2);
          opacity: 0.5;
        }
      `}</style>
      {/* Compact Header */}
      <div className="text-white py-2 px-3" style={{ 
        minHeight: '75px', 
        height: 'auto',
        flexShrink: 0,
        margin: 0, 
        padding: '0.5rem 1rem', 
        backgroundColor: '#1a1a1a', 
        borderBottom: '1px solid #2a2a2a',
        width: '100%',
        boxSizing: 'border-box'
      }}>
        <div className="d-flex align-items-center justify-content-between w-100">
        <div className="d-flex align-items-center">
            <button
              onClick={() => navigate('/')}
              className="btn btn-3d fw-bold text-white d-flex align-items-center"
              style={{ 
                fontSize: '1.2rem',
                padding: '0.75rem 1.25rem',
                fontWeight: '500',
                background: '#3a3a3a',
                color: 'white',
                border: 'none'
              }}
              title="Go to Dashboard"
            >
              <i className="bi bi-house me-2" style={{ fontSize: '1rem' }}></i>
              {companyName}
            </button>
          </div>
          <div className="d-flex align-items-center gap-2">
            <div className="d-flex align-items-center gap-2">
              <Button 
                className="btn-3d"
                onClick={() => setShowHeldTransactions(!showHeldTransactions)}
                style={{ fontSize: '1.1rem', padding: '0.6rem 1rem', backgroundColor: '#3a3a3a', color: '#ffffff' }}
                title="Hold Transactions"
              >
                <i className="bi bi-pause-circle me-1"></i>
                Hold ({heldTransactions.length})
              </Button>
              <Button
                className="btn-3d d-flex align-items-center justify-content-center"
                onClick={() => navigate('/company')}
                style={{ 
                  width: '55px', 
                  height: '55px', 
                  padding: '0',
                  backgroundColor: '#3a3a3a', 
                  color: '#ffffff'
                }}
                title="Settings"
              >
                <i className="bi bi-gear" style={{ fontSize: '1.5rem' }}></i>
              </Button>
              <Button
                className="btn-3d d-flex align-items-center justify-content-center"
                onClick={() => {
                  // Check if running in Electron
                  if (window && window.require) {
                    try {
                      const { ipcRenderer } = window.require('electron');
                      ipcRenderer.send('app-minimize');
                    } catch (error) {
                      console.error('Error minimizing app:', error);
                    }
                  } else if (window.electron && window.electron.ipcRenderer) {
                    window.electron.ipcRenderer.send('app-minimize');
                  }
                }}
                style={{ 
                  width: '55px', 
                  height: '55px', 
                  padding: '0',
                  backgroundColor: '#3a3a3a', 
                  color: '#ffffff'
                }}
                title="Minimize Application"
              >
                <i className="bi bi-dash-lg" style={{ fontSize: '1.5rem' }}></i>
              </Button>
              <Button
                className="btn-3d d-flex align-items-center justify-content-center"
                onClick={() => {
                  // Check if running in Electron
                  if (window && window.require) {
                    try {
                      const { ipcRenderer } = window.require('electron');
                      ipcRenderer.send('toggle-fullscreen');
                    } catch (error) {
                      console.error('Error toggling fullscreen:', error);
                    }
                  } else if (window.electron && window.electron.ipcRenderer) {
                    window.electron.ipcRenderer.send('toggle-fullscreen');
                  }
                }}
                style={{ 
                  width: '55px', 
                  height: '55px', 
                  padding: '0',
                  backgroundColor: '#3a3a3a', 
                  color: '#ffffff'
                }}
                title="Toggle Fullscreen"
              >
                <i className="bi bi-fullscreen" style={{ fontSize: '1.5rem' }}></i>
              </Button>
              <Button
                className="btn-3d d-flex align-items-center justify-content-center"
                onClick={() => {
                  // Check if running in Electron
                  if (window && window.require) {
                    try {
                      const { ipcRenderer } = window.require('electron');
                      ipcRenderer.send('app-closing');
                    } catch (error) {
                      console.error('Error closing app:', error);
                    }
                  } else {
                    // If not in Electron, just logout
                    logout();
                    navigate('/login');
                  }
                }}
                style={{ 
                  width: '55px', 
                  height: '55px', 
                  padding: '0',
                  backgroundColor: '#3a3a3a', 
                  color: '#ffffff'
                }}
                title="Close Application"
              >
                <i className="bi bi-power" style={{ fontSize: '1.5rem' }}></i>
              </Button>
            </div>
          </div>
        </div>
      </div>

      {/* Success and Error Messages - Fixed Position */}
      {success && (
        <Alert 
          onClose={() => setSuccess(null)} 
          dismissible
          style={{
            position: 'fixed',
            top: '20px',
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 9999,
            minWidth: '400px',
            maxWidth: '600px',
            boxShadow: '0 4px 12px rgba(0,0,0,0.15)',
            backgroundColor: '#3a3a3a',
            border: '1px solid #ffffff',
            color: '#ffffff'
          }}
        >
          <i className="bi bi-check-circle me-2"></i>
          {success}
        </Alert>
      )}
      {error && (
        <Alert 
          onClose={() => setError(null)} 
          dismissible
          style={{
            position: 'fixed',
            top: '20px',
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 9999,
            minWidth: '400px',
            maxWidth: '600px',
            boxShadow: '0 4px 12px rgba(0,0,0,0.15)',
            backgroundColor: '#3a3a3a',
            border: '1px solid #ffffff',
            color: '#ffffff'
          }}
        >
          <i className="bi bi-exclamation-triangle me-2"></i>
          {error}
        </Alert>
      )}

      {/* Main Content - Two Column Layout */}
      <div className="d-flex" style={{ 
        margin: 0, 
        padding: '0.3rem', 
        gap: '0.4rem', 
        flex: '1 1 auto',
        minHeight: 0,
        maxHeight: 'calc(100vh - 75px)',
        overflow: 'hidden',
        width: '100%',
        height: 'calc(100vh - 75px)',
        boxSizing: 'border-box'
      }}>
          {/* Left Panel - Items Grid (70%) */}
        <div className="d-flex flex-column" style={{ 
          width: '70%', 
          flex: '0 0 70%',
          padding: 0, 
          backgroundColor: '#2a2a2a', 
          borderRadius: '8px', 
          overflow: 'hidden', 
          color: '#ffffff', 
          border: '1px solid #333333',
          minHeight: 0,
          height: '100%'
        }}>
          {showHeldTransactions ? (
            /* Held Transactions View */
            <div className="bg-dark" style={{ height: '100%', overflowY: 'auto', padding: '1rem', backgroundColor: '#2a2a2a', color: '#ffffff' }}>
              <div className="d-flex justify-content-between align-items-center mb-3">
                <h4 className="mb-0">Held Transactions ({heldTransactions.length})</h4>
                <Button onClick={() => setShowHeldTransactions(false)} style={{ backgroundColor: '#3a3a3a', border: '1px solid #ffffff', color: '#ffffff' }}>
                  <i className="bi bi-x-circle me-1"></i>
                  Back to Sales
                </Button>
              </div>
              
              {heldTransactions.length === 0 ? (
                <div className="text-center py-5">
                  <i className="bi bi-pause-circle fs-1" style={{ color: '#aaaaaa' }}></i>
                  <h5 className="mt-3" style={{ color: '#aaaaaa' }}>No Held Transactions</h5>
                  <p style={{ color: '#aaaaaa' }}>Transactions you hold will appear here</p>
                </div>
              ) : (
                <div className="row g-3">
                  {heldTransactions.map((transaction) => (
                    <div key={transaction.id} className="col-md-6 col-lg-4">
                      <div className="card h-100" style={{ backgroundColor: '#2a2a2a', border: '1px solid #333333', color: '#ffffff' }}>
                        <div className="card-header d-flex justify-content-between align-items-center" style={{ backgroundColor: '#2a2a2a', borderBottom: '1px solid #333333', color: '#ffffff' }}>
                          <small style={{ color: '#aaaaaa' }}>{transaction.timestamp}</small>
                          <Button 
                            size="sm" 
                            onClick={() => handleDeleteHeldTransaction(transaction.id)}
                            title="Delete Transaction"
                            style={{ backgroundColor: '#3a3a3a', border: '1px solid #ffffff', color: '#ffffff' }}
                          >
                            <i className="bi bi-trash"></i>
                          </Button>
                        </div>
                        <div className="card-body" style={{ backgroundColor: '#2a2a2a', color: '#ffffff' }}>
                          <h6 className="card-title" style={{ color: '#ffffff' }}>{transaction.customerName}</h6>
                          <p className="card-text" style={{ color: '#ffffff' }}>
                            <strong>{transaction.items.length}</strong> items
                          </p>
                          <div className="mb-2">
                            {transaction.items.slice(0, 2).map((item, index) => (
                              <div key={index} className="small" style={{ color: '#aaaaaa' }}>
                                {item.itemName} x{item.quantity}
                              </div>
                            ))}
                            {transaction.items.length > 2 && (
                              <div className="small" style={{ color: '#aaaaaa' }}>
                                +{transaction.items.length - 2} more items
                              </div>
                            )}
                          </div>
                          <h5 className="mb-3" style={{ color: '#ffffff' }}>€{transaction.total.toFixed(2)}</h5>
                        </div>
                        <div className="card-footer d-grid gap-2" style={{ backgroundColor: '#2a2a2a', borderTop: '1px solid #333333' }}>
                          <Button 
                            size="sm"
                            onClick={() => handleLoadHeldTransaction(transaction)}
                            style={{ backgroundColor: '#3a3a3a', border: '1px solid #ffffff', color: '#ffffff' }}
                          >
                            <i className="bi bi-arrow-clockwise me-1"></i>
                            Load
                          </Button>
                          <Button 
                            size="sm"
                            onClick={() => handleCheckoutHeldTransaction(transaction)}
                            style={{ backgroundColor: '#3a3a3a', border: '1px solid #ffffff', color: '#ffffff' }}
                          >
                            <i className="bi bi-credit-card me-1"></i>
                            Checkout
                          </Button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : (
            /* Normal Sales View */
            <>
            {/* Sales Cart Table with Control Buttons */}
            <div className="d-flex" style={{ flex: '1 1 auto', minHeight: 0, overflow: 'hidden' }}>
              {/* Cart Table */}
              <div className="bg-dark flex-grow-1" style={{ 
                flex: '1 1 auto',
                minHeight: 0,
                overflowY: 'auto', 
                padding: '0.5rem', 
                backgroundColor: '#2a2a2a', 
                border: '1px solid #333333', 
                borderRadius: '8px', 
                color: '#ffffff' 
              }}>
              {cart.length === 0 ? (
                  <div className="text-center py-2">
                    <i className="bi bi-cart fs-3" style={{ color: '#aaaaaa' }}></i>
                    <p className="mt-1 mb-0" style={{ fontSize: '0.7rem', color: '#aaaaaa' }}>Cart is empty</p>
                </div>
              ) : (
                <div className="table-responsive">
                  <Table striped hover className="mb-0" size="sm">
                      <thead style={{ position: 'sticky', top: 0, zIndex: 1, backgroundColor: '#2a2a2a', color: '#ffffff' }}>
                        <tr>
                          <th style={{ width: '6%', fontSize: '1rem', padding: '0.6rem' }}>ID</th>
                          <th style={{ width: '35%', fontSize: '1rem', padding: '0.6rem' }}>Item</th>
                          <th className="text-end" style={{ width: '10%', fontSize: '1rem', padding: '0.6rem' }}>Price</th>
                          <th className="text-center" style={{ width: '8%', fontSize: '1rem', padding: '0.6rem' }}>Quantity</th>
                          <th className="text-end" style={{ width: '8%', fontSize: '1rem', padding: '0.6rem' }}>Discount</th>
                          <th className="text-center" style={{ width: '10%', fontSize: '1rem', padding: '0.6rem' }}>VAT</th>
                          <th className="text-end" style={{ width: '13%', fontSize: '1rem', padding: '0.6rem' }}>Total</th>
                      </tr>
                    </thead>
                    <tbody>
                      {cart.map((item, index) => (
                        <tr 
                          key={index} 
                          onClick={() => handleCartItemClick(item)}
                          className={`cart-item-row ${selectedCartItem && selectedCartItem.id === item.id ? 'cart-item-selected' : ''}`}
                          style={{ cursor: 'pointer', backgroundColor: '#2a2a2a', color: '#ffffff' }}
                        >
                            <td style={{ fontSize: '1rem', padding: '0.6rem' }}>{index + 1}</td>
                            <td style={{ fontSize: '1rem', padding: '0.6rem' }}>
                            <div>
                                <strong style={{ fontSize: '1.1rem' }}>{item.itemName}</strong>
                                {item.itemBarcode && item.itemBarcode !== 'N/A' && (
                                  <small className="d-block" style={{ fontSize: '0.8rem', color: '#aaaaaa' }}>
                                    <i className="bi bi-upc" style={{ fontSize: '0.7rem' }}></i> {item.itemBarcode}
                                </small>
                              )}
                                {item.discountApplied && (
                                  <small className="d-block" style={{ fontSize: '0.8rem', color: '#ffffff' }}>
                                    <i className="bi bi-percent" style={{ fontSize: '0.7rem' }}></i> Discount Applied
                                </small>
                              )}
                            </div>
                          </td>
                            <td className="text-end" style={{ fontSize: '1rem', padding: '0.6rem' }}>
                              {item.itemId === null ? (
                                // Manual sale - make price editable inline
                                <Form.Control
                                  type="number"
                                  step="0.01"
                                  min="0"
                                  value={item.unitPrice || 0}
                                  onChange={(e) => handleManualSalePriceChange(item.id, e.target.value)}
                                  onClick={(e) => e.stopPropagation()}
                                  onFocus={(e) => e.target.select()}
                                  style={{ 
                                    width: '80px', 
                                    fontSize: '0.9rem', 
                                    backgroundColor: '#3a3a3a', 
                                    border: '1px solid #ffc107', 
                                    color: '#ffffff',
                                    textAlign: 'right',
                                    display: 'inline-block'
                                  }}
                                />
                              ) : item.discountApplied ? (
                                <div>
                                  <div className="text-decoration-line-through" style={{ fontSize: '0.9rem', color: '#aaaaaa' }}>
                                    €{item.originalPrice.toFixed(2)}
                                  </div>
                                  <div className="fw-bold" style={{ color: '#ffffff' }}>
                                    €{item.unitPrice.toFixed(2)}
                                  </div>
                                </div>
                              ) : (
                                <span>€{item.unitPrice.toFixed(2)}</span>
                              )}
                            </td>
                            <td className="text-center" style={{ fontSize: '1rem', padding: '0.6rem' }}>
                              <span className="fw-bold">{item.quantity}</span>
                            </td>
                            <td className="text-end" style={{ fontSize: '1rem', padding: '0.6rem' }}>
                              <Form.Control
                                type="text"
                                size="sm"
                                placeholder="€0.00"
                                value={item.discountAmount || ''}
                                onChange={(e) => handleItemDiscountChange(item.id, e.target.value)}
                                onClick={(e) => e.stopPropagation()}
                                style={{ width: '60px', fontSize: '0.9rem', backgroundColor: '#3a3a3a', border: '1px solid #4a4a4a', color: '#ffffff' }}
                              />
                            </td>
                            <td className="text-center" style={{ fontSize: '1rem', padding: '0.6rem' }}>
                              <Form.Select
                                size="sm"
                                value={item.vatRate != null ? item.vatRate : 23.00}
                                onChange={(e) => handleItemVatChange(item.id, e.target.value)}
                                onClick={(e) => e.stopPropagation()}
                                style={{ width: '80px', fontSize: '0.9rem', backgroundColor: '#3a3a3a', border: '1px solid #4a4a4a', color: '#ffffff' }}
                              >
                                <option value="0">0%</option>
                                <option value="13.5">13.5%</option>
                                <option value="23">23%</option>
                              </Form.Select>
                            </td>
                            <td className="text-end fw-bold" style={{ fontSize: '1rem', padding: '0.6rem' }}>€{item.totalPrice.toFixed(2)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </Table>
                  </div>
                )}
              </div>
              
              {/* Fixed Control Buttons */}
              <div className="bg-dark d-flex flex-column" style={{ width: '90px', padding: '0.3rem', borderLeft: '1px solid #333333', backgroundColor: '#2a2a2a', borderRadius: '0 8px 8px 0', color: '#ffffff' }}>
                <div className="d-flex flex-column h-100">
                              <Button
                    size="lg"
                    onClick={handleIncrementSelectedItem}
                    disabled={!selectedCartItem}
                    className="flex-fill btn-3d"
                    style={{ fontSize: '1.4rem', padding: '0.8rem', width: '100%', minHeight: '80px', backgroundColor: selectedCartItem ? '#3a3a3a' : '#2a2a2a', color: '#ffffff' }}
                    title="Increase quantity"
                  >
                    <i className="bi bi-plus"></i>
                  </Button>
                  <Button
                    size="lg"
                    onClick={handleDecrementSelectedItem}
                    disabled={!selectedCartItem}
                    className="flex-fill btn-3d"
                    style={{ fontSize: '1.4rem', padding: '0.8rem', width: '100%', minHeight: '80px', backgroundColor: selectedCartItem ? '#3a3a3a' : '#2a2a2a', color: '#ffffff' }}
                    title="Decrease quantity"
                              >
                                <i className="bi bi-dash"></i>
                              </Button>
                              <Button
                    size="lg"
                    onClick={handleEditSelectedItem}
                    disabled={!selectedCartItem || (selectedCartItem && selectedCartItem.itemId === null)}
                    className="flex-fill btn-3d"
                    style={{ 
                      fontSize: '1.4rem', 
                      padding: '0.8rem', 
                      width: '100%', 
                      minHeight: '80px', 
                      backgroundColor: (selectedCartItem && selectedCartItem.itemId !== null) ? '#3a3a3a' : '#2a2a2a', 
                      color: '#ffffff',
                      opacity: (selectedCartItem && selectedCartItem.itemId === null) ? 0.5 : 1
                    }}
                    title={selectedCartItem && selectedCartItem.itemId === null ? "Manual sales can be edited directly in the cart" : "Edit item"}
                  >
                    <i className="bi bi-pencil"></i>
                              </Button>
                            </div>
                </div>
            </div>

            {/* Action Buttons Row */}
            <div className="bg-dark" style={{ padding: '0.4rem', border: '1px solid #333333', borderRadius: '8px', marginTop: '0.5rem', backgroundColor: '#2a2a2a', color: '#ffffff' }}>
              <div className="d-flex gap-2 justify-content-between">
              <div className="d-flex gap-2">
                  <Button 
                    size="lg" 
                    className="btn-3d"
                    onClick={() => navigate('/inventory')}
                    style={{ fontSize: '1.1rem', padding: '0.6rem 1rem', minHeight: '45px', backgroundColor: '#3a3a3a', color: '#ffffff' }}
                  >
                    <i className="bi bi-eye me-2"></i>
                  STOCK
                </Button>
                  <Button size="lg" className="btn-3d" onClick={() => {
                    setCart([]); 
                    setAppliedDiscount(null); 
                    setCustomDiscountAmount(''); 
                    setSelectedCartItem(null);
                    // Refocus barcode input after clearing cart
                    setTimeout(() => {
                      if (barcodeInputRef.current) {
                        barcodeInputRef.current.focus();
                      }
                    }, 100);
                  }} style={{ fontSize: '1.1rem', padding: '0.6rem 1rem', minHeight: '45px', backgroundColor: '#3a3a3a', color: '#ffffff' }}>
                    <i className="bi bi-cart-x me-2"></i>
                  CLEAR CART
                </Button>
                {lastSale && (
                  <Button 
                    size="lg" 
                    className="btn-3d"
                    onClick={handlePrintLastSale}
                    title={`Print last sale #${lastSale.id}`}
                    style={{ fontSize: '1.1rem', padding: '0.6rem 1rem', minHeight: '45px', backgroundColor: '#3a3a3a', color: '#ffffff' }}
                  >
                    <i className="bi bi-printer me-2"></i>
                    PRINT LAST SALE
                  </Button>
                )}
                </div>
              </div>
            </div>


            {/* Sales Summary */}
            <div className="bg-dark text-white" style={{ padding: '0.5rem', borderRadius: '8px', marginTop: '0.5rem', backgroundColor: '#2a2a2a', border: '1px solid #333333' }}>
              <div className="d-flex justify-content-between align-items-center">
                <div>
                  <div className="d-block" style={{ fontSize: '0.9rem' }}>Total Items: {calculateTotalItems()}</div>
                  {appliedDiscount && (
                    <div className="d-block" style={{ fontSize: '0.9rem' }}>
                      Discount: -€{calculateDiscountAmount().toFixed(2)} 
                      <span className="ms-1" style={{ fontSize: '0.8rem', opacity: 0.8 }}>
                        ({appliedDiscount.type === 'percentage' ? `${appliedDiscount.value}%` : `€${appliedDiscount.value}`})
                      </span>
                    </div>
                  )}
                </div>
                <div className="text-end">
                  <h4 className="mb-0 fw-bold" style={{ fontSize: '1.8rem' }}>Total: €{calculateTotal().toFixed(2)}</h4>
                </div>
              </div>
            </div>

            {/* Bottom Control Panel */}
            <div className="bg-dark text-white" style={{ padding: '0.8rem', borderRadius: '8px', marginTop: '0.5rem', backgroundColor: '#2a2a2a', border: '1px solid #333333' }}>
              <div className="d-flex align-items-center justify-content-between gap-3">
                  {/* Discount and Exit Buttons - Moved up and made more prominent */}
                  <div className="d-flex flex-column gap-3" style={{ width: '25%' }}>
                    <Button 
                      size="lg" 
                      className="fw-bold btn-3d" 
                      style={{ padding: '1.2rem', fontSize: '1.3rem', minHeight: '70px', marginTop: '-1rem', backgroundColor: '#3a3a3a', color: '#ffffff' }}
                      onClick={() => setDiscountDialogOpen(true)}
                    >
                      <i className="bi bi-percent me-2"></i>
                      Discount
                        {appliedDiscount && (
                          <Badge className="ms-2" style={{ fontSize: '0.8rem', backgroundColor: '#2a2a2a', color: '#ffffff' }}>
                            {appliedDiscount.type === 'percentage' ? `${appliedDiscount.value}%` : `€${appliedDiscount.value}`}
                          </Badge>
                        )}
                    </Button>
                  <Button 
                    size="lg" 
                    className="fw-bold btn-3d" 
                      style={{ padding: '1.2rem', fontSize: '1.3rem', minHeight: '70px', backgroundColor: '#3a3a3a', color: '#ffffff' }}
                    onClick={() => {
                      // Check if running in Electron
                      if (window && window.require) {
                        try {
                          const { ipcRenderer } = window.require('electron');
                          ipcRenderer.send('app-closing');
                        } catch (error) {
                          console.error('Error closing app:', error);
                        }
                      } else {
                        // If not in Electron, just logout
                        logout();
                        navigate('/login');
                      }
                    }}
                  >
                      <i className="bi bi-power me-2"></i>
                      Exit
                    </Button>
                  </div>
                  
                  {/* Numeric Keypad - Centered and optimized */}
                  <div className="d-grid gap-2 numeric-keypad" style={{ gridTemplateColumns: 'repeat(3, 1fr)', width: '35%', maxWidth: '300px' }}>
                    {[1, 2, 3, 4, 5, 6, 7, 8, 9].map(num => (
                      <Button key={num} size="lg" className="fw-bold btn-3d" style={{ padding: '1rem', fontSize: '1.3rem', minHeight: '60px', backgroundColor: '#3a3a3a', color: '#ffffff' }} onClick={() => setBarcodeInput(prev => prev + num.toString())}>
                        {num}
                      </Button>
                    ))}
                    <Button size="lg" className="fw-bold btn-3d" style={{ padding: '1rem', fontSize: '1.3rem', minHeight: '60px', backgroundColor: '#3a3a3a', color: '#ffffff' }} onClick={() => setBarcodeInput('')}>C</Button>
                    <Button size="lg" className="fw-bold btn-3d" style={{ padding: '1rem', fontSize: '1.3rem', minHeight: '60px', backgroundColor: '#3a3a3a', color: '#ffffff' }} onClick={() => setBarcodeInput(prev => prev + '0')}>0</Button>
                    <Button size="lg" className="fw-bold btn-3d" style={{ padding: '1rem', fontSize: '1.3rem', minHeight: '60px', backgroundColor: '#3a3a3a', color: '#ffffff' }} onClick={() => setBarcodeInput(prev => prev.slice(0, -1))}>
                      <i className="bi bi-backspace"></i>
                    </Button>
                  </div>
                  
                  {/* Action Buttons - Right side, optimized */}
                  <div className="d-flex flex-column gap-2" style={{ width: '40%' }}>
                    <Button size="lg" className="fw-bold btn-3d" style={{ padding: '1.2rem', fontSize: '1.4rem', minHeight: '70px', backgroundColor: '#3a3a3a', color: '#ffffff' }} onClick={handleCheckout} disabled={loading}>
                      {loading ? <Spinner animation="border" size="sm" className="me-2" /> : <i className="bi bi-check-circle me-2"></i>}
                      Checkout
                    </Button>
                    <Button size="lg" className="fw-bold btn-3d" style={{ padding: '1.2rem', fontSize: '1.4rem', minHeight: '70px', backgroundColor: '#3a3a3a', color: '#ffffff' }} onClick={handleHoldTransaction}>
                      <i className="bi bi-pause-circle me-2"></i>
                      On Hold
                    </Button>
                    <Button 
                      size="lg" 
                      className="fw-bold btn-3d" 
                      style={{ padding: '1.2rem', fontSize: '1.4rem', minHeight: '70px', backgroundColor: '#3a3a3a', color: '#ffffff' }}
                      onClick={async () => {
                        try {
                          setLoading(true);
                          setError(null);
                          setSuccess(null);
                          
                          console.log('💰 Open Till button clicked');
                          console.log('💰 Checking window.electron:', !!window.electron);
                          console.log('💰 Checking window.electron.ipcRenderer:', !!window.electron?.ipcRenderer);
                          
                          if (!window.electron) {
                            const errorMsg = 'Electron IPC not available. window.electron is undefined. Are you running in Electron?';
                            setError(errorMsg);
                            addTimeout(() => setError(null), 8000);
                            console.error('❌', errorMsg);
                            setLoading(false);
                            return;
                          }
                          
                          if (!window.electron.ipcRenderer) {
                            const errorMsg = 'Electron IPC renderer not available. window.electron.ipcRenderer is undefined.';
                            setError(errorMsg);
                            addTimeout(() => setError(null), 8000);
                            console.error('❌', errorMsg);
                            setLoading(false);
                            return;
                          }
                          
                          console.log('💰 Sending open-till IPC request...');
                          console.log('💰 IPC invoke function exists:', typeof window.electron.ipcRenderer.invoke === 'function');
                          
                          try {
                            // Send ESC/POS command directly to open drawer (no printing)
                            const result = await window.electron.ipcRenderer.invoke('open-till', {
                              // Optional: specify printerPort or serialPort if needed
                              // printerPort: 'LPT1', // Windows port (LPT1, LPT2, COM1, etc.)
                              // serialPort: '/dev/ttyUSB0' // Linux/Mac serial port
                            });
                            
                            console.log('💰 Open Till IPC result received:', result);
                            console.log('💰 Result type:', typeof result);
                            console.log('💰 Result keys:', result ? Object.keys(result) : 'null');
                            
                            if (result && result.success) {
                              const successMsg = `Cash drawer opened successfully! ${result.message || ''}`;
                              setSuccess(successMsg);
                              addTimeout(() => setSuccess(null), 3000);
                              console.log('✅', successMsg);
                            } else {
                              let errorMsg = result?.message || result?.error || 'Failed to open cash drawer.';
                              
                              // Add helpful guidance for Windows users
                              if (errorMsg.includes('Windows port')) {
                                errorMsg += ' To find your printer port: Open Windows Settings > Devices > Printers & scanners, select your printer, click "Manage", then check "Printer properties" > "Ports" tab.';
                              }
                              
                              // Try to get available ports for better error message
                              try {
                                const portsInfo = await window.electron.ipcRenderer.invoke('get-serial-ports');
                                if (portsInfo && portsInfo.defaultPrinterPort) {
                                  errorMsg += ` Default printer port: ${portsInfo.defaultPrinterPort}.`;
                                }
                                if (portsInfo && portsInfo.serialPorts && portsInfo.serialPorts.length > 0) {
                                  const portList = portsInfo.serialPorts.map(p => p.path).join(', ');
                                  errorMsg += ` Found ${portsInfo.serialPorts.length} serial port(s): ${portList}.`;
                                }
                                errorMsg += ' Check log file for detailed error information.';
                              } catch (portError) {
                                console.warn('Could not get port info:', portError);
                                errorMsg += ' Check log file for details.';
                              }
                              
                              setError(errorMsg);
                              addTimeout(() => setError(null), 15000);
                              console.error('❌ Open Till failed:', result);
                            }
                          } catch (invokeError) {
                            console.error('❌ IPC invoke error:', invokeError);
                            console.error('❌ Error name:', invokeError.name);
                            console.error('❌ Error message:', invokeError.message);
                            console.error('❌ Error stack:', invokeError.stack);
                            
                            let errorMsg = `Failed to open cash drawer: ${invokeError.message || invokeError.toString()}`;
                            
                            // Try to get available ports for better error message
                            try {
                              const portsInfo = await window.electron.ipcRenderer.invoke('get-serial-ports');
                              if (portsInfo && portsInfo.serialPorts && portsInfo.serialPorts.length > 0) {
                                errorMsg += ` Available ports: ${portsInfo.serialPorts.map(p => p.path).join(', ')}. Check console/logs for details.`;
                              }
                            } catch (portError) {
                              console.warn('Could not get port info:', portError);
                            }
                            
                            setError(errorMsg);
                            addTimeout(() => setError(null), 10000);
                          }
                        } catch (err) {
                          console.error('❌ Unexpected error opening cash drawer:', err);
                          console.error('❌ Error name:', err.name);
                          console.error('❌ Error message:', err.message);
                          console.error('❌ Error stack:', err.stack);
                          const errorMsg = `Failed to open cash drawer: ${err.message || err.toString() || 'Unknown error. Please check the printer connection and console logs.'}`;
                          setError(errorMsg);
                          addTimeout(() => setError(null), 8000);
                        } finally {
                          setLoading(false);
                        }
                      }}
                      disabled={loading}
                      title="Open cash drawer directly (ESC/POS command - no printing)"
                    >
                      <i className="bi bi-cash-stack me-2"></i>
                      Open Till
                    </Button>
                  </div>
            </div>
            </div>
            </>
          )}
        </div>

          {/* Right Sidebar */}
        <div className="d-flex flex-column" style={{ 
          width: '30%', 
          flex: '0 0 30%',
          padding: 0, 
          borderRadius: '8px', 
          border: '1px solid #333333', 
          backgroundColor: '#2a2a2a', 
          color: '#ffffff',
          minHeight: 0,
          height: '100%',
          overflow: 'hidden'
        }}>
            {/* Selected Item Display */}
            {selectedCartItem && (
              <div className="mb-1 p-1 bg-dark rounded border" style={{ backgroundColor: '#2a2a2a', borderColor: '#333333', color: '#ffffff' }}>
                <h6 className="mb-1 fw-bold small" style={{ color: '#ffffff' }}>Selected Item:</h6>
                <p className="mb-1 small">{selectedCartItem.itemName}</p>
                <p className="mb-0 small" style={{ color: '#aaaaaa' }}>Qty: {selectedCartItem.quantity} × €{selectedCartItem.unitPrice.toFixed(2)}</p>
              </div>
            )}

            {/* Item Search */}
            <div style={{ padding: '0.5rem 0.5rem 0' }}>
              <h5 className="fw-bold mb-2 text-center" style={{ color: '#ffffff' }}>Search Items</h5>
              <ItemSearchBox onSelect={handleSearchSelect} />
            </div>

            {/* Barcode Input */}
            <div className="mb-2" style={{ padding: '0.5rem' }}>
              <h5 className="fw-bold mb-2 text-center" style={{ color: '#ffffff' }}>Barcode Read</h5>
              <InputGroup size="lg">
                <InputGroup.Text style={{ backgroundColor: '#2a2a2a', borderColor: '#333333', color: '#ffffff' }}>
                  <i className="bi bi-upc-scan fs-5" style={{ color: '#ffffff' }}></i>
                </InputGroup.Text>
                <Form.Control
                  ref={barcodeInputRef}
                  type="text"
                  placeholder="Scan or enter barcode"
                  value={barcodeInput}
                  onChange={(e) => setBarcodeInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      // Read what is in the box now: a fast scanner can beat the last state update
                      const scanned = e.target.value;
                      setBarcodeInput('');
                      processBarcode(scanned);
                      focusBarcodeInput();
                    }
                  }}
                  aria-label="Barcode"
                  autoComplete="off"
                  autoFocus
                  style={{ fontSize: '1rem', borderColor: '#333333', backgroundColor: '#2a2a2a', color: '#ffffff' }}
                />
              </InputGroup>
            </div>

            {/* Categories / Category Items Navigation */}
            <div className="mb-1 flex-grow-1 d-flex flex-column" style={{ padding: '0.5rem', overflow: 'hidden' }}>
              {currentView === 'categories' ? (
                <>
                  {/* Categories Header with Blue Background */}
                  <div className="text-center py-2 mb-3 rounded" style={{ fontSize: '1.1rem', fontWeight: 'bold', backgroundColor: '#2a2a2a', borderBottom: '1px solid #333333', color: '#ffffff' }}>
                    Categories
                  </div>
                  {/* Scrollable Categories Container */}
                  <div 
                    style={{ 
                      flex: '1',
                      overflowY: 'auto',
                      paddingRight: '8px'
                    }}
                    className="scrollable-categories"
                  >
                  <div className="d-grid gap-2" style={{ gridTemplateColumns: 'repeat(3, 1fr)' }}>
                    {/* Manual Sales Button */}
                    <Button 
                      size="lg"
                      className="fw-bold category-btn btn-3d"
                      onClick={() => setCurrentView('manualSale')}
                      style={{ 
                        padding: '1rem', 
                        fontSize: '1.1rem', 
                        minHeight: '60px',
                        backgroundColor: '#1a1a1a',
                        color: '#ffffff'
                      }}
                    >
                      Manual Sales
                    </Button>
                {categories.map((category) => (
                  <Button 
                    key={category.id} 
                    size="lg"
                    className="fw-bold category-btn btn-3d"
                        onClick={() => handleCategoryClick(category)}
                          style={{ 
                            padding: '1rem', 
                            fontSize: '1.1rem', 
                            minHeight: '60px',
                            backgroundColor: category.name === 'Quick Sale' ? '#1a1a1a' : '#3a3a3a',
                            color: '#ffffff'
                          }}
                  >
                    {category.name}
                  </Button>
                ))}
                    </div>
              </div>
                </>
              ) : currentView === 'quickSale' ? (
                <>
                  <div className="d-flex align-items-center justify-content-between mb-2">
                    <h5 className="fw-bold mb-0">Quick Sale</h5>
                    <Button 
                      size="lg" 
                      onClick={handleBackToCategories}
                      title="Back to Categories"
                    style={{ fontSize: '0.9rem', padding: '0.4rem', backgroundColor: '#3a3a3a', border: '1px solid #ffffff', color: '#ffffff' }}
                    >
                      <i className="bi bi-x-circle me-2"></i>
                      Back
                    </Button>
            </div>
                  {/* Scrollable Quick Sale Container */}
                  <div 
                    style={{ 
                      flex: '1',
                      overflowY: 'auto',
                      paddingRight: '8px'
                    }}
                    className="scrollable-quick-sale"
                  >
              <div className="d-grid gap-2" style={{ gridTemplateColumns: 'repeat(3, 1fr)' }}>
                {quickSalePrices.map((price, index) => (
                  <Button
                    key={`quick-sale-${price}`}
                    onClick={(e) => handleQuickPriceSale(price, e)}
                        className="fw-bold quick-sale-btn btn-3d"
                    size="lg"
                          style={{ 
                            padding: '1rem', 
                            fontSize: '1.2rem', 
                            minHeight: '65px',
                            backgroundColor: '#3a3a3a',
                            color: '#ffffff'
                          }}
                  >
                    €{price.toFixed(2)}
                  </Button>
                ))}
                    </div>
              </div>
                </>
              ) : currentView === 'manualSale' ? (
                <>
                  <div className="d-flex align-items-center justify-content-between mb-2">
                    <h5 className="fw-bold mb-0">Manual Sales</h5>
                    <Button 
                      size="lg" 
                      onClick={handleBackToCategories}
                      title="Back to Categories"
                    style={{ fontSize: '0.9rem', padding: '0.4rem', backgroundColor: '#3a3a3a', border: '1px solid #ffffff', color: '#ffffff' }}
                    >
                      <i className="bi bi-x-circle me-2"></i>
                      Back
                    </Button>
            </div>
                  {/* Manual Sale Input Container */}
                  <div 
                    style={{ 
                      flex: '1',
                      display: 'flex',
                      flexDirection: 'column',
                      justifyContent: 'center',
                      padding: '2rem',
                      gap: '1.5rem'
                    }}
                  >
                    <div>
                      <label className="form-label fw-bold" style={{ color: '#ffffff', fontSize: '1.1rem', marginBottom: '0.5rem' }}>
                        Enter Amount (€)
                      </label>
                      <InputGroup size="lg">
                        <InputGroup.Text style={{ backgroundColor: '#3a3a3a', color: '#ffffff', border: '1px solid #555' }}>
                          €
                        </InputGroup.Text>
                        <Form.Control
                          type="number"
                          step="0.01"
                          min="0.01"
                          placeholder="0.00"
                          value={manualSaleAmount}
                          onChange={(e) => setManualSaleAmount(e.target.value)}
                          onKeyPress={(e) => {
                            if (e.key === 'Enter') {
                              handleManualSale();
                            }
                          }}
                          style={{ 
                            backgroundColor: '#2a2a2a', 
                            color: '#ffffff', 
                            border: '1px solid #555',
                            fontSize: '1.5rem',
                            textAlign: 'center'
                          }}
                          autoFocus
                        />
                      </InputGroup>
                    </div>
                    <Button
                      onClick={handleManualSale}
                      size="lg"
                      className="fw-bold btn-3d"
                      style={{ 
                        padding: '1.5rem', 
                        fontSize: '1.3rem', 
                        backgroundColor: '#3a3a3a',
                        color: '#ffffff',
                        border: '2px solid #ffffff'
                      }}
                    >
                      <i className="bi bi-check-circle me-2"></i>
                      Add to Cart
                    </Button>
                  </div>
                </>
              ) : (
                <>
                  <div className="d-flex align-items-center justify-content-between mb-1">
                    <h6 className="fw-bold small mb-0" style={{ color: '#ffffff' }}>{selectedCategory?.name}</h6>
                    <Button 
                      size="sm" 
                      className="py-1 px-2"
                      onClick={handleBackToCategories}
                      title="Back to Categories"
                    style={{ backgroundColor: '#3a3a3a', border: '1px solid #ffffff', color: '#ffffff' }}
                    >
                      <i className="bi bi-x-circle me-1"></i>
                      Back
                    </Button>
            </div>
                  {loading ? (
                    <div className="text-center py-3">
                      <Spinner animation="border" size="sm" />
                      <span className="ms-2 small">Loading items...</span>
                    </div>
                  ) : (
                    /* Scrollable Category Items Container */
                    <div 
                      style={{ 
                        flex: '1',
                        overflowY: 'auto',
                        paddingRight: '8px'
                      }}
                      className="scrollable-category-items"
                    >
                    <div className="d-grid gap-2" style={{ gridTemplateColumns: 'repeat(2, 1fr)' }}>
                      {categoryItems.map((item) => (
                        <Button
                          key={item.id}
                          onClick={() => handleCategoryItemClick(item)}
                          className="py-2 fw-bold category-item-btn btn-3d"
                          size="lg"
                            style={{ 
                              minHeight: '70px', 
                              fontSize: '1.1rem',
                              backgroundColor: '#3a3a3a',
                              color: '#ffffff'
                            }}
                        >
                          <div className="text-start">
                            <div className="fw-bold">{item.name}</div>
                            <div className="small" style={{ color: '#aaaaaa' }}>€{parseFloat(item.price).toFixed(2)}</div>
                          </div>
                        </Button>
                      ))}
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
        </div>
      </div>

      {/* Modals */}
      {/* Add Item Dialog */}
      <Modal show={addItemDialogOpen} onHide={() => setAddItemDialogOpen(false)} centered>
        <Modal.Header closeButton style={{ backgroundColor: '#1a1a1a', borderBottom: '1px solid #2a2a2a', color: '#ffffff' }}>
          <Modal.Title style={{ color: '#ffffff' }}>
            <i className="bi bi-plus-circle me-2" style={{ color: '#ffffff' }}></i>
            Add Item to Cart
          </Modal.Title>
        </Modal.Header>
        <Form onSubmit={handleSubmit(handleAddItemToCart)}>
          <Modal.Body>
            <Form.Group className="mb-3">
              <Form.Label>Item</Form.Label>
              <Controller
                name="itemId"
                control={control}
                rules={{ required: 'Please select an item' }}
                render={({ field }) => (
                  <Form.Select {...field} isInvalid={!!errors.itemId}>
                    <option value="">Select an item</option>
                    {items.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.name} (€{item.price.toFixed(2)})
                      </option>
                    ))}
                  </Form.Select>
                )}
              />
              <Form.Control.Feedback type="invalid">
                {errors.itemId && errors.itemId.message}
              </Form.Control.Feedback>
            </Form.Group>

            <Form.Group className="mb-3">
              <Form.Label>Quantity</Form.Label>
              <Controller
                name="quantity"
                control={control}
                rules={{
                  required: 'Quantity is required',
                  min: { value: 1, message: 'Quantity must be at least 1' },
                  validate: (value) =>
                    parseInt(value) <=
                    (items.find((item) => item.id === parseInt(selectedItemId))?.stockQuantity || 0) ||
                    'Not enough stock available',
                }}
                render={({ field }) => (
                  <Form.Control
                    type="number"
                    placeholder="Enter quantity"
                    {...field}
                    isInvalid={!!errors.quantity}
                  />
                )}
              />
              <Form.Control.Feedback type="invalid">
                {errors.quantity && errors.quantity.message}
              </Form.Control.Feedback>
            </Form.Group>

            <Form.Group className="mb-3">
              <Form.Label>Price</Form.Label>
              <Controller
                name="unitPrice"
                control={control}
                rules={{
                  required: 'Unit price is required',
                  min: { value: 0.01, message: 'Unit price must be greater than 0' },
                }}
                render={({ field }) => (
                  <Form.Control
                    type="number"
                    step="0.01"
                    placeholder="Enter unit price"
                    {...field}
                    isInvalid={!!errors.unitPrice}
                  />
                )}
              />
              <Form.Control.Feedback type="invalid">
                {errors.unitPrice && errors.unitPrice.message}
              </Form.Control.Feedback>
            </Form.Group>
          </Modal.Body>
          <Modal.Footer>
            <Button onClick={() => setAddItemDialogOpen(false)} style={{ backgroundColor: '#3a3a3a', border: '1px solid #ffffff', color: '#ffffff' }}>
              Cancel
            </Button>
            <Button style={{ backgroundColor: '#2a2a2a', border: '1px solid #333333', color: '#ffffff' }} type="submit" disabled={loading}>
              {loading ? <Spinner animation="border" size="sm" className="me-2" /> : <i className="bi bi-plus-circle me-2"></i>}
              Add to Cart
            </Button>
          </Modal.Footer>
        </Form>
      </Modal>

      <BarcodeScanner
        open={scannerOpen}
        onClose={() => setScannerOpen(false)}
        onBarcodeScanned={processBarcode}
      />

      <SimpleBarcodeScanner
        open={simpleScannerOpen}
        onClose={() => setSimpleScannerOpen(false)}
        onBarcodeScanned={processBarcode}
      />

      {/* Unified Payment Dialog */}
      <Modal show={checkoutDialogOpen} onHide={handleCloseCheckoutDialog} centered size="xl" style={{ maxWidth: '90vw', width: '1200px', transform: 'translateX(8%)' }}>
        <Modal.Body className="p-0" style={{ backgroundColor: '#1a1a1a' }}>
          <div className="row g-0">
            {/* Top Section - Transaction Summary */}
            <div className="col-12">
              <div className="row g-0 border-bottom p-4" style={{ backgroundColor: '#2a2a2a' }}>
                <div className="col-4 text-center">
                  <h5 className="mb-2" style={{ color: '#aaaaaa' }}>Balance Due</h5>
                  <h1 className="fw-bold" style={{ color: '#ffffff' }}>€{calculateTotal().toFixed(2)}</h1>
          </div>
                <div className="col-4 text-center">
                  <h5 className="mb-2" style={{ color: '#aaaaaa' }}>Paid</h5>
                  <h3 className="fw-bold" style={{ color: '#ffffff' }}>€{parseFloat(cashAmount || 0).toFixed(2)}</h3>
                </div>
                <div className="col-4 text-center">
                  <h5 className="mb-2" style={{ color: '#aaaaaa' }}>Change Due</h5>
                  <h1 className="fw-bold" style={{ color: '#ffffff' }}>
                    €{calculateChange().toFixed(2)}
                  </h1>
                </div>
              </div>
            </div>

            {/* Middle Section - Input and Banknote Selection */}
            <div className="col-12">
              <div className="row g-0">
                {/* Left Column - Smaller Banknote Selection */}
                <div className="col-4 p-4">
                  <div className="d-flex flex-column gap-3">
                    {[5, 10, 20].map(amount => (
                      <Button
                        key={amount}
                        className="p-4 d-flex flex-column align-items-center btn-3d"
                        onClick={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          handleNoteSelection(amount);
                        }}
                        disabled={paymentInProgressRef.current || loading}
                        style={{ 
                          height: '100px',
                          background: '#3a3a3a',
                          color: '#ffffff',
                          fontSize: '1.2rem'
                        }}
                      >
                        <div className="fw-bold fs-3">€{amount}</div>
                        <small className="fs-6">Note</small>
                      </Button>
                    ))}
                  </div>
                </div>

                {/* Center Column - Numeric Keypad */}
                <div className="col-4 p-4">
                  <div className="row g-3">
                    {[1, 2, 3, 4, 5, 6, 7, 8, 9].map(num => (
                      <div className="col-4" key={num}>
                        <Button
                          className="w-100 py-4 btn-3d"
                          onClick={() => setCashAmount(prev => prev + num.toString())}
                          style={{ fontSize: '1.5rem', fontWeight: 'bold', backgroundColor: '#3a3a3a', color: '#ffffff' }}
                        >
                          {num}
                        </Button>
                      </div>
                    ))}
                    <div className="col-4">
                      <Button
                        className="w-100 py-4 btn-3d"
                        onClick={() => setCashAmount(prev => prev + '0')}
                        style={{ fontSize: '1.5rem', fontWeight: 'bold', backgroundColor: '#3a3a3a', color: '#ffffff' }}
                      >
                        0
                      </Button>
                    </div>
                    <div className="col-4">
                      <Button
                        className="w-100 py-4 btn-3d"
                        onClick={() => setCashAmount(prev => prev + '.')}
                        style={{ fontSize: '1.5rem', fontWeight: 'bold', backgroundColor: '#3a3a3a', color: '#ffffff' }}
                      >
                        .
                      </Button>
                    </div>
                    <div className="col-4">
                      <Button
                        className="w-100 py-4 btn-3d"
                        onClick={() => {
                          setCashAmount('');
                          setSelectedNotes({});
                          setSaleNotes('');
                          setSelectedVatRate(null);
                        }}
                        style={{ fontSize: '1.5rem', fontWeight: 'bold', backgroundColor: '#3a3a3a', color: '#ffffff' }}
                      >
                        C
                      </Button>
                    </div>
                  </div>
                </div>

                {/* Right Column - Larger Banknote Selection */}
                <div className="col-4 p-4">
                  <div className="d-flex flex-column gap-3">
                    {[50, 100, 200].map(amount => (
                      <Button
                        key={amount}
                        className="p-4 d-flex flex-column align-items-center btn-3d"
                        onClick={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          handleNoteSelection(amount);
                        }}
                        disabled={paymentInProgressRef.current || loading}
                        style={{ 
                          height: '100px',
                          background: '#3a3a3a',
                          color: '#ffffff',
                          fontSize: '1.2rem'
                        }}
                      >
                        <div className="fw-bold fs-3">€{amount}</div>
                        <small className="fs-6">Note</small>
                      </Button>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            {/* Bottom Section - Action Buttons */}
            <div className="col-12">
              <div className="row g-0">
                <div className="col-3">
                  <Button
                    className="w-100 py-3 rounded-0 btn-3d"
                    onClick={handleCloseCheckoutDialog}
                    style={{ fontSize: '1.2rem', fontWeight: 'bold', backgroundColor: '#3a3a3a', color: '#ffffff' }}
                  >
                    CANCEL
                  </Button>
                </div>
                <div className="col-3">
            <Button
                    className="w-100 py-3 rounded-0 btn-3d"
                    onClick={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      handleConfirmCheckout('CASH');
                    }}
              disabled={loading || paymentInProgressRef.current}
                    style={{ fontSize: '1.2rem', fontWeight: 'bold', backgroundColor: '#3a3a3a', color: '#ffffff' }}
            >
                    CASH €{calculateTotal().toFixed(2)}
            </Button>
                </div>
                <div className="col-3">
            <Button
                    className="w-100 py-3 rounded-0 btn-3d"
                    onClick={() => {
                      handleConfirmCheckout('CARD');
                      setCheckoutDialogOpen(false);
                    }}
              disabled={loading}
                    style={{ fontSize: '1.2rem', fontWeight: 'bold', backgroundColor: '#3a3a3a', color: '#ffffff' }}
            >
                    CARD €{calculateTotal().toFixed(2)}
            </Button>
                </div>
                <div className="col-3">
                  <Button
                    className="w-100 py-3 rounded-0 btn-3d"
                    onClick={() => {
                      handleConfirmCheckout('SPLIT');
                    }}
                    disabled={loading || paymentInProgressRef.current}
                    style={{ fontSize: '1.2rem', fontWeight: 'bold', backgroundColor: '#3a3a3a', color: '#ffffff' }}
                  >
                    SPLIT PAYMENT
                  </Button>
                </div>
              </div>
            </div>
          </div>
        </Modal.Body>
      </Modal>

      {/* Split Payment Dialog */}
      <Modal show={splitPaymentDialogOpen} onHide={() => setSplitPaymentDialogOpen(false)} centered size="lg">
        <Modal.Header closeButton style={{ backgroundColor: '#1a1a1a', color: '#ffffff', borderBottom: '1px solid #333' }}>
          <Modal.Title>Split Payment</Modal.Title>
        </Modal.Header>
        <Modal.Body style={{ backgroundColor: '#1a1a1a', color: '#ffffff' }}>
          <div className="mb-4">
            <h5 className="text-center mb-3">Total Amount: €{calculateTotal().toFixed(2)}</h5>
            <div className="mb-3">
              <label className="form-label">Cash Amount (€)</label>
              <input
                type="number"
                className="form-control"
                value={splitCashAmount}
                onChange={(e) => {
                  const cashValue = e.target.value;
                  setSplitCashAmount(cashValue);
                  // Auto-calculate card amount
                  const total = calculateTotal() || 0;
                  const cash = parseFloat(cashValue || 0) || 0;
                  if (isNaN(cash)) {
                    setSplitCardAmount('');
                    return;
                  }
                  const card = total - cash;
                  setSplitCardAmount(card >= 0 && !isNaN(card) ? card.toFixed(2) : '');
                }}
                placeholder="0.00"
                step="0.01"
                min="0"
                style={{ backgroundColor: '#2a2a2a', color: '#ffffff', border: '1px solid #444' }}
              />
            </div>
            <div className="mb-3">
              <label className="form-label">Card Amount (€)</label>
              <input
                type="number"
                className="form-control"
                value={splitCardAmount}
                onChange={(e) => {
                  const cardValue = e.target.value;
                  setSplitCardAmount(cardValue);
                  // Auto-calculate cash amount
                  const total = calculateTotal() || 0;
                  const card = parseFloat(cardValue || 0) || 0;
                  if (isNaN(card)) {
                    setSplitCashAmount('');
                    return;
                  }
                  const cash = total - card;
                  setSplitCashAmount(cash >= 0 && !isNaN(cash) ? cash.toFixed(2) : '');
                }}
                placeholder="0.00"
                step="0.01"
                min="0"
                style={{ backgroundColor: '#2a2a2a', color: '#ffffff', border: '1px solid #444' }}
              />
            </div>
          </div>
        </Modal.Body>
        <Modal.Footer style={{ backgroundColor: '#1a1a1a', borderTop: '1px solid #333' }}>
          <Button
            variant="secondary"
            onClick={() => {
              setSplitPaymentDialogOpen(false);
              setSplitCashAmount('');
              setSplitCardAmount('');
            }}
            style={{ backgroundColor: '#3a3a3a', border: '1px solid #ffffff', color: '#ffffff' }}
          >
            Cancel
          </Button>
          <Button
            variant="primary"
            onClick={() => {
              setSplitPaymentDialogOpen(false);
              startPayment('SPLIT');
            }}
            disabled={loading || paymentInProgressRef.current || 
              Math.abs(((parseFloat(splitCashAmount || 0) || 0) + (parseFloat(splitCardAmount || 0) || 0)) - (calculateTotal() || 0)) > 0.01}
            style={{ backgroundColor: '#ffc107', border: '1px solid #ffffff', color: '#ffffff', fontWeight: 'bold' }}
          >
            Continue
          </Button>
        </Modal.Footer>
      </Modal>

      {/* Item Not Found Dialog */}
      <Modal show={itemNotFoundDialogOpen} onHide={() => setItemNotFoundDialogOpen(false)} centered>
        <Modal.Body className="text-center p-4" style={{ backgroundColor: '#1a1a1a', color: '#ffffff' }}>
          <div className="mb-3">
            <i className="bi bi-barcode" style={{ fontSize: '2.5rem', color: '#ffffff' }}></i>
          </div>
          <h5 className="mb-3" style={{ color: '#ffffff' }}>Register this item?</h5>
          <p className="mb-4" style={{ color: '#aaaaaa' }}>Barcode: {scannedBarcode}</p>
          <div className="d-flex gap-3 justify-content-center">
            <Button 
              size="lg" 
              onClick={() => setItemNotFoundDialogOpen(false)}
              className="px-4"
              style={{ backgroundColor: '#3a3a3a', border: '1px solid #ffffff', color: '#ffffff' }}
            >
              No
            </Button>
            <Button
              style={{ backgroundColor: '#2a2a2a', border: '1px solid #333333', color: '#ffffff' }}
              size="lg"
              onClick={() => {
                setItemNotFoundDialogOpen(false);
                
                // Check if we have cached data for this barcode
                const cachedData = loadFormFromCache(scannedBarcode);
                
                if (cachedData) {
                  // Restore cached form data
                  setVatManuallyChanged(true); // Assume VAT was manually set if cached
                  setNewItem({
                    name: cachedData.name || '',
                    barcode: scannedBarcode,
                    price: cachedData.price || '',
                    stockQuantity: cachedData.stockQuantity || '',
                    vatRate: cachedData.vatRate != null ? cachedData.vatRate : '23.00', // 0 is valid VAT rate
                    categoryId: cachedData.categoryId || ''
                  });
                  setSuccess('Previous form data restored for this barcode!');
                  addTimeout(() => setSuccess(null), 3000);
                } else {
                  // No cached data, start fresh
                  setVatManuallyChanged(false);
                  setNewItem({
                    name: '',
                    barcode: scannedBarcode,
                    price: '',
                    stockQuantity: '',
                    vatRate: '23.00',
                    categoryId: ''
                  });
                }
                
                setRegisterItemDialogOpen(true);
              }}
              className="px-4"
            >
              Yes
            </Button>
          </div>
        </Modal.Body>
      </Modal>

      {/* Register New Item Dialog */}
      <Modal show={registerItemDialogOpen} onHide={() => setRegisterItemDialogOpen(false)} centered size="lg">
        <Modal.Header closeButton style={{ backgroundColor: '#1a1a1a', borderBottom: '1px solid #2a2a2a', color: '#ffffff' }}>
          <Modal.Title style={{ color: '#ffffff' }}>
            <i className="bi bi-plus-circle me-2" style={{ color: '#ffffff' }}></i>
            Register New Item
          </Modal.Title>
        </Modal.Header>
        <Modal.Body style={{ backgroundColor: '#1a1a1a', color: '#ffffff' }}>
          <Form>
            <Form.Group className="mb-3">
              <Form.Label>Item Name *</Form.Label>
              <Form.Control
                type="text"
                placeholder="Enter item name"
                value={newItem.name}
                onChange={(e) => {
                  const updatedItem = { ...newItem, name: e.target.value };
                  setNewItem(updatedItem);
                  saveFormToCache(newItem.barcode, updatedItem);
                }}
                required
                style={{ backgroundColor: '#3a3a3a', border: '1px solid #4a4a4a', color: '#ffffff' }}
              />
            </Form.Group>

            <Form.Group className="mb-3">
              <Form.Label>Barcode *</Form.Label>
              <Form.Control
                type="text"
                placeholder="Enter barcode"
                value={newItem.barcode}
                onChange={(e) => {
                  const updatedItem = { ...newItem, barcode: e.target.value };
                  setNewItem(updatedItem);
                  saveFormToCache(e.target.value, updatedItem);
                }}
                required
                style={{ backgroundColor: '#3a3a3a', border: '1px solid #4a4a4a', color: '#ffffff' }}
              />
            </Form.Group>

            <Form.Group className="mb-3">
              <Form.Label>Price (€) *</Form.Label>
              <Form.Control
                type="number"
                step="0.01"
                placeholder="Enter price"
                value={newItem.price}
                onChange={(e) => {
                  const updatedItem = { ...newItem, price: e.target.value };
                  setNewItem(updatedItem);
                  saveFormToCache(newItem.barcode, updatedItem);
                }}
                required
                style={{ backgroundColor: '#3a3a3a', border: '1px solid #4a4a4a', color: '#ffffff' }}
              />
            </Form.Group>

            <Form.Group className="mb-3">
              <Form.Label>Stock Quantity *</Form.Label>
              <Form.Control
                type="number"
                placeholder="Enter stock quantity"
                value={newItem.stockQuantity}
                onChange={(e) => {
                  const updatedItem = { ...newItem, stockQuantity: e.target.value };
                  setNewItem(updatedItem);
                  saveFormToCache(newItem.barcode, updatedItem);
                }}
                required
                style={{ backgroundColor: '#3a3a3a', border: '1px solid #4a4a4a', color: '#ffffff' }}
              />
            </Form.Group>

            <Form.Group className="mb-3">
              <Form.Label>VAT Rate (%) *</Form.Label>
              <InputGroup>
                <Form.Control
                  type="number"
                  step="0.01"
                  placeholder="23.00"
                  value={newItem.vatRate}
                  onChange={(e) => {
                    setVatManuallyChanged(true); // Mark as manually changed
                    const updatedItem = { ...newItem, vatRate: e.target.value };
                    setNewItem(updatedItem);
                    saveFormToCache(newItem.barcode, updatedItem);
                  }}
                  required
                  style={{ backgroundColor: '#3a3a3a', border: '1px solid #4a4a4a', color: '#ffffff' }}
                />
                <InputGroup.Text style={{ backgroundColor: '#3a3a3a', border: '1px solid #4a4a4a', color: '#ffffff' }}>%</InputGroup.Text>
              </InputGroup>
            </Form.Group>

            <Form.Group className="mb-3">
              <Form.Label>Category</Form.Label>
              <Form.Select
                value={newItem.categoryId}
                onChange={(e) => {
                  const selectedCategoryId = e.target.value;
                  const selectedCategory = categories.find(cat => cat.id === parseInt(selectedCategoryId));
                  const updatedItem = { ...newItem, categoryId: selectedCategoryId };
                  
                  // Update VAT from category if not manually changed
                  if (!vatManuallyChanged) {
                    if (selectedCategory && selectedCategory.vatRate) {
                      updatedItem.vatRate = parseFloat(selectedCategory.vatRate).toFixed(2);
                    } else {
                      updatedItem.vatRate = '23.00'; // Default if no category
                    }
                  }
                  
                  setNewItem(updatedItem);
                  saveFormToCache(newItem.barcode, updatedItem);
                }}
                style={{ backgroundColor: '#3a3a3a', border: '1px solid #4a4a4a', color: '#ffffff' }}
              >
                <option value="">Select a category</option>
                {categories.map((category) => (
                  <option key={category.id} value={category.id}>
                    {category.name}
                  </option>
                ))}
              </Form.Select>
            </Form.Group>
          </Form>
        </Modal.Body>
        <Modal.Footer style={{ backgroundColor: '#1a1a1a', borderTop: '1px solid #2a2a2a' }}>
          <Button onClick={() => setRegisterItemDialogOpen(false)} style={{ backgroundColor: '#3a3a3a', border: '1px solid #ffffff', color: '#ffffff' }}>
            Cancel
          </Button>
            <Button 
              style={{ backgroundColor: '#3a3a3a', border: '1px solid #ffffff', color: '#ffffff' }} 
              onClick={async () => {
              try {
                const itemData = {
                  name: newItem.name,
                  barcode: newItem.barcode,
                  price: parseFloat(newItem.price),
                  stockQuantity: parseInt(newItem.stockQuantity),
                  vatRate: parseFloat(newItem.vatRate),
                  categoryId: newItem.categoryId && newItem.categoryId.trim() !== '' ? parseInt(newItem.categoryId) : null
                };
                
                await itemsAPI.create(itemData);
                setSuccess('Item registered successfully!');
                addTimeout(() => setSuccess(null), 3000);
                setRegisterItemDialogOpen(false);
                
                // Clear cache for this barcode since item was successfully registered
                clearFormCache(newItem.barcode);
                
                // Reset form
                setNewItem({
                  name: '',
                  barcode: '',
                  price: '',
                  stockQuantity: '',
                  vatRate: '23.00',
                  categoryId: ''
                });
                
                // Refresh items list
                fetchItems();
              } catch (error) {
                const errorMessage = error.response?.data || 'Failed to register item. Please try again.';
                setError(errorMessage);
                setTimeout(() => setError(null), 5000);
              }
            }}
            disabled={!newItem.name || !newItem.barcode || !newItem.price || !newItem.stockQuantity || !newItem.vatRate}
          >
            Register Item
          </Button>
        </Modal.Footer>
      </Modal>

      {/* Cash Payment Confirmation Dialog */}
      <Modal show={cashConfirmDialogOpen} onHide={() => setCashConfirmDialogOpen(false)} centered>
        <Modal.Body className="text-center p-4" style={{ backgroundColor: '#1a1a1a', color: '#ffffff' }}>
          <div className="mb-4">
            <i className="bi bi-cash-coin" style={{ fontSize: '3rem', color: '#ffffff' }}></i>
          </div>
          <h4 className="mb-3" style={{ color: '#ffffff' }}>Cash Payment</h4>
          <p className="mb-3" style={{ color: '#ffffff' }}>Payment received successfully!</p>
          <div className="mb-4" style={{ backgroundColor: '#3a3a3a', border: '1px solid #ffffff', padding: '1rem', borderRadius: '8px' }}>
            <h5 className="mb-2" style={{ color: '#ffffff' }}>Change Due</h5>
            <h3 className="mb-0" style={{ color: '#ffffff' }}>€{changeDue.toFixed(2)}</h3>
          </div>
          <p className="mb-4" style={{ color: '#aaaaaa' }}>This dialog will close automatically in 5 seconds...</p>
          <Button 
            size="lg" 
            onClick={() => {
              // Clear the auto-close timeout if user manually clicks OK
              if (cashPaymentTimeoutRef.current) {
                clearTimeout(cashPaymentTimeoutRef.current);
                cashPaymentTimeoutRef.current = null;
              }
              setCashConfirmDialogOpen(false);
              startPayment('CASH');
            }}
            style={{ backgroundColor: '#3a3a3a', border: '1px solid #ffffff', color: '#ffffff' }}
            className="px-5"
            disabled={paymentInProgressRef.current || loading}
          >
            OK
          </Button>
        </Modal.Body>
      </Modal>

      {/* Notes Dialog */}
      <Modal show={notesVatDialogOpen} onHide={() => setNotesVatDialogOpen(false)} centered size="lg">
        <Modal.Header closeButton style={{ backgroundColor: '#1a1a1a', borderBottom: '1px solid #2a2a2a', color: '#ffffff' }}>
          <Modal.Title style={{ color: '#ffffff' }}>
            <i className="bi bi-sticky me-2"></i>
            Sale Notes
          </Modal.Title>
        </Modal.Header>
        <Modal.Body style={{ backgroundColor: '#1a1a1a', color: '#ffffff' }}>
          <div className="mb-4">
            <label className="form-label fw-bold mb-3" style={{ color: '#e0e0e0', fontSize: '1.1rem' }}>
              <i className="bi bi-sticky me-2"></i>
              Sale Notes (Optional)
            </label>
            <Form.Control
              as="textarea"
              rows={4}
              placeholder="Enter notes for this sale... (Press Enter for new line)"
              value={saleNotes}
              onChange={(e) => setSaleNotes(e.target.value)}
              maxLength={1000}
              style={{ 
                backgroundColor: '#3a3a3a', 
                border: '2px solid #555', 
                color: '#ffffff',
                fontSize: '1.1rem',
                padding: '0.75rem',
                resize: 'vertical',
                fontFamily: 'inherit'
              }}
            />
            <Form.Text className="text-muted" style={{ color: '#ffffff', fontSize: '0.95rem' }}>
              {saleNotes.length}/1000 characters
            </Form.Text>
          </div>
        </Modal.Body>
        <Modal.Footer style={{ backgroundColor: '#1a1a1a', borderTop: '1px solid #2a2a2a' }}>
          <Button 
            onClick={() => {
              setNotesVatDialogOpen(false);
              setSaleNotes('');
            }}
            style={{ backgroundColor: '#3a3a3a', border: '1px solid #ffffff', color: '#ffffff' }}
          >
            Cancel
          </Button>
          <Button 
            onClick={() => {
              // Process payment based on pending payment method
              if (pendingPaymentMethod === 'CASH') {
                processCashPayment();
              } else if (pendingPaymentMethod === 'CARD') {
                processCardPayment();
              } else if (pendingPaymentMethod === 'SPLIT') {
                processSplitPayment();
              }
            }}
            style={{ backgroundColor: '#3a3a3a', border: '1px solid #ffffff', color: '#ffffff', fontWeight: 'bold' }}
            disabled={loading || paymentInProgressRef.current}
          >
            {loading ? (
              <>
                <Spinner animation="border" size="sm" className="me-2" />
                Processing...
              </>
            ) : (
              <>
                <i className="bi bi-check-circle me-2"></i>
                Complete Sale
              </>
            )}
          </Button>
        </Modal.Footer>
      </Modal>

      {/* Delete Confirmation Modal */}
      <Modal show={deleteConfirmOpen} onHide={handleCancelDelete} centered>
        <Modal.Body className="text-center p-4" style={{ backgroundColor: '#1a1a1a', color: '#ffffff' }}>
          <div className="mb-3">
            <i className="bi bi-exclamation-triangle" style={{ fontSize: '2.5rem', color: '#ffffff' }}></i>
          </div>
          <h5 className="mb-3" style={{ color: '#ffffff' }}>Remove Item from Cart?</h5>
          {itemToDelete && (
            <p className="mb-4" style={{ color: '#aaaaaa' }}>
                    <strong style={{ color: '#ffffff' }}>{itemToDelete.itemName}</strong>
              <br />
              <small>€{itemToDelete.totalPrice.toFixed(2)}</small>
            </p>
          )}
          <div className="d-flex gap-3 justify-content-center">
            <Button 
              onClick={handleCancelDelete}
              className="px-4"
              style={{ backgroundColor: '#3a3a3a', border: '1px solid #ffffff', color: '#ffffff' }}
            >
            Cancel
          </Button>
            <Button 
              onClick={handleConfirmDelete}
              className="px-4"
              style={{ backgroundColor: '#3a3a3a', border: '1px solid #ffffff', color: '#ffffff' }}
            >
              Remove
          </Button>
          </div>
        </Modal.Body>
      </Modal>

      {/* Discount Selection Modal */}
      <Modal show={discountDialogOpen} onHide={() => {
        setDiscountDialogOpen(false);
        setCustomDiscountAmount('');
      }} centered>
        <Modal.Header closeButton style={{ backgroundColor: '#1a1a1a', borderBottom: '1px solid #2a2a2a', color: '#ffffff' }}>
          <Modal.Title style={{ color: '#ffffff' }}>
            <i className="bi bi-percent me-2" style={{ color: '#ffffff' }}></i>
            Apply Discount
          </Modal.Title>
        </Modal.Header>
        <Modal.Body className="p-4" style={{ backgroundColor: '#1a1a1a', color: '#ffffff' }}>
          <div className="row g-3">
            {/* Percentage Discounts */}
            <div className="col-12">
              <h6 className="mb-3" style={{ color: '#aaaaaa' }}>Percentage Discounts</h6>
              <div className="row g-2">
                <div className="col-4">
                  <Button 
                    className="w-100 py-3"
                    onClick={() => handleDiscountSelect({ type: 'percentage', value: 5 })}
                    style={{ backgroundColor: '#3a3a3a', border: '1px solid #ffffff', color: '#ffffff' }}
                  >
                    5%
                  </Button>
                </div>
                <div className="col-4">
                  <Button 
                    className="w-100 py-3"
                    onClick={() => handleDiscountSelect({ type: 'percentage', value: 10 })}
                    style={{ backgroundColor: '#3a3a3a', border: '1px solid #ffffff', color: '#ffffff' }}
                  >
                    10%
                  </Button>
                </div>
                <div className="col-4">
                  <Button 
                    className="w-100 py-3"
                    onClick={() => handleDiscountSelect({ type: 'percentage', value: 20 })}
                    style={{ backgroundColor: '#3a3a3a', border: '1px solid #ffffff', color: '#ffffff' }}
                  >
                    20%
                  </Button>
                </div>
              </div>
            </div>

            {/* Custom Amount Discount */}
            <div className="col-12">
              <h6 className="mb-3" style={{ color: '#aaaaaa' }}>Custom Amount Discount</h6>
              <div className="row g-2">
                <div className="col-8">
                  <Form.Control
                    type="text"
                    placeholder="Enter amount (€)"
                    value={customDiscountAmount}
                    onChange={(e) => setCustomDiscountAmount(e.target.value)}
                    className="form-control-lg"
                    style={{ backgroundColor: '#3a3a3a', border: '1px solid #4a4a4a', color: '#ffffff' }}
                  />
                </div>
                <div className="col-4">
                  <Button 
                    className="w-100 py-3"
                    onClick={handleCustomDiscountApply}
                    disabled={!customDiscountAmount || parseFloat(customDiscountAmount) <= 0 || parseFloat(customDiscountAmount) > calculateSubtotal()}
                    style={{ backgroundColor: '#3a3a3a', border: '1px solid #ffffff', color: '#ffffff' }}
                  >
                    Apply
                  </Button>
                </div>
              </div>
              <div className="mt-2">
                <small style={{ color: '#aaaaaa' }}>
                  Maximum: €{calculateSubtotal().toFixed(2)}
                </small>
              </div>
            </div>

            {/* Current Cart Summary */}
            <div className="col-12">
              <div className="p-3 rounded" style={{ backgroundColor: '#3a3a3a', color: '#ffffff' }}>
                <h6 className="mb-2" style={{ color: '#ffffff' }}>Current Cart Summary</h6>
                <div className="d-flex justify-content-between" style={{ color: '#ffffff' }}>
                  <span>Subtotal:</span>
                  <span>€{calculateSubtotal().toFixed(2)}</span>
                </div>
                {appliedDiscount && (
                  <>
                    <div className="d-flex justify-content-between" style={{ color: '#ffffff' }}>
                      <span>Discount:</span>
                      <span>-€{calculateDiscountAmount().toFixed(2)}</span>
                    </div>
                    <hr className="my-2" style={{ borderColor: '#4a4a4a' }} />
                    <div className="d-flex justify-content-between fw-bold" style={{ color: '#ffffff' }}>
                      <span>Total:</span>
                      <span>€{calculateTotal().toFixed(2)}</span>
                    </div>
                  </>
                )}
              </div>
            </div>
          </div>
        </Modal.Body>
        <Modal.Footer style={{ backgroundColor: '#1a1a1a', borderTop: '1px solid #2a2a2a' }}>
          {appliedDiscount && (
            <Button 
              onClick={handleRemoveDiscount}
              className="me-auto"
              style={{ backgroundColor: '#3a3a3a', border: '1px solid #ffffff', color: '#ffffff' }}
            >
              <i className="bi bi-x-circle me-1"></i>
              Remove Discount
            </Button>
          )}
          <Button 
            onClick={() => setDiscountDialogOpen(false)}
            style={{ backgroundColor: '#3a3a3a', border: '1px solid #ffffff', color: '#ffffff' }}
          >
            Cancel
          </Button>
        </Modal.Footer>
      </Modal>

      {/* Out of Stock Dialog */}
      <Modal show={outOfStockDialogOpen} onHide={() => setOutOfStockDialogOpen(false)} centered>
        <Modal.Header closeButton style={{ backgroundColor: '#1a1a1a', borderBottom: '1px solid #2a2a2a', color: '#ffffff' }}>
          <Modal.Title style={{ color: '#ffffff' }}>
            <i className="bi bi-exclamation-triangle me-2" style={{ color: '#ffffff' }}></i>
            Out of Stock
          </Modal.Title>
        </Modal.Header>
        <Modal.Body className="text-center p-4" style={{ backgroundColor: '#1a1a1a', color: '#ffffff' }}>
          <div className="mb-4">
            <i className="bi bi-x-circle" style={{ fontSize: '4rem', color: '#ffffff' }}></i>
          </div>
          <h5 className="mb-3" style={{ color: '#ffffff' }}>Item Not Available</h5>
          <p className="mb-4" style={{ color: '#aaaaaa' }}>
            {outOfStockItem?.inCart > 0 ? (
              <>
                Only <strong style={{ color: '#ffffff' }}>{outOfStockItem?.stockQuantity}</strong> of{' '}
                <strong style={{ color: '#ffffff' }}>{outOfStockItem?.name}</strong> in stock, and{' '}
                {outOfStockItem?.inCart} already in the cart.
              </>
            ) : (
              <>
                <strong style={{ color: '#ffffff' }}>{outOfStockItem?.name}</strong> is currently out of stock.
              </>
            )}
            <br />
            Please select a different item or contact the manager to restock.
          </p>
          <div className="d-flex justify-content-center gap-2">
            <Button 
              style={{ backgroundColor: '#2a2a2a', border: '1px solid #333333', color: '#ffffff' }} 
              onClick={() => setOutOfStockDialogOpen(false)}
            >
              <i className="bi bi-check-circle me-1"></i>
              OK
          </Button>
          </div>
        </Modal.Body>
      </Modal>

      {/* Edit Item Dialog */}
      <EditItemDialog
        show={editItemDialogOpen}
        onHide={() => {
          setEditItemDialogOpen(false);
          setItemToEdit(null);
        }}
        itemToEdit={itemToEdit}
        categories={categories}
        onSave={handleSaveEditedItem}
        title="Edit Item"
        isEditMode={true}
      />

      {/* Print Label Confirmation Dialog */}
      <Modal 
        show={printLabelDialogOpen} 
        onHide={() => {
          setPrintLabelDialogOpen(false);
          setItemToPrint(null);
        }}
        centered
        size="sm"
      >
        <Modal.Body className="text-center py-4" style={{ backgroundColor: '#1a1a1a', color: '#ffffff' }}>
          <h6 className="mb-4" style={{ color: '#ffffff' }}>Print label?</h6>
          <div className="d-flex gap-3 justify-content-center">
            <Button 
              onClick={() => {
                setPrintLabelDialogOpen(false);
                setItemToPrint(null);
              }}
              style={{ minWidth: '80px', backgroundColor: '#3a3a3a', border: '1px solid #ffffff', color: '#ffffff' }}
            >
              No
            </Button>
            <Button 
              onClick={handlePrintItemLabel}
              style={{ minWidth: '80px', backgroundColor: '#3a3a3a', border: '1px solid #ffffff', color: '#ffffff' }}
            >
              Yes
            </Button>
          </div>
        </Modal.Body>
      </Modal>

      
      {/* Fullscreen indicator */}
      <FullscreenIndicator />
    </div>
  );
};

export default SalesPage;