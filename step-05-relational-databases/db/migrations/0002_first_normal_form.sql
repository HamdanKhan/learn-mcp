-- 0002: first normal form (1NF).
--
-- Rule: one value per cell, and no repeating groups.
-- Broken by: product_name, category, unit_price and quantity in staging.flat_sales,
-- where six rows hold several products in one cell, such as 'Basmati Rice 5kg; Black Tea 500g'.
-- Fix: one row per product per order. The numbers become real numbers, so they can be added up.

CREATE TABLE staging.sales_1nf (
  org_id         text          NOT NULL,
  order_no       integer       NOT NULL,
  product_name   text          NOT NULL,
  order_date     date          NOT NULL,
  customer_name  text          NOT NULL,
  customer_email text          NOT NULL,
  customer_city  text          NOT NULL,
  category       text          NOT NULL,
  unit_price     numeric(12,2) NOT NULL CHECK (unit_price >= 0),
  quantity       integer       NOT NULL CHECK (quantity > 0),
  -- A composite key: it takes the company, the order and the product together to name one row.
  PRIMARY KEY (org_id, order_no, product_name)
);

-- string_to_array cuts 'a; b' into a list. unnest turns the lists into rows, matching them
-- by position: first product with first price, second with second.
-- If the lists had different lengths, the gap would be NULL and NOT NULL would stop the migration.
INSERT INTO staging.sales_1nf
  (org_id, order_no, product_name, order_date, customer_name, customer_email, customer_city, category, unit_price, quantity)
SELECT f.org_id, f.order_no, item.product_name, f.order_date, f.customer_name, f.customer_email, f.customer_city,
       item.category, item.unit_price::numeric, item.quantity::integer
FROM staging.flat_sales AS f
CROSS JOIN LATERAL unnest(
  string_to_array(f.product_name, '; '),
  string_to_array(f.category, '; '),
  string_to_array(f.unit_price, '; '),
  string_to_array(f.quantity, '; ')
) AS item (product_name, category, unit_price, quantity);
