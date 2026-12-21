# Plan

Format kroku: `- [ ] <id> — <tytuł> — \`<polecenie kryterium>\``, potem wcięte linie opisu. Linia `tests:` wskazuje pliki zamrożonych testów (pisze je test-author). Epik = prefiks id. Zaznacza `[x]` tylko harness.

Kryterium kroku to zamrożone testy tego kroku. Regresja (tsc + wszystkie testy) jest sprawdzana osobno przez harness po każdym kroku.

## E0 — Fundament (bez epika produktowego: szkielet, błędy, storage)

- [ ] E0-01 — Scaffold backendu, porty, fake'i, migracje, auth, /health — `npm --prefix app/backend test -- tests/frozen/E0-01`
  - Utwórz app/backend (package.json, tsconfig strict ESM, vitest) i app/mobile NIE (to E1-05).
  - Porty i Deps z decisions.md, buildApp(deps), src/testing (Fake*, DevAuth, createTestDb, createTestApp, multipart, bufory obrazów), runner migracji, migracja 0001 (users, error_logs), middleware auth z upsertem usera, GET /health.
  - Skrypty npm: test (vitest run), typecheck (tsc --noEmit), dev.
  - tests: app/backend/tests/frozen/E0-01-*.test.ts
- [ ] E0-02 — Obsługa błędów i error_logs — `npm --prefix app/backend test -- tests/frozen/E0-02`
  - AppError, centralny handler zgodny z 05-error-catalog.md, zapis do error_logs (bez UNAUTHENTICATED), INTERNAL_ERROR dla nieoczekiwanych, kształt {code,message,fields?}.
  - tests: app/backend/tests/frozen/E0-02-*.test.ts
- [ ] E0-03 — Storage plików: LocalStorage, upload walidowany, signed URL, trasa /files — `npm --prefix app/backend test -- tests/frozen/E0-03`
  - Walidacja typu/rozmiaru wg 04-validation-rules.md i 05-error-catalog.md, helper uploadu multipart, LocalStorage z HMAC i wygasaniem (przez Clock), GET /files/*.
  - tests: app/backend/tests/frozen/E0-03-*.test.ts

## E1 — Products

- [ ] E1-01 — POST /products (bez gwarancji) — `npm --prefix app/backend test -- tests/frozen/E1-01`
  - Migracja products, multipart z WYMAGANYM paragonem (receipt_image_url NOT NULL, specs/04), walidacja pól wg specs, odpowiedź 201 wg API contract, bez pól gwarancji (dochodzą w E2).
  - tests: app/backend/tests/frozen/E1-01-*.test.ts
- [ ] E1-02 — GET /products i GET /products/:id — `npm --prefix app/backend test -- tests/frozen/E1-02`
  - Izolacja użytkowników, PRODUCT_NOT_FOUND dla cudzych i nieistniejących, signed URL paragonu w szczegółach.
  - tests: app/backend/tests/frozen/E1-02-*.test.ts
- [ ] E1-03 — PATCH /products/:id (bez gwarancji) — `npm --prefix app/backend test -- tests/frozen/E1-03`
  - Semantyka PATCH wg API contract (brak pola = bez zmiany; null czyści pola opcjonalne), paragon nieedytowalny (wymiana jest poza zakresem, specs/01), lockProduct, walidacje.
  - tests: app/backend/tests/frozen/E1-03-*.test.ts
- [ ] E1-04 — DELETE /products/:id z plikiem paragonu — `npm --prefix app/backend test -- tests/frozen/E1-04`
  - Kasuje produkt i plik; błąd kasowania pliku nie zostawia sieroty bez śladu w error_logs wg Flow 8.
  - tests: app/backend/tests/frozen/E1-04-*.test.ts
- [ ] E0-04 — server.ts z adapterami lokalnymi (`npm run dev` działa) — `npm --prefix app/backend test -- tests/frozen/E0-04`
  - src/server.ts: PGlite w .data/db (lub DATABASE_URL → pg), LocalStorage, DevAuth, na razie stub-free: OCR/Push podłączane w E3/E5 przez dodanie adapterów (DevOcr w E5-02, ConsolePush w E3-05). Potrzebne, żeby mobile z E1-05 miał backend do ręcznego sprawdzenia.
  - tests: app/backend/tests/frozen/E0-04-*.test.ts
- [ ] E1-05 — Scaffold mobile: Expo, API client, providers, DevAuth, SignIn, GeneralErrorScreen — `npm --prefix app/mobile test -- tests/frozen/E1-05`
  - Utwórz app/mobile (Expo + TS + expo-router + jest-expo + RNTL), createApiClient, ApiProvider/AuthProvider, renderWithProviders, SignInScreen, GeneralErrorScreen, trasy expo-router.
  - tests: app/mobile/tests/frozen/E1-05-*.test.tsx
- [ ] E1-06 — Mobile: lista produktów i szczegóły — `npm --prefix app/mobile test -- tests/frozen/E1-06`
  - ProductListScreen (pusty stan "No products yet", ładowanie, błąd → GeneralErrorScreen), ProductDetailsScreen z podglądem paragonu. Bez Export, Scan Receipt, Repair History i pól gwarancji.
  - tests: app/mobile/tests/frozen/E1-06-*.test.tsx
- [ ] E1-07 — Mobile: formularz Add/Edit i usuwanie — `npm --prefix app/mobile test -- tests/frozen/E1-07`
  - ProductFormScreen (add/edit, walidacja inline z `fields`, wybór zdjęcia), DeleteConfirmationScreen, nawigacja po sukcesie.
  - tests: app/mobile/tests/frozen/E1-07-*.test.tsx

## E2 — Warranties

- [ ] E2-01 — Czysta biblioteka dat gwarancji — `npm --prefix app/backend test -- tests/frozen/E2-01`
  - src/warranty/dates.ts (addMonthsClamped, remainingDays, warrantyState, computeBadge) wg decisions.md.
  - tests: app/backend/tests/frozen/E2-01-*.test.ts
- [ ] E2-02 — warranty_records i Flow 1: rękojmia zawsze, gwarancja gdy podano okres — `npm --prefix app/backend test -- tests/frozen/E2-02`
  - Migracja 000X z warranty_records i rękojmią (24 mies.) dla istniejących produktów; POST /products tworzy rekordy w jednej transakcji.
  - tests: app/backend/tests/frozen/E2-02-*.test.ts
- [ ] E2-03 — Gwarancje w odpowiedziach GET: statusy przy odczycie — `npm --prefix app/backend test -- tests/frozen/E2-03`
  - Szczegóły z listą rekordów i statusami; lista z badge i days_remaining.
  - tests: app/backend/tests/frozen/E2-03-*.test.ts
- [ ] E2-04 — PATCH Flow 7: przeliczanie dat, usuwanie gwarancji przy null — `npm --prefix app/backend test -- tests/frozen/E2-04`
  - Zmiana samej daty zakupu przelicza oba expiry z period_months; null usuwa gwarancję handlową; blokada wiersza i walidacje wg specs.
  - tests: app/backend/tests/frozen/E2-04-*.test.ts
- [ ] E2-05 — Lista: filtr po stanie i sortowanie — `npm --prefix app/backend test -- tests/frozen/E2-05`
  - tests: app/backend/tests/frozen/E2-05-*.test.ts
- [ ] E2-06 — Mobile: pola gwarancji, badge, filtr i sortowanie — `npm --prefix app/mobile test -- tests/frozen/E2-06`
  - Pola "Commercial warranty period (months)" i "Commercial warranty terms", "No commercial warranty", badge i days remaining, filtr/sortowanie na liście.
  - tests: app/mobile/tests/frozen/E2-06-*.test.tsx

## E3 — Notifications

- [ ] E3-01 — Devices i notification_logs: migracja, POST /devices, DELETE /devices/:push_token — `npm --prefix app/backend test -- tests/frozen/E3-01`
  - tests: app/backend/tests/frozen/E3-01-*.test.ts
- [ ] E3-02 — Wybór progów przypomnień — `npm --prefix app/backend test -- tests/frozen/E3-02`
  - src/jobs/thresholds.ts (pickThreshold) wg decisions.md.
  - tests: app/backend/tests/frozen/E3-02-*.test.ts
- [ ] E3-03 — Job przypomnień z retry, NO_DEVICE i notification_logs — `npm --prefix app/backend test -- tests/frozen/E3-03`
  - runReminderJob wg decisions.md i Flow 4: jednorazowo na próg, nadrabianie, 3 retry (60s/300s/900s przez deps.sleep), ponowne sprawdzenie daty przed próbą, lockProduct.
  - tests: app/backend/tests/frozen/E3-03-*.test.ts
- [ ] E3-04 — Hook Flow 7: kasowanie logów przy zmianie expiry_date — `npm --prefix app/backend test -- tests/frozen/E3-04`
  - tests: app/backend/tests/frozen/E3-04-*.test.ts
- [ ] E3-05 — Scheduler (node-cron 09:00 UTC) i server.ts — `npm --prefix app/backend test -- tests/frozen/E3-05`
  - src/scheduler.ts (node-cron 0 9 * * * UTC) podpięty w server.ts, adapter ConsolePush.
  - tests: app/backend/tests/frozen/E3-05-*.test.ts
- [ ] E3-06 — Mobile: rejestracja urządzenia i tap na push — `npm --prefix app/mobile test -- tests/frozen/E3-06`
  - tests: app/mobile/tests/frozen/E3-06-*.test.tsx

## E4 — Repairs

- [ ] E4-01 — repair_history: migracja i POST /products/:id/repairs (Flow 5) — `npm --prefix app/backend test -- tests/frozen/E4-01`
  - Transakcja z lockProduct, data nie z przyszłości i nie przed zakupem.
  - tests: app/backend/tests/frozen/E4-01-*.test.ts
- [ ] E4-02 — GET naprawy, ostatni serwis w szczegółach — `npm --prefix app/backend test -- tests/frozen/E4-02`
  - tests: app/backend/tests/frozen/E4-02-*.test.ts
- [ ] E4-03 — PATCH: data zakupu vs najwcześniejsza naprawa — `npm --prefix app/backend test -- tests/frozen/E4-03`
  - tests: app/backend/tests/frozen/E4-03-*.test.ts
- [ ] E4-04 — Mobile: Repair History i Add Repair — `npm --prefix app/mobile test -- tests/frozen/E4-04`
  - tests: app/mobile/tests/frozen/E4-04-*.test.tsx

## E5 — OCR

- [ ] E5-01 — ocr_drafts: migracja i parser tekstu paragonu — `npm --prefix app/backend test -- tests/frozen/E5-01`
  - src/ocr/parse.ts wg decisions.md i specs/07 (tolerancja daty dziś+1 dzień UTC).
  - tests: app/backend/tests/frozen/E5-01-*.test.ts
- [ ] E5-02 — Endpointy draftu (utworzenie, discard) wg Flow 2 — `npm --prefix app/backend test -- tests/frozen/E5-02`
  - Dodaj też adapter DevOcr i podłącz go w server.ts.
  - tests: app/backend/tests/frozen/E5-02-*.test.ts
- [ ] E5-03 — POST /products z draft_id bez ponownego uploadu — `npm --prefix app/backend test -- tests/frozen/E5-03`
  - tests: app/backend/tests/frozen/E5-03-*.test.ts
- [ ] E5-04 — Mobile: OCR Scanner i Scan Receipt w formularzu — `npm --prefix app/mobile test -- tests/frozen/E5-04`
  - tests: app/mobile/tests/frozen/E5-04-*.test.tsx

## E6 — Export

- [ ] E6-01 — CSV: toCsv z ochroną przed formułami — `npm --prefix app/backend test -- tests/frozen/E6-01`
  - tests: app/backend/tests/frozen/E6-01-*.test.ts
- [ ] E6-02 — Endpoint eksportu CSV/PDF, link 24 h, EXPORT_EMPTY — `npm --prefix app/backend test -- tests/frozen/E6-02`
  - Układ PDF i kolumny CSV wg specs/07. PDF generowany biblioteką (pdfkit). Plik eksportu wygasa po 24 h (podpis + kasowanie przeterminowanych przez Clock); link do paragonu w dokumencie ma ten sam TTL.
  - tests: app/backend/tests/frozen/E6-02-*.test.ts
- [ ] E6-03 — Mobile: Export, wybór produktów — `npm --prefix app/mobile test -- tests/frozen/E6-03`
  - tests: app/mobile/tests/frozen/E6-03-*.test.tsx

## EZ — Finał

- [ ] EZ-01 — Spójność końcowa: README aplikacji, .env.example, pełna regresja — `npm --prefix app/backend run typecheck && npm --prefix app/backend test && npm --prefix app/mobile test`
  - app/README.md z uruchomieniem backendu i mobile, .env.example; brak TODO udających funkcje; kryteria akceptacji z specs/09 pokryte testami.
  - tests: app/backend/tests/frozen/EZ-01-*.test.ts
