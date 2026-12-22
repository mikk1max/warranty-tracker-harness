# Plan

Format kroku: `- [ ] <id> — <tytuł> — \`<polecenie kryterium>\``, potem wcięte linie opisu. Linia `tests:` wskazuje pliki zamrożonych testów (pisze je test-author). Epik = prefiks id. Zaznacza `[x]` tylko harness.

Kryterium kroku to zamrożone testy tego kroku. Regresja (typecheck + wszystkie testy `app/supabase` i `app`) jest sprawdzana osobno przez harness po każdym kroku. Kontrakty RPC, Edge Functions, helperów testowych, tras, selektorów i rozstrzygnięcia luk są w `decisions.md`; odstępstwa od HLD w `specs/10-supabase-adaptation.md`.

Architektura: Supabase bez własnego serwera. SQL (migracje, RLS, RPC) testowany na PGlite z atrapą schematu Supabase (`app/supabase/tests/support`), logika Edge Functions (`handler.ts`) testowana vitestem w Node, mobile jest-expo na atrapie `SupabaseLike`. Pliki migracji (`app/supabase/migrations/2026070100000N_*.sql`) są otwarte do końca swojego epiku; późniejsze epiki zmieniają funkcje przez `CREATE OR REPLACE` we własnym pliku, zachowując wcześniejsze zachowanie. Stary backend Fastify (E0-E1 przed przejściem na Supabase) jest w historii git `app/`; kroki mobilne E1-05..E1-07 zostają zrobione.

## E0 — Fundament Supabase (szkielet, atrapa, error_logs, Edge Functions)

- [x] E0-01 — Scaffold app/supabase, usunięcie app/backend, createTestDb z atrapą auth i weryfikacja RLS na PGlite — `npm --prefix app/supabase test -- tests/frozen/E0-01`
  - Usuń cały katalog app/backend (stary Fastify; jego logika jest w historii git i można ją przeczytać przed usunięciem). Utwórz app/supabase: package.json (type module, skrypty test = vitest run i typecheck = tsc --noEmit, zależności z decisions.md, @electric-sql/pglite 0.6.x), tsconfig strict (noEmit, allowImportingTsExtensions, moduleResolution bundler; exclude functions/*/index.ts, bo to kod Deno), vitest.config.ts, config.toml (project_id "warranty-tracker"), katalogi migrations/ i functions/. Dopisz do app/.gitignore: supabase/.temp, supabase/.branches.
  - tests/support: createTestDb z atrapą auth z decisions.md (auth.users, auth.uid() z request.jwt.claims, role anon/authenticated/service_role, domyślne uprawnienia jak w Supabase), runner migracji z until i migrate(), TestDb (query, asUser, asAnon, asService, createUser, close) i UserDb (query, rpc). Atrapa Storage, cron, net i vault dochodzi w E0-02.
  - To jest krok weryfikacji PGlite. Testy na tabeli i funkcjach tworzonych w samym teście (superuser): użytkownik A nie widzi i nie wstawia wierszy B przy polityce user_id = auth.uid(); anon nie widzi wierszy; po asUser zapytanie superusera znów widzi wszystko (SET LOCAL ROLE nie przecieka); asService omija RLS; funkcja SECURITY DEFINER zapisuje do tabeli bez uprawnień wołającego; wyjątek w bloku EXCEPTION cofa zmiany, a zapis wykonany w handlerze zostaje; UserDb.rpc woła funkcję z argumentami nazwanymi; createUser zwraca uuid z auth.users.
  - Wariant awaryjny: jeśli zainstalowany PGlite nie wspiera ról lub RLS, implementer nie obchodzi problemu (np. filtrami w SQL zamiast RLS), tylko opisuje go w sygnale; detektyw daje walled, a człowiek decyduje (przypięcie wersji zweryfikowanej 0.6.3 albo TEST_DATABASE_URL z lokalnym Postgresem).
  - tests: app/supabase/tests/frozen/E0-01-*.test.ts
- [x] E0-02 — Atrapa Storage, pg_cron, pg_net i Vault w createTestDb — `npm --prefix app/supabase test -- tests/frozen/E0-02`
  - Atrapa wg decisions.md: storage.buckets, storage.objects (RLS włączone), storage.foldername(); cron.job, cron.schedule (upsert po jobname), cron.unschedule; net.http_post zapisujący do net.http_requests; vault.decrypted_secrets z project_url i cron_secret. Atrapa żyje wyłącznie w tests/support, nigdy w migrations/.
  - Testy: polityka na storage.objects tworzona w teście ogranicza użytkownika do prefiksu `<uid>/` (własny insert przechodzi, cudzy łamie RLS); storage.foldername; cron.schedule z tą samą nazwą nie dubluje joba, cron.unschedule go usuwa; net.http_post zapisuje url, nagłówki i body; pg_available_extensions nie zawiera pg_cron, a blok DO z decisions.md (warunkowe CREATE EXTENSION) przechodzi bez błędu.
  - tests: app/supabase/tests/frozen/E0-02-*.test.ts
- [x] E0-03 — Migracja foundation: error_logs i log_error — `npm --prefix app/supabase test -- tests/frozen/E0-03`
  - 20260701000001_foundation.sql: error_logs (error_id bigint identity, user_id uuid NULL REFERENCES auth.users ON DELETE SET NULL, flow, error_code, message, context jsonb, created_at timestamptz), RLS włączone bez polityk dla klientów; log_error wg decisions.md (SECURITY DEFINER, search_path '', user_id = auth.uid(), limity długości, EXECUTE tylko authenticated i service_role).
  - Wspólne helpery SQL dla kolejnych RPC są dozwolone (np. budowa `{ok:false, code, fields}`); ich nazwy nie są kontraktem testów.
  - Testy: log_error jako użytkownik zapisuje wiersz z jego uid; jako service role user_id = null; anon dostaje błąd uprawnień; authenticated nie czyta error_logs; flow lub error_code puste albo dłuższe niż 50 znaków → `{ok:false, code:'VALIDATION_ERROR'}` bez zapisu; message obcinany do 1000 znaków; context dłuższy niż 4096 znaków → null; createTestDb({until: '20260701000000'}) nie ma error_logs, a migrate() ją tworzy i zwraca '20260701000001'; plik migracji bez BEGIN/COMMIT i bez tworzenia schematów auth/storage/cron.
  - tests: app/supabase/tests/frozen/E0-03-*.test.ts
- [x] E0-04 — Edge Functions: porty, Deps, fake'i, createFunctionDeps i adaptery dev — `npm --prefix app/supabase test -- tests/frozen/E0-04`
  - functions/_shared/ports.ts (typy z decisions.md, w tym Deps), functions/_shared/http.ts (odpowiedź JSON, odczyt body, sprawdzenie x-cron-secret), adaptery dev w functions/_shared/adapters/ (DevOcr ze stałym tekstem paragonu, ConsolePush) i adaptery Supabase (FileStore i Rpc na supabase-js) używane tylko w index.ts. Wzorzec funkcji: functions/<name>/handler.ts eksportuje handle(req, deps), functions/<name>/index.ts to spięcie Deno; w handlerach i _shared tylko standardowe API Web, importy względne z .ts albo gołe nazwy paczek mapowane przez functions/<name>/deno.json (bez Deno.*, npm:, jsr:).
  - tests/support: FakeClock, FakeOcr, FakePush, FakeFileStore, createFunctionDeps, jpegBytes(size?), pngBytes() wg decisions.md.
  - Testy: zachowanie fake'ów (failNext dotyczy jednej operacji, signed, objects, setCreatedAt, failTimes, invalidTokens, advanceMinutes); createFunctionDeps wywołuje log_error jako użytkownik (wiersz z jego uid, deps.userId = uid) i jako service role (user_id null, deps.userId null); domyślny cronSecret; sygnatury bajtów i rozmiar jpegBytes/pngBytes; DevOcr zwraca niepusty tekst, ConsolePush zwraca status ok dla każdej wiadomości.
  - tests: app/supabase/tests/frozen/E0-04-*.test.ts

## E1 — Products

- [x] E1-01 — Migracja products: tabela, RLS, bucket receipts, polityki Storage, lock_product — `npm --prefix app/supabase test -- tests/frozen/E1-01`
  - 20260701000002_products.sql (otwarta do końca E1): products wg decisions.md (product_id bigint identity, user_id uuid DEFAULT auth.uid(), receipt_path text NOT NULL, created_at timestamptz; długości ze specs/03), RLS z politykami user_id = auth.uid() dla authenticated; bucket receipts (prywatny, file_size_limit 2097152, image/jpeg i image/png) przez INSERT ... ON CONFLICT DO NOTHING; polityki storage.objects (select, insert, delete) tylko dla bucketu receipts i ścieżek `<auth.uid()>/...`.
  - lock_product(p_product_id): SELECT ... FOR UPDATE bez jawnego filtra user_id (izolację daje RLS, więc helper działa też w funkcjach SECURITY DEFINER crona); brak widocznego wiersza → RAISE EXCEPTION 'PRODUCT_NOT_FOUND'.
  - Testy (dane przez asUser INSERT, bo RPC rejestracji powstaje w E1-02): izolacja odczytu, zapisu i usuwania products między użytkownikami, anon nic nie widzi, konfiguracja bucketu, polityki Storage (własny prefiks tak, cudzy nie), lock_product na własnym produkcie działa, na cudzym i nieistniejącym rzuca PRODUCT_NOT_FOUND.
  - tests: app/supabase/tests/frozen/E1-01-*.test.ts
- [x] E1-02 — RPC register_product (bez gwarancji) — `npm --prefix app/supabase test -- tests/frozen/E1-02`
  - Walidacje wg specs/04 i decisions.md: przycinanie, pusty opcjonalny = null, długości pól, purchase_date ścisłe YYYY-MM-DD i istniejąca data w zakresie od addMonthsClamped(today, -240) do today + 1 dzień (today = dzień UTC z p_now); dokładnie jedno z receipt_path i draft_id (oba albo żadne → VALIDATION_ERROR na polu receipt); receipt_path musi zaczynać się od `<auth.uid()>/` (inaczej VALIDATION_ERROR na receipt). Sam draft_id obsługuje E5-04; do tego czasu testy go nie używają. Pola commercial_* są przyjmowane, gwarancje dochodzą w E2-02 (testy E1-02 ich nie sprawdzają).
  - Sukces `{ok:true, product_id}`. Brak sesji → UNAUTHENTICATED bez wpisu. Walidacja → `{ok:false, code:'VALIDATION_ERROR', fields}` i wpis FLOW_1. Nieoczekiwany błąd → TRANSACTION_FAILED z wpisem FLOW_1 i bez produktu (test podkłada jako superuser trigger BEFORE INSERT rzucający wyjątek).
  - tests: app/supabase/tests/frozen/E1-02-*.test.ts
- [x] E1-03 — RPC list_products i get_product (bez gwarancji) — `npm --prefix app/supabase test -- tests/frozen/E1-03`
  - get_product: `{ok, product:{product_id, brand, model, serial_number, store_name, purchase_date (YYYY-MM-DD), created_at (ISO 8601 UTC z Z), receipt_path}}`; cudzy lub nieistniejący → PRODUCT_NOT_FOUND (wpis FLOW_3). list_products: `{ok, items}` tylko z własnymi produktami (product_id, brand, model, purchase_date); parametry p_state, p_q, p_sort przyjmowane z wartościami domyślnymi, filtry, badge i sortowanie dochodzą w E2. Brak sesji → UNAUTHENTICATED. Dane testowe przez register_product.
  - tests: app/supabase/tests/frozen/E1-03-*.test.ts
- [x] E1-04 — RPC update_product i delete_product (bez gwarancji) — `npm --prefix app/supabase test -- tests/frozen/E1-04`
  - update_product(p_product_id, p): semantyka PATCH z decisions.md (brak pola = bez zmian; null czyści pola opcjonalne; null w brand, model, purchase_date oraz pole spoza listy edytowalnych, w tym receipt, receipt_path, draft_id → VALIDATION_ERROR na tym polu; `{}` → bez zmian), walidacje jak przy rejestracji, lock_product, PRODUCT_NOT_FOUND dla cudzych, TRANSACTION_FAILED (FLOW_7). Odpowiedź `{ok, product, warranties}` (`warranties` puste do E2-04).
  - delete_product: kaskada, `{ok, receipt_path}`; cudzy lub nieistniejący → PRODUCT_NOT_FOUND (FLOW_8); nieoczekiwany błąd → TRANSACTION_FAILED. Plik paragonu kasuje klient (E1-08).
  - tests: app/supabase/tests/frozen/E1-04-*.test.ts
- [x] E1-05 — Scaffold mobile: Expo SDK 58, API client, providers, DevAuth, SignIn, GeneralErrorScreen — `npm --prefix app test -- tests/frozen/E1-05`
  - Zrobione na starym API HTTP. Klient i logowanie przechodzą na Supabase w E1-08 i E1-09; testy E1-05-api-client i E1-05-dev-auth oraz blok SignInScreen z E1-05-screens zostały usunięte przez człowieka. Scaffold, GeneralErrorScreen, providery i trasy zostają.
  - tests: app/tests/frozen/E1-05-*.test.tsx
- [x] E1-06 — Mobile: lista produktów i szczegóły — `npm --prefix app test -- tests/frozen/E1-06`
  - Zrobione. Ekrany korzystają z ApiClient, więc działają bez zmian na kliencie Supabase (receipt_url to podpisany URL tworzony przez klienta).
  - tests: app/tests/frozen/E1-06-*.test.tsx
- [x] E1-07 — Mobile: formularz Add/Edit i usuwanie — `npm --prefix app test -- tests/frozen/E1-07`
  - Zrobione. Picker z quality 0.8; optymalizację obrazu robi ApiClient (E1-08), nie formularz.
  - tests: app/tests/frozen/E1-07-*.test.tsx
- [x] E1-08 — Mobile: createApiClient na supabase-js, optimizeReceipt i upload paragonów — `npm --prefix app test -- tests/frozen/E1-08`
  - `npx expo install @supabase/supabase-js expo-image-manipulator expo-file-system` (oraz react-native-url-polyfill, jeśli supabase-js go wymaga). src/api/supabaseLike.ts (SupabaseLike), src/supabase.ts (createSupabase(env) z czytelnym błędem przy braku zmiennych), src/receipts/optimize.ts (optimizeReceipt wg decisions.md), src/receipts/readBytes.ts (readFileBytes(uri): Promise<ArrayBuffer>; testy mockują ten moduł), globalny mock expo-image-manipulator w jest.setup.ts.
  - createApiClient({ supabase, onUnauthenticated? }) implementuje cały ApiClient z decisions.md: RPC (produkty, naprawy, urządzenia, discard draftu) i functions.invoke (ocr-receipt, export-products) wg kontraktu; `{ok:false, code, fields}` → ApiError; wyjątek sieci → NETWORK_ERROR; UNAUTHENTICATED (także brak sesji i 401 z funkcji) → onUnauthenticated i ApiError UNAUTHENTICATED. Brakujące w E1 pola szczegółów (warranties, last_service_date) mapowane na [] i null.
  - createProduct: optimizeReceipt, potem walidacja klienta (nie JPEG/PNG albo > 2 MB → VALIDATION_ERROR na receipt bez uploadu), upload do receipts/`<userId>`/`<uuid>`.jpg, register_product z receipt_path; błąd uploadu → UPLOAD_FAILED i log_error FLOW_1; błąd rejestracji → usunięcie wgranego pliku i rzucenie błędu RPC; z draft_id bez uploadu i bez kasowania pliku. getProduct: receipt_url = createSignedUrl(receipt_path, 900). deleteProduct: delete_product, potem remove pliku; błąd remove → log_error RECEIPT_DELETE_FAILED (FLOW_8) i nadal sukces. createOcrDraft: optimizeReceipt, walidacja (IMAGE_INVALID), upload (błąd → UPLOAD_FAILED), invoke ocr-receipt `{path}`, raw_image_url podpisany na 900 s.
  - src/app/_layout.tsx tworzy klienta przez createSupabase; logowanie przechodzi na Supabase w E1-09. Ekrany i ich testy bez zmian. Testy wyłącznie na atrapie SupabaseLike (bez sieci).
  - tests: app/tests/frozen/E1-08-*.test.tsx
- [x] E1-09 — Mobile: SupabaseAuthAdapter, logowanie hasłem, sesja w _layout — `npm --prefix app test -- tests/frozen/E1-09`
  - AuthAdapter z decisions.md (signIn(email, password), signUp(email, password), getSession, signOut); SupabaseAuthAdapter na supabase.auth (signInWithPassword, signUp, getSession, signOut), sesja supabase-js trwała przez adapter storage na expo-secure-store; renderWithProviders dostosowany do nowego AuthAdapter.
  - SignInScreen: pola "Email" i "Password" (secureTextEntry), przyciski "Sign in" i "Create account", błąd logowania inline (bez GeneralErrorScreen), blokada podwójnego submitu, po sukcesie router.replace('/'). Trasa /sign-in renderuje ekran.
  - src/app/_layout.tsx: createSupabase, SupabaseAuthAdapter, createApiClient({ supabase, onUnauthenticated: signOut i router.replace('/sign-in') }), brak sesji → /sign-in. Usuń DevAuthAdapter i wszystkie ślady starego klienta HTTP (EXPO_PUBLIC_API_URL).
  - Testy: adapter na atrapie supabase.auth (sesja przeżywa nową instancję adaptera, signOut ją usuwa), ekran i trasa /sign-in.
  - tests: app/tests/frozen/E1-09-*.test.tsx

- [x] E1-10 — Mobile: przycisk wylogowania — `npm --prefix app test -- tests/frozen/E1-10`
  - Luka znaleziona w ręcznym teście E1 (specs/08 nie ma wylogowania): ProductListScreen dostaje przycisk "Sign out" (accessibilityLabel "Sign out"), który woła `signOut()` z AuthProvider i `router.replace('/sign-in')`. Po wylogowaniu sesja jest usunięta (getSession zwraca null), a ponowne wejście na `/` przekierowuje do `/sign-in`.
  - Test: ekran z atrapą auth (wywołanie signOut i przekierowanie), przycisk widoczny także przy pustej liście i w stanie błędu listy, nie pojawia się na ekranie logowania. Istniejące testy E1-06 przechodzą bez zmian.
  - tests: app/tests/frozen/E1-10-*.test.tsx
## E2 — Warranties

- [x] E2-01 — Daty gwarancji: funkcje SQL i _shared/dates.ts na tych samych przypadkach — `npm --prefix app/supabase test -- tests/frozen/E2-01`
  - 20260701000003_warranties.sql (otwarta do końca E2): public.add_months_clamped(date, int) i public.remaining_days(date, timestamptz) (dzień UTC z drugiego argumentu); functions/_shared/dates.ts: addMonthsClamped(isoDate, months), remainingDays(expiryIso, todayIso), todayUtc(now: Date).
  - Te same przypadki brzegowe w SQL i w TS: koniec miesiąca (2026-01-31 + 1 = 2026-02-28, 2024-01-31 + 1 = 2024-02-29), rok przestępny (2024-02-29 + 12 = 2025-02-28), miesiące ujemne, dziś = 0 dni, ujemne po wygaśnięciu, granica doby UTC.
  - tests: app/supabase/tests/frozen/E2-01-*.test.ts
- [x] E2-02 — warranty_records, rękojmia dla istniejących produktów, register_product z gwarancjami — `npm --prefix app/supabase test -- tests/frozen/E2-02`
  - W 0003: warranty_records (warranty_id bigint identity, product_id FK ON DELETE CASCADE, type, period_months, expiry_date date, terms; ograniczenia ze specs/03), RLS przez właściciela produktu; INSERT rękojmi (24 mies.) dla produktów bez rekordu statutory; CREATE OR REPLACE register_product: w tej samej transakcji statutory zawsze, commercial gdy podano okres (1-120), commercial_terms bez okresu → VALIDATION_ERROR; odpowiedź `{ok, product_id, warranties:[{type, period_months, expiry_date}]}`.
  - Test migracji danych: createTestDb({until: '20260701000002'}), produkt przez register_product jako użytkownik, db.migrate(), rekord statutory z expiry = purchase_date + 24 mies.
  - tests: app/supabase/tests/frozen/E2-02-*.test.ts
- [x] E2-03 — get_product i list_products z gwarancjami: statusy przy odczycie — `npm --prefix app/supabase test -- tests/frozen/E2-03`
  - CREATE OR REPLACE w 0003: get_product dodaje warranties posortowane po type `[{type, period_months, expiry_date, remaining_days, state, terms}]` (state active/expired wg p_now, dziś = aktywna); list_products dodaje nearest_expiry_date (najwcześniejsza expiry_date nie przed dziś, a gdy wszystkie wygasły, najpóźniejsza), days_remaining i badge (active, expiring_soon = 0-30 dni, expired) wg specs/01.
  - Produkt bez rekordów gwarancji (test kasuje je SQL-em jako superuser) → WARRANTY_NOT_FOUND w szczegółach i na liście (wpis FLOW_3).
  - tests: app/supabase/tests/frozen/E2-03-*.test.ts
- [x] E2-04 — update_product Flow 7: przeliczanie dat, scalanie pól commercial — `npm --prefix app/supabase test -- tests/frozen/E2-04`
  - CREATE OR REPLACE update_product w 0003: zmiana samej daty zakupu przelicza oba expiry z period_months; okres tworzy lub aktualizuje commercial, null usuwa commercial razem z terms; terms null lub "" usuwa terms; terms bez okresu po scaleniu → VALIDATION_ERROR; brak statutory → WARRANTY_NOT_FOUND z wycofaniem; lock_product. Odpowiedź `warranties: [{type, period_months, expiry_date, terms}]`.
  - tests: app/supabase/tests/frozen/E2-04-*.test.ts
- [x] E2-05 — list_products: filtr po stanie, wyszukiwanie i sortowanie — `npm --prefix app/supabase test -- tests/frozen/E2-05`
  - p_state (all, active, expiring_soon, expired wg badge), p_q (przycinane, maks. 100, podciąg brand lub model bez wielkości liter, `%` i `_` dosłownie), p_sort (nearest_expiry domyślnie, purchase_date malejąco, brand bez wielkości liter, potem model) z remisami po product_id; zły state, sort albo q > 100 → VALIDATION_ERROR (FLOW_3).
  - tests: app/supabase/tests/frozen/E2-05-*.test.ts
- [x] E2-06 — Mobile: pola gwarancji w formularzu i statusy w szczegółach — `npm --prefix app test -- tests/frozen/E2-06`
  - Pola "Commercial warranty period (months)" i "Commercial warranty terms" (przy edycji wypełnione; pusty okres wysyła null i usuwa gwarancję); szczegóły: warranty-commercial i warranty-statutory ze statusem i datą, "No commercial warranty". Rozszerz fixtury addytywnie.
  - tests: app/tests/frozen/E2-06-*.test.tsx
- [x] E2-07 — Mobile: badge, days remaining, filtr, wyszukiwanie i sortowanie listy — `npm --prefix app test -- tests/frozen/E2-07`
  - ProductListItem z polami list_products (nearest_expiry_date, days_remaining, badge; fixtury addytywnie); badge-`<id>`, days-remaining-`<id>`, filter-state-*, sort-*, pole "Search"; zmiana wywołuje listProducts z parametrami.
  - tests: app/tests/frozen/E2-07-*.test.tsx

## E3 — Notifications

- [x] E3-01 — devices i notification_logs, register_device i unregister_device — `npm --prefix app/supabase test -- tests/frozen/E3-01`
  - 20260701000004_notifications.sql (otwarta do końca E3): devices (device_id bigint identity, user_id uuid DEFAULT auth.uid(), push_token unikalny maks. 500, platform ios/android, created_at), notification_logs wg specs/03 (notification_id bigint identity, warranty_id FK CASCADE, threshold_days, status, sent_at, retry_count, next_retry_at, last_error, UNIQUE(warranty_id, threshold_days)); RLS: użytkownik widzi własne urządzenia i logi własnych produktów, klienci nie zapisują logów.
  - register_device (SECURITY DEFINER wg decisions.md): walidacja push_token (niepusty, maks. 500) i platform (ios, android) → VALIDATION_ERROR (FLOW_4); upsert po push_token z przeniesieniem na bieżącego użytkownika i nową platformą; `{ok, device_id}`. unregister_device kasuje tylko własne urządzenie i zawsze zwraca `{ok:true}`. Brak sesji → UNAUTHENTICATED.
  - tests: app/supabase/tests/frozen/E3-01-*.test.ts
- [x] E3-02 — pickThreshold i claim_due_reminders — `npm --prefix app/supabase test -- tests/frozen/E3-02`
  - functions/_shared/thresholds.ts pickThreshold wg decisions.md (najmniejszy osiągnięty próg z 30, 7, 1 dla 0-30 dni; poza zakresem null).
  - claim_due_reminders(p_now) (SECURITY DEFINER, tylko service role): dla gwarancji z 0-30 dniami, których próg nie ma logu: lock_product, ponowne sprawdzenie expiry_date i INSERT logu pending ON CONFLICT DO NOTHING (każdy próg raz; nadrabianie pominiętego dnia); zwraca nowe logi i logi pending należne (next_retry_at null z poprzednich biegów albo <= p_now) niewygasłych gwarancji, każdy log raz, z log_id, product_id, brand, model, warranty_type, days_remaining (w chwili p_now) i tokens urządzeń właściciela.
  - Testy: dane przez RPC jako użytkownik, wywołanie przez asService; authenticated i anon nie mogą wywołać.
  - tests: app/supabase/tests/frozen/E3-02-*.test.ts
- [x] E3-03 — record_push_result i delete_invalid_token — `npm --prefix app/supabase test -- tests/frozen/E3-03`
  - record_push_result(p_log_id, p_ok, p_error, p_now) (tylko service role): ok → sent i sent_at; porażka przy retry_count 0, 1, 2 → retry_count + 1 i next_retry_at = p_now + 1, 5, 15 min (status pending); porażka przy retry_count 3 → failed, last_error, wpis PUSH_FAILED (FLOW_4); p_error = 'NO_DEVICE' → od razu failed, last_error NO_DEVICE, bez ponowień i bez PUSH_FAILED; nieistniejący log (skasowany przez edycję lub usunięcie) → bez zmian i bez błędu.
  - delete_invalid_token(p_push_token): kasuje urządzenie (tylko service role).
  - tests: app/supabase/tests/frozen/E3-03-*.test.ts
- [x] E3-04 — Edge Function send-reminders — `npm --prefix app/supabase test -- tests/frozen/E3-04`
  - functions/send-reminders/handler.ts: brak lub zły x-cron-secret → 401; claim_due_reminders z p_now = clock.now(); dla każdego logu: brak tokenów → record NO_DEVICE; wiadomość title "Warranty expiring", body dosłownie wg decisions.md, data {product_id}; push.send do wszystkich tokenów; invalid_token → delete_invalid_token; co najmniej jeden ok → sukces; wszystkie invalid → NO_DEVICE; inaczej porażka z treścią błędu. Odpowiedź 200 `{ok:true, ...}` (liczniki nie są kontraktem testów). index.ts z adapterami dev.
  - Testy na PGlite przez createFunctionDeps (service role): dane przez RPC jako użytkownik, FakeClock na dniach progów, FakePush; ponowienia przez kolejne wywołania po clock.advanceMinutes(1, 5, 15); po trzecim nieudanym ponowieniu failed i PUSH_FAILED; usunięcie produktu między wywołaniami → nic nie jest wysyłane.
  - tests: app/supabase/tests/frozen/E3-04-*.test.ts
- [x] E3-05 — Flow 7 kasuje logi przy zmianie expiry_date; joby pg_cron przypomnień — `npm --prefix app/supabase test -- tests/frozen/E3-05`
  - CREATE OR REPLACE update_product w 0004 (zachowuje E2-04): w tej samej transakcji kasuje logi gwarancji, której expiry_date się zmieniła; gdy expiry_date bez zmian (np. clamp końca miesiąca), logi zostają; usunięcie commercial kasuje jej logi (CASCADE).
  - W 0004 wg decisions.md: warunkowe włączenie pg_cron i pg_net, public.invoke_edge_function(p_name), public.has_due_reminder_retries(p_now), cron.schedule 'send-reminders-daily' ('0 9 * * *') i 'send-reminders-retry' ('* * * * *', woła invoke tylko gdy są należne ponowienia). Obie funkcje tylko dla service role.
  - Testy: cron.job zawiera oba joby (podzbiór po jobname, bez asercji na liczbę jobów); wykonanie komendy joba retry bez należnych ponowień nie dodaje wiersza do net.http_requests, a z należnym dodaje (url `<project_url>`/functions/v1/send-reminders, nagłówek x-cron-secret); authenticated nie może wywołać invoke_edge_function.
  - tests: app/supabase/tests/frozen/E3-05-*.test.ts
- [x] E3-06 — Mobile: rejestracja urządzenia i tap na push — `npm --prefix app test -- tests/frozen/E3-06`
  - registerForPush (zgoda → registerDevice z Platform.OS; odmowa → nic; brak projectId lub błąd tokenu → 'unavailable'), useNotificationNavigation (tap i zimny start → /products/`<id>`), montowane tylko w src/app/_layout.tsx po zalogowaniu.
  - tests: app/tests/frozen/E3-06-*.test.tsx

## E4 — Repairs

- [x] E4-01 — repair_history i add_repair (Flow 5) — `npm --prefix app/supabase test -- tests/frozen/E4-01`
  - 20260701000005_repairs.sql (otwarta do końca E4): repair_history (repair_id bigint identity, product_id FK CASCADE, repair_date, description, cost numeric(10,2) >= 0, service_center, created_at), RLS przez właściciela produktu.
  - add_repair z lock_product: repair_date nie później niż today + 1 i nie przed purchase_date; cost liczba JSON 0-9 999 999.99, maks. 2 miejsca po przecinku (string → VALIDATION_ERROR); description maks. 2000; service_center maks. 255; PRODUCT_NOT_FOUND dla cudzych; nieoczekiwany błąd → DB_ERROR (FLOW_5); `{ok, repair_id}`.
  - tests: app/supabase/tests/frozen/E4-01-*.test.ts
- [x] E4-02 — list_repairs, last_service_date i data zakupu a naprawy — `npm --prefix app/supabase test -- tests/frozen/E4-02`
  - list_repairs: `{ok, items:[{repair_id, repair_date, description, cost (number albo null), service_center, created_at}]}` sortowane repair_date malejąco, potem repair_id malejąco; PRODUCT_NOT_FOUND dla cudzych.
  - CREATE OR REPLACE get_product w 0005: last_service_date = MAX(repair_date) albo null. CREATE OR REPLACE update_product w 0005 (zachowuje E2-04 i E3-05): purchase_date późniejsza niż najwcześniejsza repair_date → VALIDATION_ERROR na purchase_date, sprawdzane po lock_product; równa jest dozwolona.
  - tests: app/supabase/tests/frozen/E4-02-*.test.ts
- [x] E4-03 — Mobile: Repair History, Add Repair i ostatni serwis — `npm --prefix app test -- tests/frozen/E4-03`
  - W szczegółach "Go to Repair History" i last-service-date; RepairHistoryScreen (lista najnowsza pierwsza: data, koszt, opis, serwis; Add Repair); AddRepairFormScreen (pola z decisions.md, walidacja inline, Submit → router.back()). Trasy /products/[id]/repairs i /repairs/new renderują ekrany zamiast NotImplementedScreen.
  - tests: app/tests/frozen/E4-03-*.test.tsx

## E5 — OCR

- [x] E5-01 — Parser tekstu paragonu — `npm --prefix app/supabase test -- tests/frozen/E5-01`
  - functions/_shared/parse.ts parseReceiptText(text, todayIso) wg specs/07 i decisions.md (formaty dat, tolerancja dziś + 1 dzień UTC, kwoty z kropką lub przecinkiem, linie sumy, wynik `{ fields, unreadable }`, tylko znalezione klucze).
  - tests: app/supabase/tests/frozen/E5-01-*.test.ts
- [x] E5-02 — ocr_drafts, create_ocr_draft i discard_ocr_draft — `npm --prefix app/supabase test -- tests/frozen/E5-02`
  - 20260701000006_ocr.sql (otwarta do końca E5): ocr_drafts (draft_id bigint identity, user_id uuid DEFAULT auth.uid(), product_id bigint UNIQUE FK CASCADE, raw_image_path, extracted_data jsonb, status pending/confirmed/discarded, created_at), RLS.
  - create_ocr_draft (ścieżka spoza `<auth.uid()>/` → IMAGE_INVALID, FLOW_2) → `{ok, draft_id}`; discard_ocr_draft: tylko własny draft pending, inaczej DRAFT_NOT_FOUND (FLOW_2); status discarded, obraz zostaje.
  - tests: app/supabase/tests/frozen/E5-02-*.test.ts
- [x] E5-03 — Edge Function ocr-receipt — `npm --prefix app/supabase test -- tests/frozen/E5-03`
  - functions/ocr-receipt/handler.ts wg decisions.md: brak userId → UNAUTHENTICATED; ścieżka spoza `<userId>/` → IMAGE_INVALID; pobranie obrazu (brak → IMAGE_INVALID, błąd storage → UPLOAD_FAILED); sygnatura bajtów inna niż JPEG/PNG albo > 2 MB → IMAGE_INVALID i skasowanie obrazu; wyjątek ocr.recognize → OCR_FAILED; unreadable → OCR_UNREADABLE (w obu obraz kasowany, draft nie powstaje); create_ocr_draft; odpowiedź `{ok, draft_id, raw_image_path, extracted_data}`. Błędy logowane przez log_error (FLOW_2). Odpowiedzi domenowe 200 z `{ok:false, code}`. index.ts z DevOcr.
  - tests: app/supabase/tests/frozen/E5-03-*.test.ts
- [x] E5-04 — register_product z draft_id — `npm --prefix app/supabase test -- tests/frozen/E5-04`
  - CREATE OR REPLACE register_product w 0006 (zachowuje E1-02 i E2-02): draft własny i pending, inaczej DRAFT_NOT_FOUND (FLOW_1); receipt_path = raw_image_path draftu; draft confirmed z product_id w tej samej transakcji; receipt_path razem z draft_id → VALIDATION_ERROR na receipt; błąd transakcji zostawia draft pending. delete_product kasuje draft (CASCADE) i zwraca receipt_path raz.
  - tests: app/supabase/tests/frozen/E5-04-*.test.ts
- [x] E5-05 — Mobile: OCR Scanner i Scan Receipt w formularzu — `npm --prefix app test -- tests/frozen/E5-05`
  - Scan Receipt (tylko Add) → /ocr; OcrScannerScreen: zdjęcie lub galeria → createOcrDraft → podgląd danych; Confirm draft (setDraft, back, formularz wypełniony i wysyła draft_id), Fill manually i Cancel (discard istniejącego draftu); IMAGE_INVALID, OCR_FAILED, OCR_UNREADABLE inline z Fill manually; UPLOAD_FAILED → GeneralErrorScreen z extraAction "Fill manually". Trasa /ocr renderuje ekran zamiast NotImplementedScreen.
  - tests: app/tests/frozen/E5-05-*.test.tsx

## E6 — Export

- [x] E6-01 — CSV: toCsv z ochroną przed formułami — `npm --prefix app/supabase test -- tests/frozen/E6-01`
  - functions/_shared/csv.ts wg decisions.md (cudzysłowy RFC 4180, apostrof przed = + - @ w polach tekstowych przed cudzysłowami, \n, UTF-8 bez BOM, null jako pusta komórka).
  - tests: app/supabase/tests/frozen/E6-01-*.test.ts
- [x] E6-02 — Bucket exports, get_export_data i export-products dla CSV — `npm --prefix app/supabase test -- tests/frozen/E6-02`
  - 20260701000007_exports.sql (otwarta do końca E6): bucket exports (prywatny, zapis tylko service role); get_export_data wg decisions.md (deduplikacja, element niebędący dodatnią liczbą całkowitą albo > 500 id → VALIDATION_ERROR, [] → EXPORT_EMPTY logowane FLOW_6, cudzy lub nieistniejący → PRODUCT_NOT_FOUND).
  - functions/export-products/handler.ts: brak userId → UNAUTHENTICATED; format inny niż csv/pdf → VALIDATION_ERROR; dane z get_export_data (p_now = clock); CSV z kolumnami ze specs/07 przez toCsv (repairs_total_cost z dwoma miejscami, wiersze w kolejności product_ids); linki do paragonów signedUrl('receipts', path, 86400); upload do bucketu exports pod `<userId>/<unixSeconds>-<uuid>.csv`; download_url = signedUrl('exports', path, 86400), expires_at = teraz + 24 h; błąd storage → STORAGE_ERROR (FLOW_6). format=pdf w tym kroku może zwracać EXPORT_GENERATION_FAILED; testy E6-02 go nie używają.
  - tests: app/supabase/tests/frozen/E6-02-*.test.ts
- [x] E6-03 — Eksport PDF — `npm --prefix app/supabase test -- tests/frozen/E6-03`
  - pdfkit z fontem TTF obsługującym polskie znaki (dejavu-fonts-ttf), układ sekcji wg decisions.md; font jako bajty przekazane opcjonalnym polem Deps `pdfFont?: Uint8Array` (rozszerzenie addytywne: index.ts wczytuje go w Deno, createFunctionDeps z node_modules); extractPdfText w tests/support (pdfjs-dist); błąd generowania → EXPORT_GENERATION_FAILED (FLOW_6).
  - tests: app/supabase/tests/frozen/E6-03-*.test.ts
- [x] E6-04 — Edge Function purge-exports i job co godzinę — `npm --prefix app/supabase test -- tests/frozen/E6-04`
  - functions/purge-exports/handler.ts: brak lub zły x-cron-secret → 401; obiekty bucketu exports starsze niż 24 h (createdAt wobec clock) są kasowane; obiekty receipts starsze niż 24 h, które unreferenced_receipt_paths zwraca jako nieużywane, są kasowane (pliki produktów i draftów zostają); błąd storage → wpis STORAGE_ERROR (FLOW_6) i dalsza praca; odpowiedź `{ok:true, ...}` z liczbami. FileStore.list zwraca wszystkie obiekty pod prefiksem (rekurencję robi adapter).
  - W 0007: unreferenced_receipt_paths (tylko service role), cron.schedule 'purge-exports-hourly' ('0 * * * *') przez invoke_edge_function. Test: job w cron.job (podzbiór po jobname).
  - tests: app/supabase/tests/frozen/E6-04-*.test.ts
- [x] E6-05 — Mobile: Export, wybór produktów — `npm --prefix app test -- tests/frozen/E6-05`
  - Lista: checkboxy select-`<id>`, Export (zaznaczone albo wszystkie przefiltrowane) → /export?ids=...; szczegóły: Export jednego produktu. ExportScreen: podsumowanie z getProduct, wybór PDF/CSV, Download → createExport i Linking.openURL; EXPORT_EMPTY inline "Nothing to export" bez GeneralErrorScreen. Trasa /export renderuje ekran zamiast NotImplementedScreen.
  - tests: app/tests/frozen/E6-05-*.test.tsx
- [ ] E6-06 — Walidacja prefiksu ścieżki paragonu — `npm --prefix app/supabase test -- tests/frozen/E6-06`
  - Luka z przeglądu bezpieczeństwa: register_product przyjmuje dowolny receipt_path, a export-products podpisuje link kluczem service role (omija RLS), więc użytkownik mógłby dostać link do cudzego pliku. Wszystko w 0007 (nowy plik migracji nie jest dozwolony: lista w decisions.md jest zamrożona i sprawdzana w EZ-01).
  - Baza: ALTER TABLE ... ADD CONSTRAINT w 0007 na products.receipt_path i ocr_drafts.raw_image_path: ścieżka zaczyna się od `<user_id>/`, nie zawiera segmentów pustych, `.` ani `..`. Naruszenie przez register_product/update_product ma zwrócić `{ok:false, code:'VALIDATION_ERROR', fields:[{field:'receipt', ...}]}` (sprawdzenie w funkcjach, nie surowy błąd constraintu; CREATE OR REPLACE w 0007 tylko dla zmienionych funkcji, zachowując wcześniejsze zachowanie).
  - Handler export-products: receipt_path niezaczynający się od `${userId}/` lub z segmentami `.`/`..` daje receipt_link null, bez wywołania signedUrl.
  - Jeśli starsze zamrożone testy używają ścieżek bez prefiksu użytkownika, nie zmieniaj ich: zgłoś w sygnale (człowiek poprawi fixture).
  - tests: app/supabase/tests/frozen/E6-06-*.test.ts

## EZ — Finał

- [ ] EZ-01 — Spójność migracji, brak placeholderów, dokumentacja i ręczne kroki — `npm --prefix app/supabase test -- tests/frozen/EZ-01 && npm --prefix app test -- tests/frozen/EZ-01`
  - Test statyczny migracji: pliki dokładnie z listy decisions.md, w tej kolejności, nazwy YYYYMMDDHHMMSS_name.sql; brak BEGIN/COMMIT; brak tworzenia obiektów w schematach auth, storage (poza wierszami buckets i politykami objects), cron, net, vault; każda tabela public ma ENABLE ROW LEVEL SECURITY; SECURITY DEFINER tylko dla funkcji dozwolonych w decisions.md i zawsze z SET search_path = ''. Pełne migracje na świeżej bazie bez błędów; każde RPC z kontraktu wywołane jako anon zwraca UNAUTHENTICATED albo błąd uprawnień i niczego nie zapisuje.
  - Skan app/supabase (migrations, functions, tests/support) i app/src: brak TODO, FIXME i XXX; brak NotImplementedScreen (usuń komponent), DevAuthAdapter i EXPO_PUBLIC_API_URL.
  - app/README.md (architektura, testy, lokalny stos: supabase start, supabase functions serve, npx expo start --ios z EXPO_PUBLIC_SUPABASE_URL i EXPO_PUBLIC_SUPABASE_ANON_KEY), app/supabase/functions/.env.example (OCR_MODE, PUSH_MODE, CRON_SECRET), app/.env.example, app/MANUAL-STEPS.md z ręcznymi krokami po harnessie: konto i projekt Supabase, supabase link, integracja GitHub („Deploy to production”) albo supabase db push, sekrety Vault project_url i cron_secret oraz sekrety funkcji, Auth (potwierdzanie e-mail, Google, Apple), prawdziwy OCR (Google Vision) i Expo Push (konto EAS, projectId), sprawdzenie PDF w środowisku Edge i sesji w SecureStore na urządzeniu. Test sprawdza istnienie plików i obecność tych pozycji.
  - tests: app/supabase/tests/frozen/EZ-01-*.test.ts, app/tests/frozen/EZ-01-*.test.tsx
- [ ] EZ-02 — Scenariusz E2E i pełna regresja — `npm --prefix app/supabase run typecheck && npm --prefix app/supabase test && npm --prefix app run typecheck && npm --prefix app test`
  - Test E2E na PGlite i handlerach: użytkownik A rejestruje produkt z gwarancją handlową (paragon w FakeFileStore), lista i szczegóły, naprawa, send-reminders na progu 30 dni (FakeClock, FakePush), edycja daty zakupu kasuje logi, eksport CSV, usunięcie produktu; użytkownik B przez cały czas nie widzi danych A.
  - tests: app/supabase/tests/frozen/EZ-02-*.test.ts
