# Decisions and defaults

STATUS: wersja Supabase (przebudowa architektury, patrz `specs/10-supabase-adaptation.md`), do zatwierdzenia przez człowieka przed `node harness.js run`. Po zatwierdzeniu plik jest zamrożony (agenci go nie zmieniają). Jeśli czegoś brakuje, agent wybiera najprostszą opcję zgodną z tym plikiem i specs/, zapisuje decyzję w swoim sygnale i NIE pyta.

Pierwszeństwo: decisions.md > specs/10-supabase-adaptation.md > specs/07-technical-decisions.md > reszta specs/. To, co tu jest sprzeczne z HLD, jest świadomym wyborem wykonawczym.

## Zasada naczelna: Supabase bez własnego serwera, testowalne lokalnie

Back-end to wyłącznie Supabase (Postgres z RLS i funkcjami SQL, Auth, Storage, Edge Functions, pg_cron); szczegóły i odstępstwa od HLD: `specs/10-supabase-adaptation.md`. Harness buduje i testuje wszystko bez kont zewnętrznych: SQL na PGlite z atrapą schematu Supabase, logikę Edge Functions w Node (vitest) z wstrzykiwanymi portami (OCR, Push, Storage, zegar). Prawdziwe konta (Supabase, Google Vision, Expo Push/EAS) to osobna, ręczna praca po harnessie. Nie ma osobnego serwera HTTP ani `backend/`.

## Struktura repo (app/ to osobne repo git)

```
app/
  supabase/   config.toml, migrations/YYYYMMDDHHMMSS_name.sql, functions/<name>/{index.ts,handler.ts}, functions/_shared/, tests/ (vitest), tsconfig.json, package.json
  mobile/     Expo SDK 58, TypeScript strict, expo-router, @tanstack/react-query, react-hook-form + zod, @supabase/supabase-js, jest-expo + @testing-library/react-native
```

Menedżer pakietów: npm, `package-lock.json` w repo; osobne package.json w `supabase/` (vitest, typescript, @electric-sql/pglite, pdfkit, zod) i `mobile/`. Testy zamrożone: `app/supabase/tests/frozen/` i `app/mobile/tests/frozen/` (pisze je wyłącznie test-author). Skrypty npm w obu częściach: `test`, `typecheck` (`tsc --noEmit`).

## Platforma i wersje mobile: iOS-first, Expo SDK 58

- Priorytet: iOS (iPhone). Ręczne QA na iOS Simulator (Xcode) przez `npx expo start --ios`; CLI sam instaluje w symulatorze Expo Go zgodne z SDK. Fizyczny iPhone opcjonalnie (Expo Go, `EXPO_PUBLIC_SUPABASE_URL=http://<LAN-IP>:54321` z lokalnego `supabase start`). Android: kod musi się kompilować i przechodzić testy; bez ręcznego QA.
- Expo SDK 58 (`expo ~58.1.4`, stabilne od 2026-09-29; SDK 59 to w chwili decyzji canary). Scaffold: `npx create-expo-app app/mobile --template expo-template-blank-typescript@sdk-58 --no-install`, potem `npm install` (szablon `@latest` może już wskazywać inne SDK). Paczki natywne i `expo-*` wyłącznie przez `npx expo install <pkg>` (wersje zgodne z SDK). Zakaz podbijania SDK w trakcie harnessu.
- React Native i React w wersjach wyznaczonych przez SDK 58 (RN 0.89, React 19). New Architecture (domyślna).
- Testy: `jest-expo` 58 z presetem `jest-expo/ios` (Platform.OS = 'ios' w testach). Globalny `jest.setup.ts` (pisze implementer, nie jest zamrożony) mockuje moduły natywne: `expo-secure-store`, `expo-notifications`, `expo-image-picker`, `expo-constants`, `react-native-safe-area-context`. Test może nadpisać mock lokalnie.
- `app.json`: `name` "Warranty Tracker", `slug` "warranty-tracker", `scheme` "warrantytracker", `ios.bundleIdentifier` i `android.package` = `com.mikk1max.warrantytracker` (placeholder), `ios.supportsTablet: false`. Pluginy: `expo-router`, `expo-secure-store`, `expo-notifications`, `expo-image-picker` z tekstami uprawnień `cameraPermission` ("Warranty Tracker uses the camera to photograph receipts.") i `photosPermission` ("Warranty Tracker uses your photos to attach receipts.").
- UI na iOS: `SafeAreaView` z `react-native-safe-area-context`; formularze w `KeyboardAvoidingView` (`behavior="padding"` na iOS) i `ScrollView` z `keyboardShouldPersistTaps="handled"`.
- Pola dat (Purchase date, Repair date) to `TextInput` w formacie `YYYY-MM-DD` (bez natywnego pickera), walidowane klientem tym samym formatem co backend.
- Obrazy: `expo-image-picker` (kamera i galeria), `mediaTypes: ['images']`, `quality: 1`; potem obowiązkowa optymalizacja przed wysyłką: `src/receipts/optimize.ts` eksportuje `optimizeReceipt(file: FileInput): Promise<FileInput>` (`expo-image-manipulator`: dłuższy bok maks. 1600 px, format JPEG, `compress: 0.7`; wynik zawsze `image/jpeg`, `.jpg`; HEIC trafia więc na serwer jako JPEG). Każdy paragon i obraz OCR przechodzi przez `optimizeReceipt` przed uploadem. Powód: 1 GB Storage w darmowym planie Supabase.
- Pobranie eksportu: `Linking.openURL(download_url)` z `react-native` (Safari na iOS).
- Push: prawdziwy token Expo wymaga EAS `projectId` (konto Expo), co jest poza harnessem. Brak `projectId` lub błąd pobrania tokenu = brak rejestracji, bez crasha i bez komunikatu dla użytkownika. Push jest weryfikowany testami z mockami.

## Supabase: baza, RPC i punkty styku testów

Zamrożone testy opierają się WYŁĄCZNIE na nazwach i sygnaturach poniżej. Implementer może je rozszerzać addytywnie (nowe funkcje, opcjonalne parametry), nigdy nie zmieniać istniejących.

### Migracje (zgodne z `supabase db push` i integracją GitHub)

- Pliki w `app/supabase/migrations/`, nazwa `YYYYMMDDHHMMSS_name.sql`, ustalone tak (kolejność = kolejność epików): `20260701000001_foundation.sql` (error_logs, `log_error`, helpery), `20260701000002_products.sql` (products, RLS, `register_product`, `list_products`, `get_product`, `update_product`, `delete_product`, `lock_product`, bucket `receipts` i jego polityki), `20260701000003_warranties.sql`, `20260701000004_notifications.sql` (devices, notification_logs + `retry_count`, `next_retry_at`, RPC przypomnień, jobs pg_cron), `20260701000005_repairs.sql`, `20260701000006_ocr.sql` (ocr_drafts), `20260701000007_exports.sql` (bucket `exports`, purge). Migracja tworzy tylko obiekty własnego epika.
- Czysty SQL PostgreSQL zgodny z Supabase: bez `BEGIN`/`COMMIT`, bez atrap `auth`/`storage` (te są tylko w helperze testowym), idempotentny, zastosowanej migracji nie edytujemy (zmiana = nowy plik). Każda tabela w `public` ma `ENABLE ROW LEVEL SECURITY` i polityki `user_id = auth.uid()` (dla `authenticated`); bez polityk dla `anon`.
- Schemat z `specs/03-database.sql` z poprawkami: `user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE`; brak tabeli `users`; `products.product_id` pozostaje `bigint generated always as identity` (klient widzi liczby); `notification_logs` dostaje `retry_count int NOT NULL DEFAULT 0` i `next_retry_at timestamptz`; kolumny czasowe `timestamptz` (UTC). Bucket `receipts`: prywatny, `file_size_limit` 2 MB, `allowed_mime_types` `image/jpeg`, `image/png`; polityka Storage: dostęp tylko do ścieżek zaczynających się od `<auth.uid()>/`. Bucket `exports`: prywatny, zapis tylko przez service role.
- Funkcje SQL są `SECURITY INVOKER` (działa RLS), poza `log_error` i funkcjami cron/przypomnień (`SECURITY DEFINER`, `SET search_path = ''`).

### Kontrakt RPC (klient woła `supabase.rpc(name, args)`)

Każde RPC zwraca `jsonb`: sukces `{ "ok": true, ... }`, błąd domenowy `{ "ok": false, "code": "<ERROR_CODE>", "fields"?: [{"field","message"}] }`. Kody z `specs/05-error-catalog.md`; brak sesji → `UNAUTHENTICATED` (bez logu). Funkcje zależne od czasu mają ostatni parametr `p_now timestamptz DEFAULT now()` jako szew testowy (klient go nie przekazuje). Wszystkie daty w odpowiedziach to stringi `YYYY-MM-DD`, czasy ISO 8601 UTC z `Z`.

- `register_product(p jsonb)`: `{brand, model, serial_number?, store_name?, purchase_date, commercial_period_months?, commercial_terms?, receipt_path?, draft_id?}` -> `{ok, product_id, warranties:[{type, period_months, expiry_date}]}`. Dokładnie jedno z `receipt_path` / `draft_id` (inaczej VALIDATION_ERROR na polu `receipt`); `receipt_path` musi zaczynać się od `<auth.uid()>/`.
- `list_products(p_state text DEFAULT 'all', p_q text DEFAULT NULL, p_sort text DEFAULT 'nearest_expiry', p_now ...)` -> `{ok, items:[...]}` z polami listy (brand, model, nearest_expiry_date, days_remaining, badge, product_id).
- `get_product(p_product_id bigint, p_now ...)` -> `{ok, product:{...}}` jak w rozstrzygnięciach niżej (z `receipt_path`; podpisany URL tworzy klient przez `createSignedUrl(path, 900)`).
- `update_product(p_product_id bigint, p jsonb, p_now ...)` -> `{ok, product, warranties}`.
- `delete_product(p_product_id bigint)` -> `{ok, receipt_path}` (klient/funkcja kasuje potem plik; błąd kasowania pliku tylko logowany).
- `add_repair(p_product_id bigint, p jsonb)` -> `{ok, repair_id}`; `list_repairs(p_product_id bigint)` -> `{ok, items:[...]}`.
- `register_device(p_push_token text, p_platform text)` -> `{ok, device_id}`; `unregister_device(p_push_token text)` -> `{ok}`.
- `discard_ocr_draft(p_draft_id bigint)` -> `{ok}` (nie kasuje obrazu; sieroty czyści cron).
- Przypomnienia (tylko service role / cron, wołane przez Edge Function): `claim_due_reminders(p_now timestamptz DEFAULT now())` -> lista `{log_id, product_id, brand, model, warranty_type, days_remaining, tokens:[...]}` (tworzy logi pending dla progów 30/7/1 z `ON CONFLICT DO NOTHING` i zwraca też logi z `next_retry_at <= now`, każdy log tylko raz na wywołanie); `record_push_result(p_log_id bigint, p_ok boolean, p_error text, p_now ...)` -> ustawia `sent` albo planuje ponowienie (`retry_count + 1`, `next_retry_at` = +1/+5/+15 min), po 3 ponowieniach `failed` + wpis PUSH_FAILED w error_logs; `delete_invalid_token(p_push_token text)`.
- `lock_product(p_product_id bigint)`: `SELECT ... FOR UPDATE` wiersza produktu bieżącego użytkownika; brak -> wyjątek PRODUCT_NOT_FOUND. Wszystkie zapisy zależne od stanu produktu (Flow 4, 5, 7) wołają WYŁĄCZNIE ten helper (detektyw sprawdza grepem; współbieżności PGlite nie przetestuje).
- Obsługa błędów w RPC: blok `EXCEPTION WHEN OTHERS` cofa zmiany, zapisuje wiersz przez `log_error(flow, code, message, context)` i zwraca `{ok:false, code}`; nieoczekiwany wyjątek: `TRANSACTION_FAILED` (FLOW_1/7/8), `DB_ERROR` (FLOW_5), inaczej `INTERNAL_ERROR`. Błędy walidacji są logowane tak samo jak w specs/05; UNAUTHENTICATED nie.

### Edge Functions (`app/supabase/functions/<name>/`)

Każda funkcja: `handler.ts` eksportuje `handle(req: Request, deps: Deps): Promise<Response>` (tylko standardowe API Web, bez `Deno.*` i bez importów `npm:`/`jsr:`), `index.ts` to spięcie (`Deno.serve`, supabase-js, adaptery) i nie jest testowane. Wspólny kod w `functions/_shared/` (importy względne z rozszerzeniem `.ts`). Porty w `_shared/ports.ts`:

```ts
export type Clock = { now(): Date; today(): string };               // today() = UTC YYYY-MM-DD
export interface OcrService { recognize(image: Uint8Array, contentType: string): Promise<string>; }  // rzuca przy błędzie/timeout
export type PushMessage = { token: string; title: string; body: string; data: { product_id: number } };
export type PushResult = { token: string; status: 'ok' | 'invalid_token' | 'error'; error?: string };
export interface PushService { send(messages: PushMessage[]): Promise<PushResult[]>; }
export interface FileStore {                                        // Storage Supabase (cienki adapter)
  download(bucket: string, path: string): Promise<{ data: Uint8Array; contentType: string } | null>;
  upload(bucket: string, path: string, data: Uint8Array, contentType: string): Promise<void>;
  remove(bucket: string, paths: string[]): Promise<void>;
  list(bucket: string, prefix: string): Promise<{ path: string; createdAt: string }[]>;
  signedUrl(bucket: string, path: string, ttlSeconds: number): Promise<string>;
}
export interface Rpc { call<T = any>(name: string, args?: Record<string, unknown>): Promise<T>; }  // wywołania RPC w kontekście użytkownika albo service role
```

- `ocr-receipt`: `POST {path}` (JWT użytkownika). Kolejność: walidacja ścieżki (prefiks `<user_id>/`) -> pobranie obrazu -> `ocr.recognize` (timeout 15 s należy do adaptera, domena łapie każdy wyjątek jako OCR_FAILED) -> `parseReceiptText` -> zapis draftu (`ocr_drafts`) -> odpowiedź `{ok, draft_id, raw_image_path, extracted_data}`. OCR_FAILED/OCR_UNREADABLE: obraz kasowany, draft nie powstaje. Odpowiedzi domenowe: 200 z `{ok:false, code}`.
- `send-reminders`: wołana przez pg_cron z nagłówkiem `x-cron-secret` (brak/zły -> 401). `claim_due_reminders` -> wysyłka przez `PushService` do wszystkich tokenów -> `record_push_result`/`delete_invalid_token`. Reguły wysyłki jak w rozstrzygnięciach (Flow 4). Brak tokenów -> failed `NO_DEVICE` bez retry.
- `export-products`: `POST {product_ids, format}` (JWT). Dane przez RPC/zapytania użytkownika, plik `exports/<user_id>/<unixSeconds>-<uuid>.<csv|pdf>`, odpowiedź `{ok, download_url, expires_at}`.
- `purge-exports`: cron; kasuje obiekty `exports/` starsze niż 24 h i sieroty `receipts/` bez produktu i bez draftu starsze niż 24 h; zwraca liczby.
- Funkcje czyste (importowane przez handler i testy): `_shared/thresholds.ts` `pickThreshold(daysRemaining): 30 | 7 | 1 | null`; `_shared/parse.ts` `parseReceiptText(text, todayIso)` (zachowanie jak w specs/07, wynik `{ fields, unreadable }`); `_shared/csv.ts` `toCsv(rows)`; `_shared/dates.ts` `addMonthsClamped`, `remainingDays`.
- Cron (w migracji `..._notifications.sql` i `..._exports.sql`, przez `pg_cron` + `pg_net`, adres i sekret z Supabase Vault): `send-reminders` o 09:00 UTC codziennie oraz co minutę tylko gdy istnieją należne ponowienia (`EXISTS` na `next_retry_at <= now()`); `purge-exports` co godzinę.

### src/testing w `app/supabase/tests/support/` (tworzą implementerzy, używa test-author)

- `createTestDb(opts?: { until?: string }): Promise<TestDb>`: PGlite w pamięci z atrapą schematu Supabase (`auth.users`, `auth.uid()` czytające `request.jwt.claims`, role `anon`/`authenticated`/`service_role`, `storage.buckets`, `storage.objects`, `storage.foldername()`), potem migracje (wszystkie albo do `until` = 14-cyfrowy prefiks włącznie). `TestDb` ma `query(sql, params?)` jako superuser oraz `asUser(userId: string): UserDb` (zapytania z `SET LOCAL ROLE authenticated` i `request.jwt.claims` = `{sub: userId}`, więc RLS działa), `asAnon()`, `createUser(email?): Promise<string>` (wstawia do `auth.users`, zwraca uuid), `close()`.
- `FakeClock('2026-06-15T10:00:00Z')` (`.set`, `.advanceDays`), `FakeOcr` (`.setText`, `.failWith`, `.calls`), `FakePush` (`.sent`, `.invalidTokens`, `.failTokens`, `.failTimes(n)`), `FakeFileStore` (w pamięci, `failNext('download'|'upload'|'remove'|'list'|'signedUrl')`, `objects: Map<string, Uint8Array>`, `signed: {bucket,path,ttlSeconds}[]`).
- `createFunctionDeps(db: TestDb, as?: string)`: Deps z `Rpc` na bazie testowej (jako użytkownik albo service role), fake'ami i FakeClock.
- `jpegBytes(size?)`, `pngBytes()`: małe bufory z poprawnymi sygnaturami; `extractPdfText(pdf: Uint8Array): Promise<string>` (od kroku PDF, `pdfjs-dist`).
- Dostęp do PGlite nie pozwala na prawdziwą współbieżność; `TEST_DATABASE_URL` (prawdziwy Postgres) jest opcjonalny.

### Adaptery i uruchamianie lokalne

- Adaptery produkcyjne (`index.ts`): `DevOcr` (stały przykładowy tekst paragonu), `ConsolePush` (log do konsoli) wybierane przez zmienne `OCR_MODE`/`PUSH_MODE` (`dev` domyślnie). Prawdziwe adaptery (Google Vision, Expo Push) NIE są częścią harnessu.
- Ręczna kontrola człowieka: `supabase start` (Docker), `supabase functions serve`, mobile z `EXPO_PUBLIC_SUPABASE_URL` i `EXPO_PUBLIC_SUPABASE_ANON_KEY` z wyjścia `supabase start`.

## Mobile: kontrakty

- Logowanie: `AuthAdapter { signIn(email: string, password: string): Promise<void>; signUp(email: string, password: string): Promise<void>; getSession(): Promise<{ userId: string } | null>; signOut(): Promise<void> }`. Implementacja `SupabaseAuthAdapter` na `supabase.auth` (email + hasło; lokalnie `supabase start` ma wyłączone potwierdzenie e-mail), sesja trwała w `expo-secure-store` (adapter storage dla supabase-js). `SignInScreen`: pola "Email" i "Password", przyciski "Sign in" i "Create account". Google/Apple to praca po harnessie (konfiguracja Auth + natywne SDK).
- Supabase w mobile: `src/supabase.ts` eksportuje `createSupabase(env?)` (`EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_ANON_KEY`; brak zmiennych = czytelny błąd startu). Testy nigdy nie łączą się z siecią: dostają atrapę zgodną z wąskim interfejsem `SupabaseLike` (`rpc`, `functions.invoke`, `storage.from(bucket).upload/createSignedUrl/remove`, `auth`) zdefiniowanym w `src/api/supabaseLike.ts`.
- API: `src/api/client.ts` eksportuje `createApiClient({ supabase: SupabaseLike, onUnauthenticated? })` zwracający `ApiClient` (interfejs poniżej, bez zmian dla ekranów); typy w `src/api/types.ts`. Implementacja: RPC z `specs/10`/sekcji Supabase (`{ok:false, code, fields?}` -> `ApiError`), uploady do Storage, `functions.invoke` dla OCR i eksportu. Błędy to `ApiError { code, message, fields? }`; błąd sieci to `ApiError` z code `NETWORK_ERROR`; brak sesji/401 wywołuje `onUnauthenticated` (aplikacja robi `signOut` i `router.replace('/sign-in')`) i rzuca `ApiError` UNAUTHENTICATED. Upload paragonu: klient wgrywa plik do `receipts/<userId>/<uuid>.jpg` przed `register_product` i usuwa go przy błędzie rejestracji (nie usuwa pliku z draftu OCR); błąd uploadu -> UPLOAD_FAILED; plik > 2 MB albo nie-JPEG/PNG -> VALIDATION_ERROR na polu `receipt` (Flow 1) / IMAGE_INVALID (Flow 2), sprawdzane po stronie klienta i egzekwowane przez bucket.

```ts
type FileInput = { uri: string; name: string; type: string };
interface ApiClient {
  listProducts(params?: { state?: 'all' | 'active' | 'expiring_soon' | 'expired'; q?: string; sort?: 'nearest_expiry' | 'purchase_date' | 'brand' }): Promise<ProductListItem[]>;
  getProduct(id: number): Promise<ProductDetails>;
  createProduct(input: { brand: string; model: string; serial_number?: string; store_name?: string; purchase_date: string;
    commercial_period_months?: number; commercial_terms?: string; receipt?: FileInput; draft_id?: number }): Promise<{ product_id: number }>;  // upload + RPC register_product
  updateProduct(id: number, patch: { brand?: string; model?: string; serial_number?: string | null; store_name?: string | null; purchase_date?: string;
    commercial_period_months?: number | null; commercial_terms?: string | null }): Promise<{ product: ProductDetails; warranties: unknown[] }>;
  deleteProduct(id: number): Promise<void>;
  listRepairs(productId: number): Promise<Repair[]>;
  createRepair(productId: number, input: { repair_date: string; description?: string; cost?: number; service_center?: string }): Promise<{ repair_id: number }>;
  registerDevice(input: { push_token: string; platform: 'ios' | 'android' }): Promise<void>;
  createOcrDraft(image: FileInput): Promise<{ draft_id: number; raw_image_url: string; extracted_data: { brand?: string; model?: string; purchase_date?: string; store_name?: string } }>;
  discardOcrDraft(draftId: number): Promise<void>;
  createExport(input: { product_ids: number[]; format: 'pdf' | 'csv' }): Promise<{ download_url: string; expires_at: string }>;
}
```

- Dostarczanie zależności: `ApiProvider`, `AuthProvider` i `OcrDraftProvider` (context). `useOcrDraft(): { draft: OcrDraft | null; setDraft(d: OcrDraft): void; clear(): void }`, gdzie `OcrDraft` = wynik `createOcrDraft`. `src/testing/renderWithProviders.tsx` eksportuje `renderWithProviders(ui, { api?: Partial<ApiClient>, auth?: Partial<AuthAdapter>, draft?: OcrDraft | null })` z QueryClient bez retry.
- Fixtury: `src/testing/fixtures.ts` eksportuje `productListItemFixture(overrides?)`, `productDetailsFixture(overrides?)`, `repairFixture(overrides?)`, `ocrDraftFixture(overrides?)`. Tworzy je implementer pierwszego kroku, który ich potrzebuje; kolejne kroki rozszerzają je addytywnie (nowe pola z sensownymi wartościami domyślnymi, np. `warranties` z rekordem statutory), nigdy nie usuwają pól.
- Trasy expo-router w `src/app/` tylko renderują ekrany i przekazują parametry jako propsy:
  `/sign-in` SignInScreen · `/` ProductListScreen · `/products/new` ProductFormScreen add · `/products/[id]` ProductDetailsScreen · `/products/[id]/edit` ProductFormScreen edit · `/products/[id]/delete` DeleteConfirmationScreen · `/products/[id]/repairs` RepairHistoryScreen · `/products/[id]/repairs/new` AddRepairFormScreen · `/export?ids=1,2,3` ExportScreen · `/ocr` OcrScannerScreen.
- Ekrany to osobne komponenty eksportowane z `src/screens/`: `SignInScreen`, `ProductListScreen`, `ProductDetailsScreen({ productId })`, `ProductFormScreen({ mode: 'add' } | { mode: 'edit'; productId })`, `DeleteConfirmationScreen({ productId })`, `RepairHistoryScreen({ productId })`, `AddRepairFormScreen({ productId })`, `ExportScreen({ productIds })`, `OcrScannerScreen`, `GeneralErrorScreen({ error: ApiError; onRetry: () => void; extraAction?: { label: string; onPress: () => void } })`.
- Nawigacja przez `router` z `expo-router` (testy robią `jest.mock('expo-router')`), zawsze ścieżki jako stringi: przejście do szczegółów `router.push('/products/<id>')`; Add Product `router.push('/products/new')`; Edit `router.push('/products/<id>/edit')`; Delete Product `router.push('/products/<id>/delete')`; Go to Repair History `router.push('/products/<id>/repairs')`; Add Repair `router.push('/products/<id>/repairs/new')`; Export `router.push('/export?ids=<id,id>')`; Scan Receipt `router.push('/ocr')`. Submit dodania produktu `router.replace('/products/<id>')`; Submit edycji, Submit naprawy, Cancel (formularze, Delete Confirmation) i wyjścia z OCR Scanner `router.back()`; Confirm delete i Back to Product list `router.replace('/')`.
- OCR → formularz: Confirm draft robi `setDraft(draft)` i `router.back()`; formularz Add wypełnia pola z `extracted_data`, pokazuje podgląd `raw_image_url` i wysyła `draft_id` zamiast `receipt`. Fill manually i Cancel przy istniejącym drafcie pending wołają `discardOcrDraft`, `clear()` i `router.back()`.
- Ogólny błąd żądania na ekranie renderuje `GeneralErrorScreen` z przyciskami "Retry" i "Back to Product list" (we Flow 2 przy UPLOAD_FAILED dodatkowo `extraAction` "Fill manually"). Błędy walidacji, IMAGE_INVALID, OCR_FAILED, OCR_UNREADABLE i EXPORT_EMPTY są inline.
- Selektory dla testów: teksty widoczne dokładnie jak w specs/08-interface-schema.md ("Add Product", "Export", "Edit Product", "Delete Product", "Confirm delete", "Cancel", "Submit", "Scan Receipt", "Confirm draft", "Fill manually", "Add Repair", "Go to Repair History", "Retry", "Back to Product list", "No products yet", "No commercial warranty", "Are you sure? Deletes warranties, repairs and notification logs") oraz "Sign in", "Download", "PDF", "CSV", "Nothing to export" (komunikat EXPORT_EMPTY). Etykiety pól (`accessibilityLabel`, dostępne przez `getByLabelText`): "Email", "Brand", "Model", "Serial number", "Store", "Purchase date", "Commercial warranty period (months)", "Commercial warranty terms", "Repair date", "Description", "Cost", "Service center", "Search". Komunikat błędu pola: tekst `message` z `fields` backendu pod polem. Dla elementów bez stałego tekstu `testID` w kebab-case: `receipt-preview`, `badge-<product_id>` (tekst "Active" / "Expiring soon" / "Expired"), `days-remaining-<product_id>` (tekst "<N> days remaining" albo "Expired <N> days ago"), `filter-state-<all|active|expiring_soon|expired>`, `sort-<nearest_expiry|purchase_date|brand>`, `select-<product_id>` (checkbox), `warranty-commercial`, `warranty-statutory`, `last-service-date`.
- UI: bez systemu designu; komponenty bazowe React Native, prosty plik motywu (`src/theme.ts`), czytelne odstępy, jedna spójna paleta, czytelne stany pusty/ładowanie/błąd. Treści po angielsku. Wygląd NIE jest weryfikowany przez harness; człowiek ocenia go ręcznie po każdym kroku mobilnym (README).
- Push: `src/push/register.ts` eksportuje `registerForPush(api: Pick<ApiClient, 'registerDevice'>): Promise<'registered' | 'denied' | 'unavailable'>` (prośba o zgodę `expo-notifications`; po zgodzie token z `getExpoPushTokenAsync({ projectId })` i `registerDevice({ push_token, platform: Platform.OS })`; brak `projectId` lub błąd tokenu → 'unavailable'). `src/push/useNotificationNavigation.ts` eksportuje hook `useNotificationNavigation()`: tap (listener odpowiedzi oraz `getLastNotificationResponseAsync` przy zimnym starcie) → `router.push('/products/<data.product_id>')`. Oba są montowane wyłącznie w `src/app/_layout.tsx` (po zalogowaniu, raz na sesję), nigdy w providerach ani ekranach.

## Rozstrzygnięcia szczegółowe (luki w specs)

Tłumaczenie na Supabase (obowiązuje w całej tej sekcji): „trasa/endpoint HTTP" = RPC lub Edge Function z sekcji Supabase; „status HTTP i `{code,message,fields}`" = `{ok:false, code, fields?}` (statusy HTTP nie istnieją, 401 tylko dla `send-reminders` bez sekretu); „`receipt_url`" = `receipt_path` w bazie (klient tworzy podpisany URL 900 s); „`storage.put/delete`" = Storage Supabase; „`lockProduct`" = `lock_product`; `ROUTE_NOT_FOUND` i obsługa nieprawidłowego JSON nie istnieją. Reguły semantyczne (walidacja, sortowanie, progi, kody, kolejność kroków) pozostają bez zmian.

Błędy i logowanie:
- `flow` w error_logs wg trasy: POST /products → FLOW_1; /ocr-drafts* → FLOW_2; GET /products i GET /products/:id → FLOW_3; /devices* i job przypomnień → FLOW_4; /products/:id/repairs* → FLOW_5; POST /exports i purge eksportów → FLOW_6; PATCH /products/:id → FLOW_7; DELETE /products/:id → FLOW_8; pozostałe → SYSTEM.
- Nieoczekiwany błąd bazy: FLOW_1, FLOW_7, FLOW_8 → TRANSACTION_FAILED; FLOW_5 → DB_ERROR; FLOW_6 → EXPORT_GENERATION_FAILED; pozostałe → INTERNAL_ERROR. Błąd `storage.put` we Flow 1 i 2 → UPLOAD_FAILED; błąd storage we Flow 6 → STORAGE_ERROR.
- Testy nie sprawdzają treści `message` (tylko `code`, `fields[].field` i status HTTP).

Produkt (Flow 1, 3, 7):
- brand, model, serial_number, store_name są przycinane i zapisywane po przycięciu; pusty string w polu opcjonalnym = null.
- Pusty string w opcjonalnym polu formularza = pole nieobecne (klient wysyła `null`/pomija); liczby w JSON muszą być całkowite tam, gdzie spec tego wymaga.
- purchase_date: ścisły format `YYYY-MM-DD` i istniejąca data kalendarzowa; zakres włącznie od `addMonthsClamped(today, -240)` do `today + 1 dzień`.
- Plik obrazu: maks. 2 MB po optymalizacji, typy `image/jpeg` i `image/png` (po sygnaturze bajtów, deklarowany content-type klienta jest ignorowany przez funkcje, bucket egzekwuje MIME). Flow 1: brak, zły typ lub za duży paragon → VALIDATION_ERROR na polu `receipt`. Flow 2: te same przypadki → IMAGE_INVALID.
- `receipt` razem z `draft_id` → VALIDATION_ERROR na polu `receipt`. Żadnego z nich → VALIDATION_ERROR na polu `receipt`.
- POST /products: E1 zwraca 201 `{product_id}`; od E2-02 `{product_id, warranties: [{type, period_months, expiry_date}]}`.
- GET /products/:id: `{product_id, brand, model, serial_number, store_name, purchase_date, created_at, receipt_url, warranties, last_service_date}`; `receipt_url` podpisany na 900 s; `warranties` (od E2) posortowane po `type` alfabetycznie, każda `{type, period_months, expiry_date, remaining_days, state, terms}`; `last_service_date` (od E4) albo null.
- Produkt bez rekordów gwarancji (od E2-03): GET szczegółów i GET listy → 500 WARRANTY_NOT_FOUND.
- PATCH: body JSON; pole spoza listy edytowalnych (w tym `receipt`, `receipt_image_url`, `draft_id`) → VALIDATION_ERROR na tym polu; null w brand, model, purchase_date → VALIDATION_ERROR; puste `{}` → 200 bez zmian. Odpowiedź 200 `{product, warranties}`, gdzie `product` ma pola jak GET szczegółów bez `warranties` i `last_service_date`, a `warranties` to `[{type, period_months, expiry_date, terms}]`.
- Lista: `q` przycinane, maks. 100 znaków, dopasowanie bez rozróżniania wielkości liter jako podciąg brand albo model (znaki `%` i `_` traktowane dosłownie). Sortowanie: `nearest_expiry` rosnąco (domyślne), `purchase_date` malejąco (najnowsze najpierw), `brand` rosnąco bez rozróżniania wielkości liter, potem model; remisy zawsze po `product_id` rosnąco. Nieznany `state` lub `sort`, albo `q` > 100 znaków → VALIDATION_ERROR (FLOW_3). Badge `expiring_soon` = 0-30 dni.

Powiadomienia (Flow 4):
- POST /devices: upsert po `push_token` (istniejący token przechodzi na bieżącego użytkownika i dostaje nową platformę), 201 `{device_id}`. DELETE /devices/:push_token kasuje tylko urządzenie bieżącego użytkownika i zawsze zwraca 204.
- Wiadomość: `title` = "Warranty expiring", `body` = `<brand> <model>: <commercial|statutory> warranty expires in <N> days` dosłownie wg specs/01 (także dla N = 1 i 0), N liczone w chwili próby, `data` = `{product_id}`.
- Bieg joba: (1) wybór należnych gwarancji (dni 0-30, `pickThreshold`, brak logu dla progu) i dla każdej osobna transakcja z `lockProduct`, ponownym sprawdzeniem expiry_date i `INSERT ... ON CONFLICT DO NOTHING` logu pending (to są `created`); (2) do wysyłki trafiają nowe logi oraz logi pending z poprzednich biegów (crash) niewygasłych gwarancji; (3) pierwsza próba dla wszystkich, potem rundy retry: dopóki kolejka nieudanych nie jest pusta i runda < 3, jedno `sleep` (60 000, 300 000, 900 000) na rundę dla całej kolejki, `retry_count + 1`, ponowna próba. `FakeSleep.calls` w jednym biegu to więc co najwyżej `[60000, 300000, 900000]`.
- Próba: najpierw sprawdzenie, że log istnieje, a expiry_date gwarancji jest równa tej z wyboru; jeśli nie, próba i dalsze ponowienia są pomijane bez błędu. Brak urządzeń właściciela → failed, `last_error` NO_DEVICE, bez retry. Wysyłka do wszystkich urządzeń; `invalid_token` kasuje urządzenie; sukces = co najmniej jeden wynik 'ok' → status sent, `sent_at`. Jeśli wszystkie urządzenia okazały się nieprawidłowe → failed NO_DEVICE. Inaczej porażka: po wyczerpaniu 3 ponowień → failed, `last_error` = treść błędu, wpis PUSH_FAILED w error_logs (FLOW_4).
- Wynik `runReminderJob`: `created` = nowe logi, `sent` i `failed` = logi, które w tym biegu dostały ten status.

Naprawy (Flow 5):
- Body JSON. `cost` to liczba JSON (nie string), 0-9 999 999.99, co najwyżej 2 miejsca po przecinku; w odpowiedziach number albo null.
- GET /products/:id/repairs: `[{repair_id, repair_date, description, cost, service_center, created_at}]`, sortowanie `repair_date` malejąco, potem `repair_id` malejąco.

OCR (Flow 2):
- Kolejność: walidacja obrazu → `storage.put` → `ocr.recognize` → parse → INSERT draftu. Przy OCR_FAILED i OCR_UNREADABLE wgrany obraz jest kasowany, draft nie powstaje.
- Kwoty w parserze: `\d+[.,]\d{2}` (kropka albo przecinek), nie będące częścią daty; w linii z kilkoma kwotami liczy się największa.
- `extracted_data` zawiera tylko znalezione klucze. `raw_image_url` w odpowiedzi jest podpisany (900 s); w bazie jest object URL.
- POST /products z `draft_id`: pola produktu pochodzą z żądania (nie z draftu); paragon = `raw_image_url` draftu; przy błędzie transakcji obraz draftu NIE jest kasowany. Discard nie kasuje obrazu.

Eksport (Flow 6):
- `product_ids` deduplikowane; element niebędący dodatnią liczbą całkowitą albo > 500 id → VALIDATION_ERROR; `[]` → 422 EXPORT_EMPTY (logowane); cudzy lub nieistniejący produkt → PRODUCT_NOT_FOUND.
- Plik w `exports/<unixSeconds>-<uuid>.<ext>`; `download_url` = `fileStore.signedUrl('exports', path, 86400)`, `expires_at` = teraz + 24 h (ISO 8601 UTC); linki do paragonów w dokumencie = `signedUrl(receipt, 86400)`. Kasowanie po 24 h: funkcja `purge-exports` co godzinę (cron).
- CSV: kolumny ze specs/07 w tej kolejności, separator `,`, koniec linii `\n`, UTF-8 bez BOM, cudzysłowy RFC 4180 dla pól z przecinkiem, cudzysłowem lub nową linią; reguła apostrofu tylko dla pól tekstowych (brand, model, serial_number, store_name), stosowana przed cudzysłowami; `repairs_total_cost` z dwoma miejscami po przecinku (`0.00` gdy brak napraw); kolejność wierszy wg kolejności `product_ids`.
- PDF: pdfkit z osadzonym fontem TTF obsługującym polskie znaki (z paczki npm, np. `dejavu-fonts-ttf`). Sekcja produktu: "<brand> <model>", pola produktu, linie "Commercial warranty: <active|expired>, expires <data>" albo "No commercial warranty", "Statutory warranty: <active|expired>, expires <data>", "Repairs:" z liniami "<data> | <opis> | <koszt> | <serwis>" albo "No repairs", "Receipt: <link>".
- Ekran Export (mobile): podsumowanie z `getProduct` dla każdego wybranego id (brand, model, daty wygaśnięcia gwarancji, last service date). Lista: Export eksportuje zaznaczone produkty, a gdy nic nie zaznaczono, wszystkie aktualnie przefiltrowane.

## Czego harness NIE robi

Prawdziwe adaptery zewnętrzne (Supabase Auth, Supabase Storage, Google Vision, Expo Push z EAS), publikacja w sklepach, CI/CD, hosting, usuwanie konta i retencja danych (specs/01), wygląd pixel-perfect.
