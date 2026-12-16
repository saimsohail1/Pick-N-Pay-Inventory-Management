-- ============================================
-- Inventory System - New Installation Database Setup
--
-- Creates the database and schema for a NEW till (mobile branch).
-- Matches the tables the backend expects (Spring Boot / Hibernate entities),
-- so no migration scripts are needed afterwards.
--
-- Run with psql (needs psql because of \gexec and \c):
--   psql -U postgres -f database-setup.sql
--   Windows: "C:\Program Files\PostgreSQL\16\bin\psql" -U postgres -f database-setup.sql
--
-- SAFE TO RE-RUN: it stops without changing anything if the database
-- already has tables. It never drops tables or deletes data.
--
-- Default login after setup:  admin / admin123  (change it after first login)
-- ============================================

\set ON_ERROR_STOP on

-- ============================================
-- 1. CREATE DATABASE (if it does not exist) AND CONNECT
-- ============================================

SELECT 'CREATE DATABASE picknpay_inventory'
WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'picknpay_inventory')\gexec

\c picknpay_inventory

-- ============================================
-- 2. REFUSE TO RUN ON A DATABASE THAT IS ALREADY SET UP
-- ============================================

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.tables
               WHERE table_schema = 'public' AND table_name IN ('users', 'sales', 'items')) THEN
        RAISE EXCEPTION 'picknpay_inventory already contains tables. This script is for new installations only; nothing was changed.';
    END IF;
END $$;

BEGIN;

-- ============================================
-- 3. TABLES
-- ============================================

CREATE TABLE users (
    id BIGSERIAL PRIMARY KEY,
    username VARCHAR(50) NOT NULL UNIQUE,
    email VARCHAR(100) NOT NULL UNIQUE,
    password VARCHAR(255) NOT NULL,                 -- BCrypt hash
    full_name VARCHAR(100) NOT NULL,
    role VARCHAR(10) NOT NULL CHECK (role IN ('ADMIN', 'USER')),
    is_active BOOLEAN NOT NULL DEFAULT true,
    hourly_pay_rate DECIMAL(10,2),                  -- optional, used by the attendance pay report
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE company_settings (
    id BIGSERIAL PRIMARY KEY,
    company_name VARCHAR(255) NOT NULL DEFAULT 'Inventory System',
    address TEXT,
    eircode VARCHAR(10),
    vat_number VARCHAR(50),
    phone VARCHAR(20),
    website VARCHAR(255),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE categories (
    id BIGSERIAL PRIMARY KEY,
    name VARCHAR(255) NOT NULL UNIQUE,
    description VARCHAR(500),
    is_active BOOLEAN DEFAULT true,
    display_on_pos BOOLEAN DEFAULT true,
    vat_rate DECIMAL(5,2) NOT NULL DEFAULT 23.00,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE items (
    id BIGSERIAL PRIMARY KEY,
    name VARCHAR(255) NOT NULL,
    description VARCHAR(500),
    price DECIMAL(10,2) NOT NULL CHECK (price >= 0),
    stock_quantity INTEGER NOT NULL DEFAULT 0,
    barcode VARCHAR(255) UNIQUE,                    -- NULL allowed for items without a barcode
    vat_rate DECIMAL(5,2) NOT NULL DEFAULT 23.00,
    batch_id VARCHAR(255),
    general_expiry_date DATE,
    category_id BIGINT REFERENCES categories(id) ON DELETE SET NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE batches (
    id BIGSERIAL PRIMARY KEY,
    product_id BIGINT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
    batch_id VARCHAR(255) NOT NULL,
    expiry_date DATE,
    manufacture_date DATE,
    quantity INTEGER NOT NULL DEFAULT 0,
    received_date DATE,
    supplier_id VARCHAR(255),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (product_id, batch_id)
);

-- One row per sale. A split payment is ONE sale with payment_method = 'SPLIT'
-- and its cash/card parts stored in sale_payments.
CREATE TABLE sales (
    id BIGSERIAL PRIMARY KEY,
    total_amount DECIMAL(10,2) NOT NULL CHECK (total_amount >= 0),
    subtotal_amount DECIMAL(10,2),
    discount_amount DECIMAL(10,2) DEFAULT 0,
    discount_type VARCHAR(20),
    discount_value DECIMAL(10,2),
    sale_date TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    payment_method VARCHAR(10) NOT NULL CHECK (payment_method IN ('CASH', 'CARD', 'SPLIT')),
    user_id BIGINT REFERENCES users(id) ON DELETE SET NULL,   -- sales are kept if the user is deleted
    notes VARCHAR(1000),
    selected_vat_rate DECIMAL(5,2)
);

CREATE TABLE sale_items (
    id BIGSERIAL PRIMARY KEY,
    sale_id BIGINT NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
    item_id BIGINT REFERENCES items(id) ON DELETE SET NULL,   -- NULL for quick sales / deleted items
    item_name VARCHAR(255) NOT NULL,                          -- copied at sale time, kept after item deletion
    item_barcode VARCHAR(255),
    quantity INTEGER NOT NULL CHECK (quantity > 0),
    unit_price DECIMAL(10,2) NOT NULL CHECK (unit_price >= 0),
    total_price DECIMAL(10,2) NOT NULL CHECK (total_price >= 0),
    batch_id VARCHAR(255),
    vat_rate DECIMAL(5,2) NOT NULL DEFAULT 23.00,
    vat_amount DECIMAL(10,2) NOT NULL DEFAULT 0,
    price_excluding_vat DECIMAL(10,2) NOT NULL DEFAULT 0
);

-- Cash/card parts of a SPLIT sale.
CREATE TABLE sale_payments (
    id BIGSERIAL PRIMARY KEY,
    sale_id BIGINT NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
    payment_method VARCHAR(10) NOT NULL CHECK (payment_method IN ('CASH', 'CARD')),
    amount DECIMAL(10,2) NOT NULL CHECK (amount > 0),
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Several clock-in/out entries per user per day are allowed.
CREATE TABLE attendances (
    id BIGSERIAL PRIMARY KEY,
    user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    attendance_date DATE NOT NULL,
    time_in TIME NOT NULL,
    time_out TIME,                                  -- NULL while clocked in
    total_hours DECIMAL(5,2),
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- ============================================
-- 4. INDEXES
-- ============================================

CREATE INDEX idx_users_role ON users(role);
CREATE INDEX idx_items_name ON items(name);
CREATE INDEX idx_items_category_id ON items(category_id);
CREATE INDEX idx_batches_product_id ON batches(product_id);
CREATE INDEX idx_batches_expiry_date ON batches(expiry_date);
CREATE INDEX idx_sales_date ON sales(sale_date);
CREATE INDEX idx_sales_user_id ON sales(user_id);
CREATE INDEX idx_sales_payment_method ON sales(payment_method);
CREATE INDEX idx_sale_items_sale_id ON sale_items(sale_id);
CREATE INDEX idx_sale_items_item_id ON sale_items(item_id);
CREATE INDEX idx_sale_payments_sale_id ON sale_payments(sale_id);
CREATE INDEX idx_attendances_user_date ON attendances(user_id, attendance_date);
CREATE INDEX idx_attendances_date ON attendances(attendance_date);

-- ============================================
-- 5. KEEP updated_at CURRENT
-- ============================================

CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = CURRENT_TIMESTAMP;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER update_users_updated_at BEFORE UPDATE ON users FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER update_company_settings_updated_at BEFORE UPDATE ON company_settings FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER update_categories_updated_at BEFORE UPDATE ON categories FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER update_items_updated_at BEFORE UPDATE ON items FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER update_batches_updated_at BEFORE UPDATE ON batches FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER update_sale_payments_updated_at BEFORE UPDATE ON sale_payments FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER update_attendances_updated_at BEFORE UPDATE ON attendances FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- ============================================
-- 6. STARTING DATA
-- ============================================

-- Admin login: admin / admin123 (BCrypt hash)
INSERT INTO users (username, email, password, full_name, role, is_active) VALUES
('admin', 'admin@example.com', '$2a$10$Zsk8XbjYk3FiVDKjrCKu.O9KrtQ1985FD2Qw4FsdMWt4GjCSIB5j6', 'System Administrator', 'ADMIN', true);

-- Shop details: fill in from Settings in the app (they print on receipts).
INSERT INTO company_settings (company_name, address, eircode, vat_number, phone, website) VALUES
('Inventory System', '', '', '', '', '');

-- Quick Sale category (also stops the app adding sample products on first start).
INSERT INTO categories (name, description, is_active, display_on_pos, vat_rate) VALUES
('Quick Sale', 'Quick sale items without a specific category', true, true, 23.00);

COMMIT;

-- ============================================
-- 7. SUMMARY
-- ============================================

SELECT table_name AS "Tables created" FROM information_schema.tables
WHERE table_schema = 'public' ORDER BY table_name;

SELECT username, role, is_active FROM users;
SELECT company_name FROM company_settings;

\echo '============================================'
\echo 'Inventory System database ready: picknpay_inventory'
\echo 'Login: admin / admin123  (change it after first login)'
\echo 'Next: start the app, then set shop details in Settings.'
\echo '============================================'
