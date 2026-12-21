> UWAGA: architektura zmieniona na Supabase bez serwera HTTP. Ten plik opisuje semantykę z HLD; kontrakt techniczny (RPC, Edge Functions) jest w decisions.md i specs/10-supabase-adaptation.md i ma pierwszeństwo.

# API contract

## Konwencje

JSON po HTTPS, `Authorization: Bearer <token>` (user_id w środku). Daty jako YYYY-MM-DD, znaczniki czasu w ISO 8601 UTC. Błędy jak w 05-error-catalog.md. Każdy endpoint działa tylko na danych uwierzytelnionego użytkownika. Żądania tworzące nie są idempotentne (klient blokuje podwójny submit). URL-e plików w odpowiedziach są podpisane i ważne 15 minut.

## Flow 1

POST /products (multipart): brand, model, serial_number, store_name, purchase_date, commercial_period_months, commercial_terms, receipt (plik) lub draft_id.
201 `{product_id, warranties: [{type, period_months, expiry_date}]}`.
Błędy: VALIDATION_ERROR, DRAFT_NOT_FOUND, UPLOAD_FAILED, TRANSACTION_FAILED.

## Flow 2

POST /ocr-drafts (multipart, image). 201 `{draft_id, raw_image_url, extracted_data}`. Błędy: IMAGE_INVALID, UPLOAD_FAILED, OCR_FAILED, OCR_UNREADABLE.
POST /ocr-drafts/{draft_id}/discard. 204, status staje się discarded. Błąd: DRAFT_NOT_FOUND.
Potwierdzenie draftu to POST /products z draft_id (upload paragonu jest pomijany).

## Flow 3

Brak osobnego endpointu. Status każdej gwarancji `(type, period_months, expiry_date, remaining_days, state: active | expired, terms)` jest częścią GET /products/{product_id}, a badge są częścią GET /products. Błędy: PRODUCT_NOT_FOUND, WARRANTY_NOT_FOUND.

## Lista i szczegóły produktu

GET /products?state=&q=&sort=. 200 `[{product_id, brand, model, purchase_date, nearest_expiry_date, days_remaining, badge}]`.
GET /products/{product_id}. 200 `{pola produktu, receipt_url (podpisany), warranties ze statusem (type, period_months, expiry_date, remaining_days, state, terms), last_service_date wyliczone z repair_history}`. Błąd: PRODUCT_NOT_FOUND.

## Flow 4

Brak publicznego endpointu. Wewnętrzny dzienny job o 09:00 UTC.
Urządzenia: POST /devices `{push_token, platform}`, wywoływane po zgodzie użytkownika na push. 201. DELETE /devices/{push_token}. 204.

## Flow 5

POST /products/{product_id}/repairs `{repair_date, description, cost, service_center}`. 201 `{repair_id}`.
GET /products/{product_id}/repairs. 200 lista posortowana po repair_date malejąco.
Błędy: VALIDATION_ERROR, PRODUCT_NOT_FOUND, DB_ERROR.

## Flow 6

POST /exports `{product_ids, format}`. 200 `{download_url, expires_at}`. Dokument zawiera dla każdego produktu jego dane, rekordy gwarancji, naprawy i link do paragonu ważny tak długo jak plik (24 h).
Błędy: PRODUCT_NOT_FOUND, EXPORT_EMPTY, EXPORT_GENERATION_FAILED, STORAGE_ERROR.

## Flow 7

PATCH /products/{product_id} `{tylko zmienione pola}`. Pola gwarancji commercial: commercial_period_months (liczba tworzy lub aktualizuje rekord commercial, null usuwa go razem z terms) i commercial_terms (null lub pusty string usuwa terms); brak pola oznacza brak zmiany.
200 `{product, warranties: [{type, period_months, expiry_date, terms}]}`.
Błędy: VALIDATION_ERROR, PRODUCT_NOT_FOUND, WARRANTY_NOT_FOUND, TRANSACTION_FAILED.

## Flow 8

DELETE /products/{product_id}. 204. Błędy: PRODUCT_NOT_FOUND, TRANSACTION_FAILED.
