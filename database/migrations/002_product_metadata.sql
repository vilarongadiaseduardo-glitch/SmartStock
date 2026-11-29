-- SmartStock 002 - metadados de produto e movimentacoes

ALTER TABLE products
  ADD COLUMN IF NOT EXISTS category VARCHAR(60) DEFAULT 'Geral',
  ADD COLUMN IF NOT EXISTS location VARCHAR(60) DEFAULT '',
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP;

ALTER TABLE stock_movements
  ADD COLUMN IF NOT EXISTS reason VARCHAR(180) DEFAULT '',
  ADD COLUMN IF NOT EXISTS source VARCHAR(20) DEFAULT 'interface';

CREATE INDEX IF NOT EXISTS idx_products_sku ON products (sku);
CREATE INDEX IF NOT EXISTS idx_products_category ON products (category);
CREATE INDEX IF NOT EXISTS idx_movements_product ON stock_movements (product_id);
CREATE INDEX IF NOT EXISTS idx_movements_created ON stock_movements (created_at DESC);

-- View auxiliar usada em relatorios e no agente de IA
CREATE OR REPLACE VIEW vw_stock_status AS
SELECT
  p.id,
  p.name,
  p.sku,
  p.category,
  p.quantity,
  p.min_quantity,
  p.price,
  (p.quantity * p.price) AS stock_value,
  (p.quantity - p.min_quantity) AS balance_to_minimum,
  CASE
    WHEN p.quantity = 0 THEN 'sem_estoque'
    WHEN p.quantity < p.min_quantity THEN 'critico'
    ELSE 'disponivel'
  END AS status
FROM products p;
