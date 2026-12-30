-- Three problems with the flat spreadsheet. Read-only in effect: every change is rolled back.
-- Before each query, predict what it will show.

-- 1. UPDATE ANOMALY: one fact is stored on many rows, so the copies can disagree.
-- Bismillah Traders moved from Multan to Lahore, and only some rows were changed.
SELECT customer_name, customer_city, count(*) AS rows, min(order_date) AS first_seen, max(order_date) AS last_seen
FROM staging.flat_sales
WHERE org_id = 'org-demo' AND customer_name = 'Bismillah Traders'
GROUP BY customer_name, customer_city
ORDER BY customer_city;

-- 2. INSERT ANOMALY: a new customer can't be saved until they buy something,
-- because every row must also have an order and a product.
BEGIN;
INSERT INTO staging.flat_sales (line_no, customer_name, customer_email, customer_city)
VALUES (9999, 'Gwadar Seafoods', 'hello@gwadarseafoods.example', 'Gwadar');
ROLLBACK;

-- 3. DELETE ANOMALY: removing one order also removes everything we knew about the customer.
BEGIN;
SELECT count(*) AS quetta_rows_before FROM staging.flat_sales WHERE org_id = 'org-demo' AND customer_name = 'Quetta Dry Fruits';
DELETE FROM staging.flat_sales WHERE org_id = 'org-demo' AND order_no = 1077;
SELECT count(*) AS quetta_rows_after FROM staging.flat_sales WHERE org_id = 'org-demo' AND customer_name = 'Quetta Dry Fruits';
ROLLBACK;

-- Bonus, a 1NF problem: several products squeezed into one cell can't be added up.
SELECT order_no, product_name, unit_price, quantity
FROM staging.flat_sales
WHERE org_id = 'org-demo' AND product_name LIKE '%;%'
ORDER BY order_no;
