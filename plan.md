# Plan

Format kroku: `- [ ] <id> — <tytuł> — \`<polecenie kryterium>\``, potem wcięte linie opisu. Linia `tests:` wskazuje pliki zamrożonych testów (pisze je test-author). Epik = prefiks id. Zaznacza `[x]` tylko harness.

Kryterium kroku to zamrożone testy tego kroku. Regresja (tsc + wszystkie testy) jest sprawdzana osobno przez harness po każdym kroku. Kontrakty nazw, tras, selektorów i rozstrzygnięcia luk są w `decisions.md`.

## E0 — Fundament (bez epika produktowego: szkielet, testy, błędy, storage, serwer)

- [x] E0-01 — Scaffold backendu, porty, Db, migracje, createTestDb, FakeClock i FakeSleep — `npm --prefix app/backend test -- tests/frozen/E0-01`
  - Utwórz app/backend (package.json, tsconfig strict ESM, vitest); app/mobile NIE (to E1-05). Skrypty npm: test (vitest run), typecheck (tsc --noEmit), dev (uruchamia src/main.ts; sam plik powstaje w E0-05).
  - src/ports.ts (porty i Deps z decisions.md), adaptery Db PGlite i pg z parserami typów (DATE jako string, TIMESTAMP jako ISO UTC, NUMERIC jako number), runMigrations(db, {until}) z schema_migrations i RLS, migracja 0001_foundation (users, error_logs).
  - src/testing: createTestDb({until}) (PGlite w pamięci albo TEST_DATABASE_URL), FakeClock, FakeSleep z onCall.
  - tests: app/backend/tests/frozen/E0-01-*.test.ts
- [x] E0-02 — buildApp, auth, /health, createTestApp i reszta src/testing — `npm --prefix app/backend test -- tests/frozen/E0-02`
  - buildApp(deps), middleware auth (Bearer → deps.auth.verify, upsert users ON CONFLICT (auth_id) DO NOTHING, 401 UNAUTHENTICATED), GET /health bez auth.
  - src/testing: DevAuth, FakeStorage (fake://, signed, failNext, list), FakeOcr, FakePush (onSend, failTimes), faultyDb, createTestApp (configure, deps, wrapDb, until, headers), multipart, jpegBuffer/pngBuffer/heicBuffer.
  - tests: app/backend/tests/frozen/E0-02-*.test.ts
- [x] E0-03 — Obsługa błędów i error_logs — `npm --prefix app/backend test -- tests/frozen/E0-03`
  - AppError, centralny handler zgodny z 05-error-catalog.md, zapis do error_logs (user_id, flow wg mapy tras z decisions.md, context z request_id; bez UNAUTHENTICATED), INTERNAL_ERROR dla nieoczekiwanych, VALIDATION_ERROR dla złego JSON, ROUTE_NOT_FOUND, kształt {code,message,fields?}. Testy używają tras dołożonych przez configure.
  - tests: app/backend/tests/frozen/E0-03-*.test.ts
- [x] E0-04 — Storage plików: LocalStorage, walidacja obrazu, signed URL, trasa /files — `npm --prefix app/backend test -- tests/frozen/E0-04`
  - Walidacja obrazu po sygnaturze bajtów, limit 10 485 760 B włącznie (helper używany potem przez Flow 1 → VALIDATION_ERROR na receipt i Flow 2 → IMAGE_INVALID), helper uploadu multipart z podniesionym limitem @fastify/multipart.
  - LocalStorage({dir, secret, clock, publicBaseUrl}) z absolutnymi signed URL (HMAC, wygasanie przez Clock) i list(prefix); registerFileRoute: GET /files/* bez auth, 403 FORBIDDEN przy złym podpisie lub po wygaśnięciu.
  - tests: app/backend/tests/frozen/E0-04-*.test.ts
- [x] E0-05 — server.ts i main.ts ze wszystkimi adapterami dev (`npm run dev` działa) — `npm --prefix app/backend test -- tests/frozen/E0-05`
  - createServer(env) wg decisions.md: migracje, PGlite w <DATA_DIR>/db albo DATABASE_URL → pg, LocalStorage w <DATA_DIR>/files, DevOcr, ConsolePush, DevAuth (AUTH_MODE=dev), prawdziwy zegar i sleep, /files/*. start() nasłuchuje na HOST (domyślnie 0.0.0.0) i PORT (3000); PUBLIC_BASE_URL, FILE_URL_SECRET.
  - Tworzy wszystkie adaptery dev teraz (DevOcr, ConsolePush), żeby Deps były kompletne bez stubów; scheduler dochodzi w E3-06.
  - src/main.ts dla npm run dev. Testy: createServer z DATA_DIR w katalogu tymczasowym i PORT=0, /health przez inject, start() na 0.0.0.0, stop().
  - tests: app/backend/tests/frozen/E0-05-*.test.ts

## E1 — Products

- [x] E1-01 — POST /products (bez gwarancji) — `npm --prefix app/backend test -- tests/frozen/E1-01`
  - Migracja 0002_products, multipart z WYMAGANYM paragonem (receipt_image_url NOT NULL, specs/04), walidacje pól wg specs/04 i rozstrzygnięć z decisions.md (przycinanie, puste = brak, zakres dat), 201 {product_id} (pole warranties dochodzi w E2-02).
  - Błąd uploadu → UPLOAD_FAILED; błąd transakcji → TRANSACTION_FAILED, rollback i skasowanie wgranego paragonu (faultyDb, FakeStorage).
  - tests: app/backend/tests/frozen/E1-01-*.test.ts
- [x] E1-02 — GET /products i GET /products/:id — `npm --prefix app/backend test -- tests/frozen/E1-02`
  - Izolacja użytkowników, PRODUCT_NOT_FOUND dla cudzych i nieistniejących, receipt_url podpisany na 900 s w szczegółach. Lista bez badge i filtrów (E2).
  - tests: app/backend/tests/frozen/E1-02-*.test.ts
- [x] E1-03 — PATCH /products/:id (bez gwarancji) — `npm --prefix app/backend test -- tests/frozen/E1-03`
  - Semantyka PATCH wg API contract i decisions.md (brak pola = bez zmiany; null czyści pola opcjonalne; pola nieedytowalne → VALIDATION_ERROR), paragon nieedytowalny (wymiana poza zakresem, specs/01), lockProduct, walidacje, PRODUCT_NOT_FOUND dla cudzych, TRANSACTION_FAILED.
  - tests: app/backend/tests/frozen/E1-03-*.test.ts
- [x] E1-04 — DELETE /products/:id z plikiem paragonu — `npm --prefix app/backend test -- tests/frozen/E1-04`
  - Kasuje produkt i plik; błąd kasowania pliku → wpis RECEIPT_DELETE_FAILED w error_logs i nadal 204 (Flow 8). PRODUCT_NOT_FOUND dla cudzych, TRANSACTION_FAILED.
  - tests: app/backend/tests/frozen/E1-04-*.test.ts
- [x] E1-05 — Scaffold mobile: Expo SDK 58, API client, providers, DevAuth, SignIn, GeneralErrorScreen — `npm --prefix app/mobile test -- tests/frozen/E1-05`
  - Utwórz app/mobile z szablonu expo-template-blank-typescript@sdk-58 (decisions.md), expo-router, jest-expo z presetem jest-expo/ios, RNTL, jest.setup.ts z mockami modułów natywnych, app.json (bundleIdentifier com.mikk1max.warrantytracker, uprawnienia).
  - Skrypty npm: test (jest) i typecheck (tsc --noEmit); oba są potrzebne regresji harnessu.
  - createApiClient z typami z decisions.md (NETWORK_ERROR, onUnauthenticated przy 401 → signOut i /sign-in), ApiProvider/AuthProvider/OcrDraftProvider, renderWithProviders, DevAuthAdapter (expo-secure-store), SignInScreen, GeneralErrorScreen (Retry, Back to Product list, extraAction), trasy expo-router z mapy w decisions.md.
  - tests: app/mobile/tests/frozen/E1-05-*.test.tsx
- [x] E1-06 — Mobile: lista produktów i szczegóły — `npm --prefix app/mobile test -- tests/frozen/E1-06`
  - ProductListScreen (pusty stan "No products yet", ładowanie, błąd → GeneralErrorScreen, Add Product, przejście do szczegółów), ProductDetailsScreen (pola produktu, receipt-preview, Edit Product, Delete Product). Fixtury z src/testing/fixtures.ts.
  - Bez Export, Scan Receipt, Repair History i pól gwarancji. Ich brak sprawdza detektyw przeglądem, NIE zamrożony test (późniejsze epiki je dodają).
  - tests: app/mobile/tests/frozen/E1-06-*.test.tsx
- [x] E1-07 — Mobile: formularz Add/Edit i usuwanie — `npm --prefix app/mobile test -- tests/frozen/E1-07`
  - ProductFormScreen (add/edit, Purchase date jako TextInput YYYY-MM-DD, walidacja inline z fields, wybór zdjęcia przez expo-image-picker, blokada podwójnego submitu), DeleteConfirmationScreen (tekst ze specs/08, Confirm delete, Cancel), nawigacja wg decisions.md.
  - Bez pól gwarancji i Scan Receipt; ich brak sprawdza detektyw, NIE zamrożony test.
  - tests: app/mobile/tests/frozen/E1-07-*.test.tsx

## E2 — Warranties

- [ ] E2-01 — Czysta biblioteka dat gwarancji — `npm --prefix app/backend test -- tests/frozen/E2-01`
  - src/warranty/dates.ts (addMonthsClamped, remainingDays, warrantyState, computeBadge) wg decisions.md: koniec miesiąca, rok przestępny, dziś = 0 dni i aktywna, ujemne dni po wygaśnięciu.
  - tests: app/backend/tests/frozen/E2-01-*.test.ts
- [ ] E2-02 — warranty_records i Flow 1: rękojmia zawsze, gwarancja gdy podano okres — `npm --prefix app/backend test -- tests/frozen/E2-02`
  - Migracja 0003_warranties z warranty_records i rękojmią (24 mies.) dla istniejących produktów (test: createTestDb({until: '0002'}), insert produktu, potem pełne migracje); POST /products tworzy rekordy w jednej transakcji i zwraca warranties; commercial_terms bez okresu → VALIDATION_ERROR.
  - tests: app/backend/tests/frozen/E2-02-*.test.ts
- [ ] E2-03 — Gwarancje w odpowiedziach GET: statusy przy odczycie — `npm --prefix app/backend test -- tests/frozen/E2-03`
  - Szczegóły z listą rekordów (type, period_months, expiry_date, remaining_days, state, terms); lista z nearest_expiry_date, days_remaining i badge (computeBadge). Produkt bez rekordów → 500 WARRANTY_NOT_FOUND (szczegóły i lista).
  - tests: app/backend/tests/frozen/E2-03-*.test.ts
- [ ] E2-04 — PATCH Flow 7: przeliczanie dat, scalanie pól commercial — `npm --prefix app/backend test -- tests/frozen/E2-04`
  - Zmiana samej daty zakupu przelicza oba expiry z period_months; okres tworzy/aktualizuje commercial, null usuwa go z terms; terms null/"" usuwa terms; terms bez okresu po scaleniu → VALIDATION_ERROR; brak statutory → WARRANTY_NOT_FOUND z rollbackiem; lockProduct.
  - tests: app/backend/tests/frozen/E2-04-*.test.ts
- [ ] E2-05 — Lista: filtr po stanie, wyszukiwanie i sortowanie — `npm --prefix app/backend test -- tests/frozen/E2-05`
  - state (all, active, expiring_soon, expired wg badge), q (brand lub model, bez wielkości liter, maks. 100), sort (nearest_expiry domyślnie, purchase_date malejąco, brand) z remisami po product_id; złe parametry → VALIDATION_ERROR.
  - tests: app/backend/tests/frozen/E2-05-*.test.ts
- [ ] E2-06 — Mobile: pola gwarancji w formularzu i statusy w szczegółach — `npm --prefix app/mobile test -- tests/frozen/E2-06`
  - Pola "Commercial warranty period (months)" i "Commercial warranty terms" (przy edycji wypełnione; pusty okres wysyła null i usuwa gwarancję), szczegóły: warranty-commercial / warranty-statutory ze statusem i datą, "No commercial warranty". Rozszerz fixtury addytywnie.
  - tests: app/mobile/tests/frozen/E2-06-*.test.tsx
- [ ] E2-07 — Mobile: badge, days remaining, filtr, wyszukiwanie i sortowanie listy — `npm --prefix app/mobile test -- tests/frozen/E2-07`
  - badge-<id>, days-remaining-<id>, filter-state-*, sort-*, pole "Search"; zmiana wywołuje listProducts z parametrami.
  - tests: app/mobile/tests/frozen/E2-07-*.test.tsx

## E3 — Notifications

- [ ] E3-01 — Devices i notification_logs: migracja, POST /devices, DELETE /devices/:push_token — `npm --prefix app/backend test -- tests/frozen/E3-01`
  - Migracja 0004_notifications; walidacja push_token i platform; upsert po tokenie (przeniesienie na bieżącego użytkownika), 201 {device_id}; DELETE tylko własnego, zawsze 204.
  - tests: app/backend/tests/frozen/E3-01-*.test.ts
- [ ] E3-02 — Wybór progów przypomnień — `npm --prefix app/backend test -- tests/frozen/E3-02`
  - src/jobs/thresholds.ts (pickThreshold) wg decisions.md.
  - tests: app/backend/tests/frozen/E3-02-*.test.ts
- [ ] E3-03 — Job przypomnień: wybór, logi, wysyłka, NO_DEVICE — `npm --prefix app/backend test -- tests/frozen/E3-03`
  - runReminderJob bez retry: wybór należnych gwarancji, log pending w transakcji z lockProduct (ON CONFLICT DO NOTHING), jednorazowo na próg, nadrabianie pominiętego dnia, treść i title wiadomości wg decisions.md, wysyłka do wszystkich urządzeń, invalid_token kasuje urządzenie, sukces → sent, brak urządzeń → failed NO_DEVICE.
  - Porażka wysyłki w tym kroku zostawia log pending (retry dochodzi w E3-04); testy E3-03 nie sprawdzają zachowania przy porażce.
  - tests: app/backend/tests/frozen/E3-03-*.test.ts
- [ ] E3-04 — Job przypomnień: retry, ponowne sprawdzenie przed próbą, wznowienie po crashu — `npm --prefix app/backend test -- tests/frozen/E3-04`
  - Rundy retry wg decisions.md (sleep 60 000 / 300 000 / 900 000 raz na rundę, retry_count + 1), po 3 ponowieniach failed z last_error i PUSH_FAILED w error_logs; przed każdą próbą log musi istnieć, a expiry_date być niezmieniona (test przez FakeSleep.onCall lub FakePush.onSend zmienia datę lub kasuje produkt), inaczej próba pominięta bez błędu; log pending z poprzedniego biegu jest ponawiany.
  - tests: app/backend/tests/frozen/E3-04-*.test.ts
- [ ] E3-05 — Hook Flow 7: kasowanie logów przy zmianie expiry_date — `npm --prefix app/backend test -- tests/frozen/E3-05`
  - W transakcji PATCH: logi gwarancji, której expiry_date się zmieniła, są kasowane; gdy expiry_date bez zmian (np. clamp końca miesiąca), logi zostają; usunięcie gwarancji commercial kasuje jej logi (CASCADE).
  - tests: app/backend/tests/frozen/E3-05-*.test.ts
- [ ] E3-06 — Scheduler (node-cron 09:00 UTC) w createServer — `npm --prefix app/backend test -- tests/frozen/E3-06`
  - startScheduler(deps, {schedule}) wg decisions.md: '0 9 * * *', timezone UTC, wyjątek zadania → JOB_FAILED w error_logs; start() w createServer uruchamia scheduler, stop() go zatrzymuje.
  - Testy sprawdzają podzbiór: wśród zarejestrowanych zadań jest '0 9 * * *' z timezone UTC wołające runReminderJob; bez asercji na liczbę zadań (E6-02 dokłada purge co godzinę).
  - tests: app/backend/tests/frozen/E3-06-*.test.ts
- [ ] E3-07 — Mobile: rejestracja urządzenia i tap na push — `npm --prefix app/mobile test -- tests/frozen/E3-07`
  - registerForPush (zgoda → registerDevice z Platform.OS; odmowa → nic; brak projectId/błąd tokenu → 'unavailable'), useNotificationNavigation (tap i zimny start → /products/<id>), montowane tylko w src/app/_layout.tsx po zalogowaniu.
  - tests: app/mobile/tests/frozen/E3-07-*.test.tsx

## E4 — Repairs

- [ ] E4-01 — repair_history: migracja i POST /products/:id/repairs (Flow 5) — `npm --prefix app/backend test -- tests/frozen/E4-01`
  - Migracja 0005_repairs; jedna transakcja z lockProduct; repair_date nie później niż dziś + 1 dzień i nie przed purchase_date; cost liczba 0-9 999 999.99 z maks. 2 miejscami; description maks. 2000; service_center maks. 255; PRODUCT_NOT_FOUND dla cudzych; błąd bazy → DB_ERROR.
  - tests: app/backend/tests/frozen/E4-01-*.test.ts
- [ ] E4-02 — GET naprawy, ostatni serwis w szczegółach — `npm --prefix app/backend test -- tests/frozen/E4-02`
  - GET /products/:id/repairs (kształt i sortowanie wg decisions.md, PRODUCT_NOT_FOUND dla cudzych); last_service_date = MAX(repair_date) albo null w GET /products/:id.
  - tests: app/backend/tests/frozen/E4-02-*.test.ts
- [ ] E4-03 — PATCH: data zakupu vs najwcześniejsza naprawa — `npm --prefix app/backend test -- tests/frozen/E4-03`
  - purchase_date późniejsza niż najwcześniejsze repair_date → VALIDATION_ERROR na purchase_date, sprawdzane w transakcji po lockProduct; równa dacie naprawy jest dozwolona.
  - tests: app/backend/tests/frozen/E4-03-*.test.ts
- [ ] E4-04 — Mobile: Repair History, Add Repair i ostatni serwis — `npm --prefix app/mobile test -- tests/frozen/E4-04`
  - W szczegółach "Go to Repair History" i last-service-date; RepairHistoryScreen (lista najnowsza pierwsza: data, koszt, opis, serwis; Add Repair); AddRepairFormScreen (pola z decisions.md, walidacja inline, Submit → router.back()).
  - tests: app/mobile/tests/frozen/E4-04-*.test.tsx

## E5 — OCR

- [ ] E5-01 — ocr_drafts: migracja i parser tekstu paragonu — `npm --prefix app/backend test -- tests/frozen/E5-01`
  - Migracja 0006_ocr; src/ocr/parse.ts wg specs/07 i decisions.md (formaty dat, tolerancja dziś + 1 dzień UTC, kwoty z kropką lub przecinkiem, linie sumy, unreadable).
  - tests: app/backend/tests/frozen/E5-01-*.test.ts
- [ ] E5-02 — Endpointy draftu (utworzenie, discard) wg Flow 2 — `npm --prefix app/backend test -- tests/frozen/E5-02`
  - POST /ocr-drafts: IMAGE_INVALID, UPLOAD_FAILED, OCR_FAILED, OCR_UNREADABLE (obraz kasowany, bez draftu), 201 {draft_id, raw_image_url podpisany, extracted_data}. POST /ocr-drafts/:id/discard: 204, tylko pending i własny, inaczej DRAFT_NOT_FOUND. DevOcr już istnieje (E0-05).
  - tests: app/backend/tests/frozen/E5-02-*.test.ts
- [ ] E5-03 — POST /products z draft_id bez ponownego uploadu — `npm --prefix app/backend test -- tests/frozen/E5-03`
  - Draft pending i własny, inaczej DRAFT_NOT_FOUND; receipt razem z draft_id → VALIDATION_ERROR; paragon = raw_image_url, draft confirmed z product_id w tej samej transakcji; błąd transakcji nie kasuje obrazu draftu; DELETE produktu kasuje draft (CASCADE) i plik raz.
  - tests: app/backend/tests/frozen/E5-03-*.test.ts
- [ ] E5-04 — Mobile: OCR Scanner i Scan Receipt w formularzu — `npm --prefix app/mobile test -- tests/frozen/E5-04`
  - Scan Receipt (tylko Add) → /ocr; OcrScannerScreen: zdjęcie lub galeria → createOcrDraft → podgląd danych; Confirm draft (setDraft, back, formularz wypełniony i wysyła draft_id), Fill manually i Cancel (discard istniejącego draftu); IMAGE_INVALID/OCR_FAILED/OCR_UNREADABLE inline z Fill manually; UPLOAD_FAILED → GeneralErrorScreen z extraAction "Fill manually".
  - tests: app/mobile/tests/frozen/E5-04-*.test.tsx

## E6 — Export

- [ ] E6-01 — CSV: toCsv z ochroną przed formułami — `npm --prefix app/backend test -- tests/frozen/E6-01`
  - src/export/csv.ts wg decisions.md (cudzysłowy RFC 4180, apostrof przed = + - @ w polach tekstowych, \n, null jako pusta komórka).
  - tests: app/backend/tests/frozen/E6-01-*.test.ts
- [ ] E6-02 — POST /exports dla CSV: plik w storage, link 24 h, EXPORT_EMPTY, sprzątanie — `npm --prefix app/backend test -- tests/frozen/E6-02`
  - Walidacja product_ids i format; EXPORT_EMPTY 422 logowane; PRODUCT_NOT_FOUND dla cudzych; kolumny CSV ze specs/07; plik exports/<unix>-<uuid>.csv; download_url i linki do paragonów podpisane na 86400 s; expires_at; STORAGE_ERROR przy błędzie storage. format=pdf w tym kroku może zwracać EXPORT_GENERATION_FAILED; testy E6-02 go nie używają.
  - purgeExpiredExports (FakeClock + FakeStorage) i rejestracja w startScheduler co godzinę.
  - tests: app/backend/tests/frozen/E6-02-*.test.ts
- [ ] E6-03 — Eksport PDF — `npm --prefix app/backend test -- tests/frozen/E6-03`
  - pdfkit z fontem TTF obsługującym polskie znaki, układ sekcji wg decisions.md; extractPdfText w src/testing (pdfjs-dist); błąd generowania → EXPORT_GENERATION_FAILED.
  - tests: app/backend/tests/frozen/E6-03-*.test.ts
- [ ] E6-04 — Mobile: Export, wybór produktów — `npm --prefix app/mobile test -- tests/frozen/E6-04`
  - Lista: checkboxy select-<id>, Export (zaznaczone albo wszystkie przefiltrowane) → /export?ids=...; szczegóły: Export jednego produktu. ExportScreen: podsumowanie z getProduct, wybór PDF/CSV, Download → createExport i Linking.openURL; EXPORT_EMPTY inline "Nothing to export" bez GeneralErrorScreen.
  - tests: app/mobile/tests/frozen/E6-04-*.test.tsx

## EZ — Finał

- [ ] EZ-01 — Spójność końcowa: scenariusz E2E, README aplikacji, .env.example, pełna regresja — `npm --prefix app/backend run typecheck && npm --prefix app/backend test && npm --prefix app/mobile run typecheck && npm --prefix app/mobile test`
  - Test E2E przez API na createTestApp: dodanie produktu z gwarancją, lista i szczegóły, naprawa, job przypomnień (FakeClock), edycja daty zakupu kasująca logi, eksport CSV, usunięcie z plikiem paragonu.
  - Test skanujący app/backend/src i app/mobile/src: brak TODO, FIXME i XXX oraz brak użyć NotImplementedScreen (placeholdery tras z E1 mają być podmienione przez E4, E5 i E6; sam komponent usuń).
  - app/README.md (backend: npm run dev; mobile: iOS Simulator przez npx expo start --ios, EXPO_PUBLIC_API_URL), app/backend/.env.example i app/mobile/.env.example ze zmiennymi z decisions.md.
  - tests: app/backend/tests/frozen/EZ-01-*.test.ts
