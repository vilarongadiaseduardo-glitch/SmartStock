INSERT INTO products (name, sku, quantity, min_quantity, price) VALUES
  ('Notebook Dell', 'NB-001', 8, 3, 3500.00),
  ('Mouse Logitech', 'MS-002', 2, 5, 120.00),
  ('Monitor LG 24', 'MN-003', 12, 4, 900.00)
ON CONFLICT (sku) DO NOTHING;
