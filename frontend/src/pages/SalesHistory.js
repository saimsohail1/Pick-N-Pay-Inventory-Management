import React, { useState, useEffect, useCallback } from "react";
import { Table, Button, Form, Alert, Modal, Spinner, Card } from "react-bootstrap";
import { format } from "date-fns";
import { salesAPI, usersAPI, companySettingsAPI, kitchenOrdersAPI } from "../services/api";
import { useAuth } from "../contexts/AuthContext";
import { printReceiptRaw } from '../utils/printUtils';

const SalesHistory = () => {
  const { user } = useAuth();
  const [sales, setSales] = useState([]);
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  // Use LOCAL date components, never UTC (toISOString would shift across DST).
  const todayLocalISO = (() => {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  })();
  const [selectedDate, setSelectedDate] = useState(todayLocalISO);
  const [selectedUserId, setSelectedUserId] = useState("");
  const isAdminUser = user?.role === "ADMIN";

  const [editDialogOpen, setEditDialogOpen] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [saleToEdit, setSaleToEdit] = useState(null);
  const [saleToDelete, setSaleToDelete] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [removingItem, setRemovingItem] = useState(false);
  const [changingPayment, setChangingPayment] = useState(false);
  const [paymentChangeError, setPaymentChangeError] = useState(null);
  const [companySettings, setCompanySettings] = useState({ companyName: "ADAMS GREEN", address: '' });

  // Payment method filter: "ALL" | "CASH" | "CARD"
  const [paymentFilter, setPaymentFilter] = useState("ALL");

  // Admin-only multi-select / bulk delete
  const [selectedSaleIds, setSelectedSaleIds] = useState([]);
  const [bulkDeleteDialogOpen, setBulkDeleteDialogOpen] = useState(false);
  const [bulkDeleting, setBulkDeleting] = useState(false);
  const [viewMode, setViewMode] = useState("SALES"); // SALES | DISCARDED
  const [discardedOrders, setDiscardedOrders] = useState([]);

  // Helper function to format date as DD/MM/YYYY
  const formatDate = (dateStr) => {
    if (!dateStr) return '';
    const date = new Date(dateStr);
    if (isNaN(date.getTime())) return dateStr;
    const day = String(date.getDate()).padStart(2, '0');
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const year = date.getFullYear();
    return `${day}/${month}/${year}`;
  };

  // ✅ Safe fetch with cleanup - now properly filters by date and user
  const fetchSales = useCallback(async (date, userId) => {
    console.log("[SalesHistory] fetchSales start", { date, userId, isAdminUser });
      setLoading(true);
      setError(null);

    let isMounted = true;
    try {
      let response;

      // Build the day window as LOCAL wall-clock ISO (no timezone suffix).
      // The backend binds these to `LocalDateTime` (no TZ) and stores `sale_date`
      // as local wall-clock, so we MUST NOT go through UTC here — doing so
      // shifts the window by the offset (±1h in Irish summer / BST) and causes
      // Sales History to show the wrong day's transactions.
      // `date` arrives as "YYYY-MM-DD" from the <input type="date"> control.
      const startDateISO = `${date}T00:00:00.000`;
      const endDateISO = `${date}T23:59:59.999`;
      
      if (isAdminUser && userId && userId !== "") {
        // Admin viewing specific user's sales for selected date
        response = await salesAPI.getSalesByUserIdAndDateRange(userId, startDateISO, endDateISO);
      } else if (isAdminUser && (!userId || userId === "")) {
        // Admin viewing all users' sales for selected date
        response = await salesAPI.getSalesByDateRangeForAdmin(startDateISO, endDateISO);
      } else {
        // Regular user viewing their own sales for selected date
        response = await salesAPI.getSalesByUserIdAndDateRange(user?.id, startDateISO, endDateISO);
      }
      
      if (isMounted) {
        // Handle both direct array and response.data structure
        let salesData = Array.isArray(response) ? response : (response.data || []);
        
        // Ensure sales are sorted by date descending (most recent first)
        salesData = salesData.sort((a, b) => {
          const dateA = new Date(a.saleDate);
          const dateB = new Date(b.saleDate);
          return dateB - dateA; // Descending order (newest first)
        });
        
        // For normal users, limit to last 5 transactions (most recent)
        if (!isAdminUser && salesData.length > 5) {
          salesData = salesData.slice(0, 5);
        }
        
        setSales(salesData);
        console.log("[SalesHistory] fetchSales success", salesData);
      }
    } catch (err) {
      if (isMounted) {
        console.error("[SalesHistory] fetchSales error", err);
        setError(err.message || "Failed to fetch sales");
      }
    } finally {
      if (isMounted) setLoading(false);
    }
  }, [isAdminUser, user?.id]);

  const fetchDiscardedOrders = useCallback(async (date, userId) => {
    setLoading(true);
    setError(null);
    try {
      const startDateISO = `${date}T00:00:00.000`;
      const endDateISO = `${date}T23:59:59.999`;

      let performedByUserId = null;
      if (isAdminUser && userId && userId !== "") {
        performedByUserId = userId;
      } else if (!isAdminUser) {
        performedByUserId = user?.id;
      }

      const response = await kitchenOrdersAPI.getDiscarded(startDateISO, endDateISO, performedByUserId);
      const logs = Array.isArray(response) ? response : (response.data || []);
      setDiscardedOrders(logs);
    } catch (err) {
      console.error("[SalesHistory] fetchDiscardedOrders error", err);
      setError(err.message || "Failed to fetch discarded orders");
    } finally {
      setLoading(false);
    }
  }, [isAdminUser, user?.id]);

  // Discarded orders are for admins only; keep everyone else on Sales.
  useEffect(() => {
    if (!isAdminUser && viewMode !== "SALES") {
      setViewMode("SALES");
    }
  }, [isAdminUser, viewMode]);

  // ✅ Fetch sales when filters change
  useEffect(() => {
    if (viewMode === "SALES" || !isAdminUser) {
      fetchSales(selectedDate, selectedUserId);
    } else {
      fetchDiscardedOrders(selectedDate, selectedUserId);
    }
  }, [fetchSales, fetchDiscardedOrders, selectedDate, selectedUserId, viewMode, isAdminUser]);

  // ✅ Fetch company settings on mount
  const fetchCompanySettings = async () => {
    try {
      const response = await companySettingsAPI.get();
      // Handle both response.data and direct response
      const settingsData = response.data || response;
      if (settingsData) {
        setCompanySettings({
          companyName: settingsData.companyName || "ADAMS GREEN",
          address: settingsData.address || ''
        });
      }
    } catch (err) {
      console.error("Failed to fetch company settings:", err);
      // Keep default values on error
    }
  };

  // ✅ Load users once for admin
  useEffect(() => {
    let isMounted = true;
    fetchCompanySettings();
    if (isAdminUser) {
      usersAPI
        .getAll()
        .then((response) => {
          if (isMounted) {
            // Handle both direct array and response.data structure
            const usersData = Array.isArray(response) ? response : (response.data || []);
            setUsers(usersData);
          }
        })
        .catch((err) => {
          if (isMounted) {
            console.error("Failed to fetch users:", err);
            setError("Failed to fetch users");
          }
        });
    }
    return () => {
      isMounted = false;
    };
  }, [isAdminUser]);

  // ✅ Clean modal state when leaving the page
  useEffect(() => {
    return () => {
      console.log("[SalesHistory] cleanup modals");
      setEditDialogOpen(false);
      setDeleteDialogOpen(false);
      setSaleToEdit(null);
      setSaleToDelete(null);
    };
  }, []);

  // --- Handlers ---
  const handleUserChange = (id) => {
    setSelectedUserId(id);
  };

  const handleEditSale = (sale) => {
    console.log("[SalesHistory] handleEditSale", sale);
    setSaleToEdit(sale);
    setEditDialogOpen(true);
  };

  const handleDeleteSale = (sale) => {
    console.log("[SalesHistory] handleDeleteSale", sale);
    setSaleToDelete(sale);
    setDeleteDialogOpen(true);
  };

  const cancelEditSale = () => {
    setPaymentChangeError(null);
    setSaleToEdit(null);
    setEditDialogOpen(false);
  };

  const cancelDeleteSale = () => {
    setSaleToDelete(null);
    setDeleteDialogOpen(false);
  };


  const confirmDeleteSale = async () => {
    if (!saleToDelete) return;
    setDeleting(true);
    try {
      await salesAPI.delete(saleToDelete.id);
      await fetchSales(selectedDate, selectedUserId);
      cancelDeleteSale();
    } catch (err) {
      console.error("Delete failed", err);
      setError("Failed to delete sale");
    } finally {
      setDeleting(false);
    }
  };

  const handleRemoveItem = async (saleId, itemId) => {
    if (!isAdminUser || !saleToEdit || saleToEdit.id !== saleId) return;
    
    setRemovingItem(true);
    try {
      // Create updated sale with item removed
      const updatedSale = {
        ...saleToEdit,
        saleItems: saleToEdit.saleItems.filter(item => item.id !== itemId),
        totalAmount: saleToEdit.saleItems
          .filter(item => item.id !== itemId)
          .reduce((sum, item) => sum + parseFloat(item.totalPrice), 0)
      };
      
      await salesAPI.update(saleId, updatedSale);
      await fetchSales(selectedDate, selectedUserId);
      
      // Update the sale in edit dialog
      setSaleToEdit(updatedSale);
    } catch (err) {
      console.error("Remove item failed", err);
      setError("Failed to remove item");
    } finally {
      setRemovingItem(false);
    }
  };

  const handleChangePaymentMethod = async (method) => {
    if (!saleToEdit || changingPayment) return;
    if ((saleToEdit.paymentMethod || "").toUpperCase() === method) return;

    setChangingPayment(true);
    setPaymentChangeError(null);
    try {
      const response = await salesAPI.updatePaymentMethod(saleToEdit.id, method);
      const updated = response.data || {};
      setSaleToEdit((current) => current && current.id === saleToEdit.id
        ? { ...current, paymentMethod: updated.paymentMethod || method, paymentSplits: updated.paymentSplits || [] }
        : current);
      await fetchSales(selectedDate, selectedUserId);
    } catch (err) {
      console.error("Change payment method failed", err);
      setPaymentChangeError(typeof err.response?.data === "string" ? err.response.data : "Failed to change payment method");
    } finally {
      setChangingPayment(false);
    }
  };

  const handlePrintSale = async (sale) => {
    try {
      let saleToPrint = sale;
      try {
        const full = await salesAPI.getById(sale.id);
        saleToPrint = full.data || full;
      } catch (err) {
        console.error("Failed to refresh sale before print, using list data:", err);
      }

      let currentCompanySettings = companySettings;
      try {
        const response = await companySettingsAPI.get();
        const settingsData = response.data || response;
        if (settingsData) {
          currentCompanySettings = {
            companyName: settingsData.companyName || "ADAMS GREEN",
            address: settingsData.address || ''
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
          // Use logged-in user's name as cashier when printing from SalesHistory
          const cashierName = user?.username || null;
          await printReceiptRaw(
        saleToPrint, 
        currentCompanySettings.companyName, 
            currentCompanySettings.address,
            null, // printerName
            cashierName // cashierName - overrides sale.user?.username
          );
          return;
        } catch (rawPrintError) {
          console.error('❌ Raw ESC/POS print failed:', rawPrintError);
          alert(`Print failed: ${rawPrintError.message || 'Please check printer connection'}`);
          return;
        }
      } else {
        alert('Receipt printing is only available in Electron app');
      }
    } catch (error) {
      console.error('Print error:', error);
      alert('Printing failed. Please check your printer connection and allow popups for this site.');
    }
  };

  const formatTime = (date) => format(new Date(date), "HH:mm");
  const formatDateTime = (date) => format(new Date(date), "dd/MM/yyyy HH:mm");

  // Derived: sales filtered by the selected payment method
  const displayedSales = Array.isArray(sales)
    ? (paymentFilter === "ALL"
        ? sales
        : sales.filter((s) => (s.paymentMethod || "").toUpperCase() === paymentFilter))
    : [];
  const displayedDiscardedOrders = Array.isArray(discardedOrders) ? discardedOrders : [];
  const discardedTotalAmount = displayedDiscardedOrders.reduce(
    (sum, row) => sum + parseFloat(row.totalAmount || 0),
    0
  );

  // Reset selection whenever the underlying list / filters change
  useEffect(() => {
    setSelectedSaleIds((prev) => prev.filter((id) => displayedSales.some((s) => s.id === id)));
  }, [sales, paymentFilter, selectedDate, selectedUserId]);

  const isSaleSelected = (id) => selectedSaleIds.includes(id);

  const toggleSaleSelection = (id) => {
    setSelectedSaleIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const allDisplayedSelected =
    displayedSales.length > 0 && displayedSales.every((s) => selectedSaleIds.includes(s.id));

  const toggleSelectAll = () => {
    if (allDisplayedSelected) {
      setSelectedSaleIds([]);
    } else {
      setSelectedSaleIds(displayedSales.map((s) => s.id));
    }
  };

  const openBulkDeleteDialog = () => {
    if (selectedSaleIds.length === 0) return;
    setBulkDeleteDialogOpen(true);
  };

  const cancelBulkDelete = () => {
    if (bulkDeleting) return;
    setBulkDeleteDialogOpen(false);
  };

  const confirmBulkDelete = async () => {
    if (selectedSaleIds.length === 0) return;
    setBulkDeleting(true);
    try {
      const results = await Promise.allSettled(
        selectedSaleIds.map((id) => salesAPI.delete(id))
      );
      const failed = results.filter((r) => r.status === "rejected");
      if (failed.length > 0) {
        console.error("[SalesHistory] bulk delete partial failures", failed);
        setError(`Failed to delete ${failed.length} of ${selectedSaleIds.length} sales`);
      }
      setSelectedSaleIds([]);
      setBulkDeleteDialogOpen(false);
      await fetchSales(selectedDate, selectedUserId);
    } catch (err) {
      console.error("[SalesHistory] bulk delete failed", err);
      setError("Failed to delete selected sales");
    } finally {
      setBulkDeleting(false);
    }
  };

  const getPaymentMethodBadge = (method) => {
    if (!method) return "-";
    const isCash = method === 'CASH';
    return (
      <span 
        className={`badge px-3 py-2 rounded-pill fw-semibold`}
        style={{ fontSize: '0.85rem', backgroundColor: '#2a2a2a', color: '#ffffff' }}
      >
        <i className={`bi ${isCash ? 'bi-cash' : 'bi-credit-card'} me-1`}></i>
        {method}
      </span>
    );
  };

  return (
    <div style={{
      backgroundColor: '#1a1a1a',
      height: '100vh',
      display: 'flex',
      flexDirection: 'column',
      overflow: 'hidden'
    }}>
      <Card
        className="shadow-sm"
        style={{
          backgroundColor: '#1a1a1a',
          border: '1px solid #2a2a2a',
          flex: 1,
          minHeight: 0,
          display: 'flex',
          flexDirection: 'column'
        }}
      >
        <Card.Header style={{ backgroundColor: '#2a2a2a', borderBottom: '1px solid #333333', color: '#ffffff', flexShrink: 0 }}>
          <h1 className="mb-0 fw-bold" style={{ color: '#ffffff', fontSize: '1.75rem' }}>
            <i className="bi bi-graph-up me-2" style={{ color: '#ffffff' }}></i>
            Sales History
          </h1>
        </Card.Header>
        <Card.Body
          className="p-0"
          style={{
            flex: 1,
            minHeight: 0,
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden'
          }}
        >
      {/* Filters */}
          <div className="p-3 border-bottom" style={{ backgroundColor: '#2a2a2a', flexShrink: 0 }}>
              <div className="row g-3">
                {isAdminUser && (
                  <div className="col-md-4">
                    <label className="form-label fw-semibold" style={{ color: '#ffffff' }}>
                      <i className="bi bi-person me-1"></i>
                      Select User
                    </label>
                    <Form.Select
                      value={selectedUserId}
                      onChange={(e) => handleUserChange(e.target.value)}
                      className="form-select-lg"
                      style={{ borderRadius: '10px', backgroundColor: '#3a3a3a', border: '1px solid #4a4a4a', color: '#ffffff' }}
                    >
                      <option value="">All Users</option>
                      {Array.isArray(users) && users.map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.username}
                        </option>
                      ))}
                    </Form.Select>
                  </div>
                )}
                {!isAdminUser && (
                  <div className="col-md-4">
                    <label className="form-label fw-semibold" style={{ color: '#ffffff' }}>
                      <i className="bi bi-person me-1"></i>
                      User
                    </label>
                    <Form.Control
                      type="text"
                      value={user?.username || "Current User"}
                      className="form-control-lg"
                      style={{ borderRadius: '10px', backgroundColor: '#3a3a3a', border: '1px solid #4a4a4a', color: '#ffffff' }}
                      disabled
                    />
                  </div>
                )}
                <div className="col-md-4">
                  <label className="form-label fw-semibold" style={{ color: '#ffffff' }}>
                    <i className="bi bi-calendar3 me-1"></i>
                    Select Date
                  </label>
                  <input
                    type="date"
                    value={selectedDate}
                    onChange={(e) => setSelectedDate(e.target.value)}
                    className="form-control form-control-lg"
                    style={{ borderRadius: '10px', backgroundColor: '#3a3a3a', border: '1px solid #4a4a4a', color: '#ffffff' }}
                  />
          </div>
                <div className="col-md-4">
                  <label className="form-label fw-semibold" style={{ color: '#ffffff' }}>
                    <i className="bi bi-credit-card me-1"></i>
                    Payment Method
                  </label>
                  <Form.Select
                    value={paymentFilter}
                    onChange={(e) => setPaymentFilter(e.target.value)}
                    className="form-select-lg"
                    style={{ borderRadius: '10px', backgroundColor: '#3a3a3a', border: '1px solid #4a4a4a', color: '#ffffff' }}
                  >
                    <option value="ALL">All Payments</option>
                    <option value="CASH">Cash</option>
                    <option value="CARD">Card</option>
                  </Form.Select>
                </div>
        </div>
      </div>

      {/* Error */}
          {error && <Alert variant="danger" className="m-3" style={{ backgroundColor: '#3a3a3a', border: '1px solid #ffffff', color: '#ffffff', flexShrink: 0 }}>{error}</Alert>}

      {/* Transactions section: toolbar stays fixed, inner area scrolls */}
          <div
            className="p-3"
            style={{
              backgroundColor: '#2a2a2a',
              flex: 1,
              minHeight: 0,
              display: 'flex',
              flexDirection: 'column',
              overflow: 'hidden'
            }}
          >
            <div className="d-flex justify-content-between align-items-center mb-3" style={{ flexShrink: 0 }}>
              <h6 className="mb-0" style={{ color: '#ffffff' }}>
              <i className="bi bi-list-ul me-2"></i>
              {viewMode === "SALES" ? "Sales Transactions" : "Discarded Orders"}
              {viewMode === "SALES" && paymentFilter !== "ALL" && (
                <span className="ms-2 badge rounded-pill px-3 py-2 fw-semibold" style={{ backgroundColor: '#3a3a3a', color: '#ffffff', fontSize: '0.75rem' }}>
                  <i className={`bi ${paymentFilter === 'CASH' ? 'bi-cash' : 'bi-credit-card'} me-1`}></i>
                  {paymentFilter}
                </span>
              )}
            </h6>
              <div className="d-flex align-items-center gap-3">
                {viewMode === "SALES" && isAdminUser && selectedSaleIds.length > 0 && (
                  <Button
                    onClick={openBulkDeleteDialog}
                    disabled={bulkDeleting}
                    style={{
                      backgroundColor: '#3a3a3a',
                      border: '1px solid #ffffff',
                      color: '#ffffff',
                      borderRadius: '8px'
                    }}
                  >
                    <i className="bi bi-trash me-1"></i>
                    Delete Selected ({selectedSaleIds.length})
                  </Button>
                )}
                {isAdminUser && (
                <div className="btn-group" role="group">
                  <Button
                    size="sm"
                    onClick={() => setViewMode("SALES")}
                    style={{
                      backgroundColor: viewMode === "SALES" ? '#3a3a3a' : '#1a1a1a',
                      border: '1px solid #ffffff',
                      color: '#ffffff'
                    }}
                  >
                    Sales
                  </Button>
                  <Button
                    size="sm"
                    onClick={() => setViewMode("DISCARDED")}
                    style={{
                      backgroundColor: viewMode === "DISCARDED" ? '#3a3a3a' : '#1a1a1a',
                      border: '1px solid #ffffff',
                      color: '#ffffff'
                    }}
                  >
                    Discarded
                  </Button>
                </div>
                )}
                <small style={{ color: '#aaaaaa' }}>
                  <i className="bi bi-calendar3 me-1"></i>
                  {formatDate(selectedDate)}
                  {isAdminUser && selectedUserId && (
                    <span className="ms-2">
                      <i className="bi bi-person me-1"></i>
                      {users.find(u => u.id == selectedUserId)?.username || 'Selected User'}
                    </span>
                  )}
                  {isAdminUser && !selectedUserId && (
                    <span className="ms-2">
                      <i className="bi bi-people me-1"></i>
                      All Users
                    </span>
                  )}
                </small>
              </div>
            </div>
          <div
            className="table-responsive"
            style={{
              flex: 1,
              minHeight: 0,
              overflowY: 'auto',
              overflowX: 'auto',
              backgroundColor: '#2a2a2a'
            }}
          >
            {loading ? (
              <div className="d-flex justify-content-center align-items-center" style={{ height: '100%', minHeight: '200px' }}>
                <Spinner animation="border" style={{ color: '#ffffff' }} />
              </div>
            ) : viewMode === "SALES" && displayedSales.length === 0 ? (
              <div className="d-flex flex-column justify-content-center align-items-center text-center py-5" style={{ height: '100%', minHeight: '200px', color: '#ffffff' }}>
                <i className="bi bi-inbox" style={{ fontSize: '4rem', color: '#aaaaaa' }}></i>
                <h5 className="mt-3 mb-2" style={{ color: '#aaaaaa' }}>No Sales Found</h5>
                <p className="mb-0" style={{ color: '#aaaaaa' }}>
                  {sales.length === 0
                    ? "No sales transactions found for the selected date and user."
                    : `No ${paymentFilter === 'CASH' ? 'cash' : 'card'} transactions for the selected date and user.`}
                </p>
              </div>
            ) : viewMode === "DISCARDED" && displayedDiscardedOrders.length === 0 ? (
              <div className="d-flex flex-column justify-content-center align-items-center text-center py-5" style={{ height: '100%', minHeight: '200px', color: '#ffffff' }}>
                <i className="bi bi-archive" style={{ fontSize: '4rem', color: '#aaaaaa' }}></i>
                <h5 className="mt-3 mb-2" style={{ color: '#aaaaaa' }}>No Discarded Orders</h5>
                <p className="mb-0" style={{ color: '#aaaaaa' }}>
                  No deleted or cleared orders found for the selected date and user.
                </p>
              </div>
            ) : viewMode === "DISCARDED" ? (
              <>
                <div className="mb-3 d-flex justify-content-between align-items-center">
                  <small style={{ color: '#aaaaaa' }}>
                    Records: {displayedDiscardedOrders.length}
                  </small>
                  <small style={{ color: '#ffffff', fontWeight: 600 }}>
                    Total Discarded Amount: €{discardedTotalAmount.toFixed(2)}
                  </small>
                </div>
                <Table hover className="mb-0">
                  <thead
                    style={{
                      backgroundColor: '#2a2a2a',
                      color: '#ffffff',
                      position: 'sticky',
                      top: 0,
                      zIndex: 2,
                      boxShadow: 'inset 0 -1px 0 #333333'
                    }}
                  >
                    <tr>
                      <th className="border-0 py-3 px-4 fw-semibold" style={{ color: '#ffffff' }}>#</th>
                      <th className="border-0 py-3 px-4 fw-semibold" style={{ color: '#ffffff' }}>Time</th>
                      <th className="border-0 py-3 px-4 fw-semibold" style={{ color: '#ffffff' }}>Order</th>
                      <th className="border-0 py-3 px-4 fw-semibold" style={{ color: '#ffffff' }}>Action</th>
                      <th className="border-0 py-3 px-4 fw-semibold text-center" style={{ color: '#ffffff' }}>Items</th>
                      <th className="border-0 py-3 px-4 fw-semibold" style={{ color: '#ffffff' }}>Type</th>
                      <th className="border-0 py-3 px-4 fw-semibold text-end" style={{ color: '#ffffff' }}>Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {displayedDiscardedOrders.map((row, index) => (
                      <tr key={row.id} className="border-bottom" style={{ backgroundColor: '#2a2a2a', color: '#ffffff' }}>
                        <td className="py-3 px-4">{index + 1}</td>
                        <td className="py-3 px-4">{formatDateTime(row.discardedAt)}</td>
                        <td className="py-3 px-4">#{row.displayOrderNo || row.kitchenOrderId}</td>
                        <td className="py-3 px-4">{row.actionType}</td>
                        <td className="py-3 px-4 text-center">{row.itemCount || 0}</td>
                        <td className="py-3 px-4">{row.orderType === 'EAT_IN' ? 'Eat In' : 'Takeaway'}</td>
                        <td className="py-3 px-4 text-end fw-bold">€{parseFloat(row.totalAmount || 0).toFixed(2)}</td>
                      </tr>
                    ))}
                  </tbody>
                </Table>
              </>
            ) : (
            <Table hover className="mb-0">
              <thead
                style={{
                  backgroundColor: '#2a2a2a',
                  color: '#ffffff',
                  position: 'sticky',
                  top: 0,
                  zIndex: 2,
                  boxShadow: 'inset 0 -1px 0 #333333'
                }}
              >
                <tr>
                  {isAdminUser && (
                    <th className="border-0 py-3 px-4 fw-semibold text-center" style={{ color: '#ffffff', width: '50px' }}>
                      <Form.Check
                        type="checkbox"
                        checked={allDisplayedSelected}
                        onChange={toggleSelectAll}
                        disabled={displayedSales.length === 0}
                        title="Select all"
                      />
                    </th>
                  )}
                  <th className="border-0 py-3 px-4 fw-semibold" style={{ color: '#ffffff' }}>#</th>
                  <th className="border-0 py-3 px-4 fw-semibold" style={{ color: '#ffffff' }}>
                    <i className="bi bi-clock me-1"></i>
                    Time
                  </th>
                  <th className="border-0 py-3 px-4 fw-semibold" style={{ color: '#ffffff' }}>
                    <i className="bi bi-credit-card me-1"></i>
                    Payment
                  </th>
                  <th className="border-0 py-3 px-4 fw-semibold" style={{ color: '#ffffff' }}>
                    <i className="bi bi-currency-euro me-1"></i>
                    Total
                  </th>
                  <th className="border-0 py-3 px-4 fw-semibold text-center" style={{ color: '#ffffff' }}>
                    <i className="bi bi-gear me-1"></i>
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody>
                {displayedSales.map((sale, index) => (
                  <tr key={sale.id} className="border-bottom" style={{ backgroundColor: '#2a2a2a', color: '#ffffff' }}>
                    {isAdminUser && (
                      <td className="py-3 px-4 text-center">
                        <Form.Check
                          type="checkbox"
                          checked={isSaleSelected(sale.id)}
                          onChange={() => toggleSaleSelection(sale.id)}
                          title="Select sale"
                        />
                      </td>
                    )}
                    <td className="py-3 px-4">
                      <span className="badge rounded-pill px-3 py-2 fw-semibold" style={{ backgroundColor: '#3a3a3a', color: '#ffffff' }}>
                        {index + 1}
                      </span>
                    </td>
                    <td className="py-3 px-4">
                      <div className="d-flex align-items-center">
                        <i className="bi bi-clock me-2" style={{ color: '#aaaaaa' }}></i>
                        <span className="fw-medium" style={{ color: '#ffffff' }}>{formatTime(sale.saleDate)}</span>
                      </div>
                    </td>
                    <td className="py-3 px-4">{getPaymentMethodBadge(sale.paymentMethod)}</td>
                    <td className="py-3 px-4">
                      <span className="fw-bold fs-5" style={{ color: '#ffffff' }}>€{parseFloat(sale.totalAmount || 0).toFixed(2)}</span>
                    </td>
                    <td className="py-3 px-4 text-center">
                      <div className="btn-group" role="group">
                        <Button 
                          onClick={() => handleEditSale(sale)}
                          className="me-1"
                          style={{ 
                            width: '60px',
                            height: '60px',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            padding: '0',
                            backgroundColor: '#3a3a3a',
                            border: '1px solid #ffffff',
                            color: '#ffffff'
                          }}
                          title="Edit Sale"
                        >
                          <i className="bi bi-pencil" style={{ fontSize: '20px' }}></i>
                        </Button>
                        <Button 
                          onClick={() => handlePrintSale(sale)}
                          className="me-1"
                          style={{ 
                            width: '60px',
                            height: '60px',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            padding: '0',
                            backgroundColor: '#3a3a3a',
                            border: '1px solid #ffffff',
                            color: '#ffffff'
                          }}
                          title="Print Receipt"
                        >
                          <i className="bi bi-printer" style={{ fontSize: '20px' }}></i>
                        </Button>
                        {isAdminUser && (
                          <Button 
                            onClick={() => handleDeleteSale(sale)}
                            style={{ 
                              width: '60px',
                              height: '60px',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              padding: '0',
                              backgroundColor: '#3a3a3a',
                              border: '1px solid #ffffff',
                              color: '#ffffff'
                            }}
                            title="Delete Sale"
                          >
                            <i className="bi bi-trash" style={{ fontSize: '20px' }}></i>
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </Table>
            )}
          </div>
        </div>
        </Card.Body>
      </Card>

      {/* Edit Modal */}
      <Modal show={editDialogOpen} onHide={cancelEditSale} size="lg">
        <Modal.Header closeButton style={{ backgroundColor: '#1a1a1a', borderBottom: '1px solid #2a2a2a', color: '#ffffff' }}>
          <Modal.Title style={{ color: '#ffffff' }}>
            <i className="bi bi-pencil-square me-2" style={{ color: '#ffffff' }}></i>
            Edit Sale #{saleToEdit?.id}
          </Modal.Title>
        </Modal.Header>
        <Modal.Body style={{ backgroundColor: '#1a1a1a', color: '#ffffff' }}>
          {saleToEdit && (
            <div>
              <div className="row mb-4">
                <div className="col-md-4">
                  <div className="d-flex align-items-center mb-2">
                    <i className="bi bi-calendar3 me-2" style={{ color: '#ffffff' }}></i>
                    <strong style={{ color: '#ffffff' }}>Sale Date:</strong>
                  </div>
                  <p className="ms-4 mb-0" style={{ color: '#ffffff' }}>{formatDate(saleToEdit.saleDate)} {formatTime(saleToEdit.saleDate)}</p>
                </div>
                <div className="col-md-4">
                  <div className="d-flex align-items-center mb-2">
                    <i className="bi bi-credit-card me-2" style={{ color: '#ffffff' }}></i>
                    <strong style={{ color: '#ffffff' }}>Payment Method:</strong>
                  </div>
                  <div className="ms-4 d-flex gap-2">
                    {["CASH", "CARD"].map((method) => {
                      const active = (saleToEdit.paymentMethod || "").toUpperCase() === method;
                      return (
                        <Button
                          key={method}
                          onClick={() => handleChangePaymentMethod(method)}
                          disabled={changingPayment}
                          style={{
                            minWidth: '90px',
                            height: '48px',
                            fontWeight: 600,
                            backgroundColor: active ? '#ffffff' : '#3a3a3a',
                            color: active ? '#1a1a1a' : '#ffffff',
                            border: '1px solid #ffffff'
                          }}
                          title={active ? `Paid by ${method.toLowerCase()}` : `Change to ${method.toLowerCase()}`}
                        >
                          <i className={`bi ${method === 'CASH' ? 'bi-cash' : 'bi-credit-card'} me-1`}></i>
                          {method === 'CASH' ? 'Cash' : 'Card'}
                        </Button>
                      );
                    })}
                  </div>
                  {(saleToEdit.paymentMethod || "").toUpperCase() === "SPLIT" && (
                    <small className="ms-4 d-block mt-2" style={{ color: '#aaaaaa' }}>
                      Split payment
                      {Array.isArray(saleToEdit.paymentSplits) && saleToEdit.paymentSplits.length > 0 && (
                        <> ({saleToEdit.paymentSplits.map((p) => `${p.paymentMethod} €${parseFloat(p.amount || 0).toFixed(2)}`).join(' / ')})</>
                      )}
                      . Choosing Cash or Card moves the whole sale to that method.
                    </small>
                  )}
                  {changingPayment && (
                    <small className="ms-4 d-block mt-2" style={{ color: '#aaaaaa' }}>
                      <Spinner animation="border" size="sm" className="me-1" /> Saving…
                    </small>
                  )}
                  {paymentChangeError && (
                    <small className="ms-4 d-block mt-2" style={{ color: '#ff6b6b' }}>{paymentChangeError}</small>
                  )}
                </div>
                <div className="col-md-4">
                  <div className="d-flex align-items-center mb-2">
                    <i className="bi bi-currency-euro me-2" style={{ color: '#ffffff' }}></i>
                    <strong style={{ color: '#ffffff' }}>Total Amount:</strong>
                  </div>
                  <p className="ms-4 mb-0 fw-bold fs-5" style={{ color: '#ffffff' }}>€{parseFloat(saleToEdit.totalAmount || 0).toFixed(2)}</p>
                </div>
              </div>
              
              <div className="d-flex align-items-center mb-3">
                <i className="bi bi-list-ul me-2" style={{ color: '#ffffff' }}></i>
                <h6 className="mb-0" style={{ color: '#ffffff' }}>Items in this sale:</h6>
              </div>
              <div className="table-responsive">
                <Table striped hover size="sm">
                  <thead style={{ backgroundColor: '#2a2a2a', color: '#ffffff' }}>
                    <tr>
                      <th className="border-0 py-3 px-4 fw-semibold" style={{ color: '#ffffff' }}>
                        <i className="bi bi-box me-1"></i>
                        Item
                      </th>
                      <th className="border-0 py-3 px-4 fw-semibold" style={{ color: '#ffffff' }}>
                        <i className="bi bi-hash me-1"></i>
                        Quantity
                      </th>
                      <th className="border-0 py-3 px-4 fw-semibold" style={{ color: '#ffffff' }}>
                        <i className="bi bi-tag me-1"></i>
                        Price
                      </th>
                      <th className="border-0 py-3 px-4 fw-semibold" style={{ color: '#ffffff' }}>
                        <i className="bi bi-currency-euro me-1"></i>
                        Total
                      </th>
                      {isAdminUser && (
                        <th className="border-0 py-3 px-4 fw-semibold text-center" style={{ color: '#ffffff' }}>
                          <i className="bi bi-gear me-1"></i>
                          Action
                        </th>
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {Array.isArray(saleToEdit.saleItems) && saleToEdit.saleItems.map((item) => (
                      <tr key={item.id} className="border-bottom" style={{ backgroundColor: '#2a2a2a', color: '#ffffff' }}>
                        <td className="py-3 px-4">
                          <div className="d-flex align-items-center">
                            <i className="bi bi-box me-2" style={{ color: '#aaaaaa' }}></i>
                            <span className="fw-medium" style={{ color: '#ffffff' }}>{item.itemName}</span>
                          </div>
                        </td>
                        <td className="py-3 px-4">
                          <span className="badge rounded-pill px-3 py-2 fw-semibold" style={{ backgroundColor: '#3a3a3a', color: '#ffffff' }}>
                            {item.quantity}
                          </span>
                        </td>
                        <td className="py-3 px-4">
                          <span className="fw-medium" style={{ color: '#ffffff' }}>€{parseFloat(item.unitPrice || 0).toFixed(2)}</span>
                        </td>
                        <td className="py-3 px-4">
                          <span className="fw-bold" style={{ color: '#ffffff' }}>€{parseFloat(item.totalPrice || 0).toFixed(2)}</span>
                        </td>
                        {isAdminUser && (
                          <td className="py-3 px-4 text-center">
                            <Button
                              size="sm"
                              onClick={() => handleRemoveItem(saleToEdit.id, item.id)}
                              disabled={removingItem}
                              style={{ 
                                borderRadius: '8px',
                                borderWidth: '2px',
                                width: '40px',
                                height: '40px',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                padding: '0',
                                backgroundColor: '#3a3a3a',
                                border: '1px solid #ffffff',
                                color: '#ffffff'
                              }}
                              title="Remove Item"
                            >
                              {removingItem ? (
                                <Spinner size="sm" />
                              ) : (
                                <i className="bi bi-trash" style={{ fontSize: '14px' }}></i>
                              )}
                            </Button>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </Table>
              </div>
              
              {Array.isArray(saleToEdit.saleItems) && saleToEdit.saleItems.length === 0 && (
                <div className="text-center py-4" style={{ color: '#aaaaaa' }}>
                  <i className="bi bi-inbox fs-1 mb-3 d-block" style={{ color: '#aaaaaa' }}></i>
                  <p className="mb-0" style={{ color: '#aaaaaa' }}>No items in this sale</p>
                </div>
              )}
            </div>
          )}
        </Modal.Body>
        <Modal.Footer style={{ backgroundColor: '#1a1a1a', borderTop: '1px solid #2a2a2a' }}>
          <Button onClick={cancelEditSale} style={{ backgroundColor: '#3a3a3a', border: '1px solid #ffffff', color: '#ffffff' }}>
            <i className="bi bi-x-circle me-1"></i>
            Close
          </Button>
        </Modal.Footer>
      </Modal>

      {/* Delete Modal */}
      <Modal show={deleteDialogOpen} onHide={cancelDeleteSale}>
        <Modal.Header closeButton style={{ backgroundColor: '#1a1a1a', borderBottom: '1px solid #2a2a2a', color: '#ffffff' }}>
          <Modal.Title style={{ color: '#ffffff' }}>Delete Sale</Modal.Title>
        </Modal.Header>
        <Modal.Body style={{ backgroundColor: '#1a1a1a', color: '#ffffff' }}>
          {saleToDelete && <div style={{ color: '#ffffff' }}>Delete sale #{saleToDelete.id}?</div>}
        </Modal.Body>
        <Modal.Footer style={{ backgroundColor: '#1a1a1a', borderTop: '1px solid #2a2a2a' }}>
          <Button onClick={cancelDeleteSale} style={{ backgroundColor: '#3a3a3a', border: '1px solid #ffffff', color: '#ffffff' }}>Cancel</Button>
          <Button onClick={confirmDeleteSale} disabled={deleting} style={{ backgroundColor: '#3a3a3a', border: '1px solid #ffffff', color: '#ffffff' }}>
            Delete
          </Button>
        </Modal.Footer>
      </Modal>

      {/* Bulk Delete Modal (admin only) */}
      <Modal show={bulkDeleteDialogOpen} onHide={cancelBulkDelete}>
        <Modal.Header closeButton style={{ backgroundColor: '#1a1a1a', borderBottom: '1px solid #2a2a2a', color: '#ffffff' }}>
          <Modal.Title style={{ color: '#ffffff' }}>
            <i className="bi bi-exclamation-triangle me-2"></i>
            Delete Selected Sales
          </Modal.Title>
        </Modal.Header>
        <Modal.Body style={{ backgroundColor: '#1a1a1a', color: '#ffffff' }}>
          <div style={{ color: '#ffffff' }}>
            Are you sure you want to delete <strong>{selectedSaleIds.length}</strong> selected sale{selectedSaleIds.length === 1 ? '' : 's'}?
            <div className="mt-2" style={{ color: '#aaaaaa', fontSize: '0.9rem' }}>
              This action cannot be undone.
            </div>
          </div>
        </Modal.Body>
        <Modal.Footer style={{ backgroundColor: '#1a1a1a', borderTop: '1px solid #2a2a2a' }}>
          <Button onClick={cancelBulkDelete} disabled={bulkDeleting} style={{ backgroundColor: '#3a3a3a', border: '1px solid #ffffff', color: '#ffffff' }}>
            Cancel
          </Button>
          <Button onClick={confirmBulkDelete} disabled={bulkDeleting} style={{ backgroundColor: '#3a3a3a', border: '1px solid #ffffff', color: '#ffffff' }}>
            {bulkDeleting ? (
              <>
                <Spinner size="sm" animation="border" className="me-2" />
                Deleting...
              </>
            ) : (
              <>
                <i className="bi bi-trash me-1"></i>
                Delete {selectedSaleIds.length}
              </>
            )}
          </Button>
        </Modal.Footer>
      </Modal>
    </div>
  );
};

export default SalesHistory;
