-- 0003: second normal form (2NF).
--
-- Rule: in a table with a composite key, every other column depends on the whole key.
-- The key of staging.sales_1nf is (org_id, order_no, product_name). Broken by:
--   order_date, customer_name, customer_email, customer_city: need only the order.
--   category: needs only the product.
-- Kept: quantity and unit_price need both (this product, in this order, at that day's price).
-- Fix: split into orders, products and order items.

CREATE TABLE staging.orders_2nf (
  org_id         text    NOT NULL,
  order_no       integer NOT NULL,
  order_date     date    NOT NULL,
  customer_name  text    NOT NULL,
  customer_email text    NOT NULL,
  customer_city  text    NOT NULL,
  PRIMARY KEY (org_id, order_no)
);

-- DISTINCT keeps one copy of each repeated row. If one order had two different
-- customers, two rows would remain and the primary key would stop the migration.
INSERT INTO staging.orders_2nf
SELECT DISTINCT org_id, order_no, order_date, customer_name, customer_email, customer_city
FROM staging.sales_1nf;

CREATE TABLE staging.products_2nf (
  org_id       text          NOT NULL,
  product_name text          NOT NULL,
  category     text          NOT NULL,
  list_price   numeric(12,2) NOT NULL CHECK (list_price >= 0), -- today's catalog price
  PRIMARY KEY (org_id, product_name)
);

-- The sheet has no price list, so take each product's most recent sale price as today's price.
-- DISTINCT ON keeps the first row per product, and ORDER BY makes that the newest one.
INSERT INTO staging.products_2nf
SELECT DISTINCT ON (org_id, product_name) org_id, product_name, category, unit_price
FROM staging.sales_1nf
ORDER BY org_id, product_name, order_date DESC, order_no DESC;

CREATE TABLE staging.order_items_2nf (
  org_id       text          NOT NULL,
  order_no     integer       NOT NULL,
  product_name text          NOT NULL,
  unit_price   numeric(12,2) NOT NULL CHECK (unit_price >= 0), -- the price on the day of the sale
  quantity     integer       NOT NULL CHECK (quantity > 0),
  PRIMARY KEY (org_id, order_no, product_name),
  -- Foreign keys: every item must point to an order and a product that exist.
  FOREIGN KEY (org_id, order_no) REFERENCES staging.orders_2nf (org_id, order_no),
  FOREIGN KEY (org_id, product_name) REFERENCES staging.products_2nf (org_id, product_name)
);

INSERT INTO staging.order_items_2nf
SELECT org_id, order_no, product_name, unit_price, quantity
FROM staging.sales_1nf;
