INSERT INTO products (name, sku, category, location, quantity, min_quantity, price) VALUES
  ('Notebook Dell Inspiron 15', 'NB-001', 'Informatica', 'Corredor A', 8, 10, 3500.00),
  ('Mouse Logitech M170', 'MS-002', 'Perifericos', 'Corredor B', 2, 5, 120.00),
  ('Monitor LG 24 polegadas', 'MN-003', 'Monitores', 'Corredor A', 12, 4, 900.00),
  ('Teclado Mecanico Redragon', 'TC-004', 'Perifericos', 'Corredor B', 15, 6, 250.00),
  ('Cabo HDMI 2 metros', 'CB-005', 'Cabos', 'Corredor C', 40, 20, 35.00),
  ('Headset HyperX Cloud', 'HS-006', 'Audio', 'Corredor B', 3, 8, 420.00),
  ('Webcam Logitech C920', 'WC-007', 'Perifericos', 'Corredor B', 9, 4, 480.00),
  ('SSD Kingston 480GB', 'SD-008', 'Armazenamento', 'Corredor A', 5, 10, 280.00)
ON CONFLICT (sku) DO NOTHING;

-- Historico inicial de movimentacoes (entradas de compra e saidas de venda)
INSERT INTO stock_movements (product_id, type, quantity, reason, source, created_at)
SELECT id, 'entrada', 60, 'Compra do fornecedor', 'sistema', NOW() - INTERVAL '28 days' FROM products WHERE sku = 'CB-005'
ON CONFLICT DO NOTHING;
INSERT INTO stock_movements (product_id, type, quantity, reason, source, created_at)
SELECT id, 'entrada', 12, 'Compra de reposicao', 'sistema', NOW() - INTERVAL '24 days' FROM products WHERE sku = 'NB-001'
ON CONFLICT DO NOTHING;
INSERT INTO stock_movements (product_id, type, quantity, reason, source, created_at)
SELECT id, 'entrada', 25, 'Compra do fornecedor', 'sistema', NOW() - INTERVAL '21 days' FROM products WHERE sku = 'TC-004'
ON CONFLICT DO NOTHING;
INSERT INTO stock_movements (product_id, type, quantity, reason, source, created_at)
SELECT id, 'entrada', 20, 'Compra do fornecedor', 'sistema', NOW() - INTERVAL '17 days' FROM products WHERE sku = 'MS-002'
ON CONFLICT DO NOTHING;
INSERT INTO stock_movements (product_id, type, quantity, reason, source, created_at)
SELECT id, 'entrada', 16, 'Compra do fornecedor', 'sistema', NOW() - INTERVAL '12 days' FROM products WHERE sku = 'MN-003'
ON CONFLICT DO NOTHING;
INSERT INTO stock_movements (product_id, type, quantity, reason, source, created_at)
SELECT id, 'entrada', 15, 'Compra do fornecedor', 'sistema', NOW() - INTERVAL '9 days' FROM products WHERE sku = 'SD-008'
ON CONFLICT DO NOTHING;
INSERT INTO stock_movements (product_id, type, quantity, reason, source, created_at)
SELECT id, 'saida', 20, 'Venda para escritorio', 'sistema', NOW() - INTERVAL '7 days' FROM products WHERE sku = 'CB-005'
ON CONFLICT DO NOTHING;
INSERT INTO stock_movements (product_id, type, quantity, reason, source, created_at)
SELECT id, 'saida', 4, 'Venda', 'sistema', NOW() - INTERVAL '5 days' FROM products WHERE sku = 'NB-001'
ON CONFLICT DO NOTHING;
INSERT INTO stock_movements (product_id, type, quantity, reason, source, created_at)
SELECT id, 'saida', 18, 'Venda', 'sistema', NOW() - INTERVAL '4 days' FROM products WHERE sku = 'MS-002'
ON CONFLICT DO NOTHING;
INSERT INTO stock_movements (product_id, type, quantity, reason, source, created_at)
SELECT id, 'saida', 10, 'Venda', 'sistema', NOW() - INTERVAL '2 days' FROM products WHERE sku = 'TC-004'
ON CONFLICT DO NOTHING;
INSERT INTO stock_movements (product_id, type, quantity, reason, source, created_at)
SELECT id, 'saida', 4, 'Venda', 'sistema', NOW() - INTERVAL '1 days' FROM products WHERE sku = 'MN-003'
ON CONFLICT DO NOTHING;
INSERT INTO stock_movements (product_id, type, quantity, reason, source, created_at)
SELECT id, 'saida', 10, 'Venda', 'sistema', NOW() - INTERVAL '1 days' FROM products WHERE sku = 'SD-008'
ON CONFLICT DO NOTHING;
