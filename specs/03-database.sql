-- UWAGA: schemat jest bazowy; poprawki Supabase (uuid user_id, brak tabeli users, retry_count/next_retry_at, timestamptz) w specs/10-supabase-adaptation.md i decisions.md.

-- PostgreSQL. Migracje powstają per epik: tylko tabele budowanego epika (patrz 09-epics-and-acceptance.md).
-- Tabele: users, error_logs (E0), products (E1), warranty_records (E2), devices + notification_logs (E3), repair_history (E4), ocr_drafts (E5).

CREATE TABLE users (
  user_id SERIAL PRIMARY KEY,
  auth_id VARCHAR(255) NOT NULL UNIQUE,
  email VARCHAR(255) NOT NULL UNIQUE,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE devices (
  device_id SERIAL PRIMARY KEY,
  user_id INT NOT NULL,
  push_token VARCHAR(500) NOT NULL UNIQUE,
  platform VARCHAR(10) NOT NULL CHECK (platform IN ('ios', 'android')),
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE
);

CREATE TABLE products (
  product_id SERIAL PRIMARY KEY,
  user_id INT NOT NULL,
  brand VARCHAR(255) NOT NULL,
  model VARCHAR(255) NOT NULL,
  serial_number VARCHAR(255),
  store_name VARCHAR(255),
  purchase_date DATE NOT NULL,
  receipt_image_url VARCHAR(500) NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE
);
-- products.user_id: właściciel produktu. Każde zapytanie w Flow 3, 5, 6, 7 i 8 filtruje po user_id.
--   Zapisy zależne od stanu produktu (Flow 4, 5, 7) blokują jego wiersz FOR UPDATE.
-- products.receipt_image_url: URL w cloud storage. Ustawiany po uploadzie, przed transakcją DB (Flow 1).
--   Po potwierdzeniu draftu = raw_image_url draftu (Flow 2).

CREATE TABLE warranty_records (
  warranty_id SERIAL PRIMARY KEY,
  product_id INT NOT NULL,
  type VARCHAR(20) NOT NULL CHECK (type IN ('commercial', 'statutory')),
  period_months INT NOT NULL CHECK (period_months BETWEEN 1 AND 120),
  expiry_date DATE NOT NULL,
  terms TEXT,
  UNIQUE (product_id, type),
  CHECK (type = 'commercial' OR (period_months = 24 AND terms IS NULL)),
  FOREIGN KEY (product_id) REFERENCES products(product_id) ON DELETE CASCADE
);
-- type: 'commercial' = gwarancja (dobrowolna, od producenta/sprzedawcy), 'statutory' = rękojmia (obowiązkowe 2 lata z mocy prawa).
-- expiry_date, period_months: wygasła, gdy expiry_date jest wcześniejsza niż CURRENT_DATE. Status liczony przy odczycie, bez is_expired.
--   expiry_date = purchase_date + period_months (ostatni dzień miesiąca, gdy brak dnia), przeliczane w transakcji Flow 1 i 7.
--   statutory: 24, commercial: 1-120.

CREATE TABLE repair_history (
  repair_id SERIAL PRIMARY KEY,
  product_id INT NOT NULL,
  repair_date DATE NOT NULL,
  description TEXT,
  cost DECIMAL(10,2) CHECK (cost >= 0),
  service_center VARCHAR(255),
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (product_id) REFERENCES products(product_id) ON DELETE CASCADE
);
-- Ostatni serwis = MAX(repair_date) z tej tabeli. Nie ma kolumny last_service_date w products (Flow 5).

CREATE TABLE notification_logs (
  notification_id SERIAL PRIMARY KEY,
  warranty_id INT NOT NULL,
  threshold_days INT NOT NULL CHECK (threshold_days IN (30, 7, 1)),
  sent_at TIMESTAMP,
  status VARCHAR(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('sent', 'failed', 'pending')),
  retry_count INT DEFAULT 0,
  last_error TEXT,
  UNIQUE (warranty_id, threshold_days),
  FOREIGN KEY (warranty_id) REFERENCES warranty_records(warranty_id) ON DELETE CASCADE
);
-- threshold_days: próg przypomnienia 30, 7 lub 1 (najmniejszy osiągnięty: pozostało dni <= próg).
--   UNIQUE(warranty_id, threshold_days) chroni przed duplikatem. Flow 7 kasuje logi przy zmianie expiry_date (Flow 4, 7).
-- retry_count: liczba wykonanych ponownych prób, maks. 3. Gdy próba nr 3 też się nie uda, status 'failed' jest ostateczny (Flow 4).

CREATE TABLE ocr_drafts (
  draft_id SERIAL PRIMARY KEY,
  user_id INT NOT NULL,
  product_id INT UNIQUE,
  raw_image_url VARCHAR(500) NOT NULL,
  extracted_data JSONB,
  status VARCHAR(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'confirmed', 'discarded')),
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE,
  FOREIGN KEY (product_id) REFERENCES products(product_id) ON DELETE CASCADE
);
-- product_id: NULL kiedy draft czeka na potwierdzenie, wypełniony w transakcji Flow 1 po potwierdzeniu. UNIQUE: jeden produkt z jednego draftu.
--   Draft znika razem z produktem (Flow 2, 8).
-- extracted_data: JSONB (brand, model, purchase_date, store_name), dowolne pole może brakować.

CREATE TABLE error_logs (
  error_id SERIAL PRIMARY KEY,
  user_id INT,
  flow VARCHAR(50) NOT NULL,
  error_code VARCHAR(50) NOT NULL,
  message TEXT,
  context JSONB,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE SET NULL
);
-- Wspólny Error Log wszystkich flow. Pusty export zapisujemy tu z error_code EXPORT_EMPTY (Flow 6).

CREATE INDEX idx_products_user ON products(user_id);
CREATE INDEX idx_warranty_product ON warranty_records(product_id);
CREATE INDEX idx_warranty_expiry ON warranty_records(expiry_date);
CREATE INDEX idx_repair_product_date ON repair_history(product_id, repair_date);
CREATE INDEX idx_ocr_user_status ON ocr_drafts(user_id, status);

-- ON DELETE: usunięcie produktu kasuje gwarancje, naprawy, logi powiadomień i powiązany draft OCR (CASCADE) (Flow 8).
