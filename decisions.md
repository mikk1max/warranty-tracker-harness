# Decisions and defaults

STATUS: PROPOZYCJA do zatwierdzenia przez człowieka przed pierwszym `node harness.js run`. Po zatwierdzeniu plik jest zamrożony (agenci go nie zmieniają). Jeśli czegoś brakuje, agent wybiera najprostszą opcję zgodną z tym plikiem i specs/, zapisuje decyzję w swoim sygnale i NIE pyta.

Pierwszeństwo: decisions.md > specs/07-technical-decisions.md > reszta specs/. To, co tu jest sprzeczne z HLD, jest świadomym wyborem wykonawczym.

## Zasada naczelna: wszystko działa lokalnie, bez kont zewnętrznych

Harness buduje aplikację, którą da się uruchomić i przetestować bez Supabase (Auth, Storage), Google Vision i Expo Push. Każdy zewnętrzny serwis jest PORTEM (interfejs) z adapterem lokalnym/fake. Prawdziwe adaptery to osobna, ręczna praca po harnessie (patrz README). Docelowa produkcja: Supabase (Postgres, Auth, Storage).

## Struktura repo (app/ to osobne repo git)

```
app/
  backend/    Node >= 22.13, TypeScript (strict, ESM), Fastify 5, @fastify/multipart, zod, vitest, @electric-sql/pglite, pg, node-cron, pdfkit
  mobile/     Expo SDK 58, TypeScript strict, expo-router, @tanstack/react-query, react-hook-form + zod, jest-expo + @testing-library/react-native
```

Menedżer pakietów: npm, `package-lock.json` w repo. Brak monorepo-tooling (osobne package.json). Testy zamrożone: `app/backend/tests/frozen/` i `app/mobile/tests/frozen/` (pisze je wyłącznie rola test-author). Skrypty npm w obu częściach: `test`, `typecheck` (`tsc --noEmit`); w backendzie także `dev`.

## Platforma i wersje mobile: iOS-first, Expo SDK 58

- Priorytet: iOS (iPhone). Ręczne QA na iOS Simulator (Xcode) przez `npx expo start --ios`; CLI sam instaluje w symulatorze Expo Go zgodne z SDK. Fizyczny iPhone opcjonalnie (Expo Go, `EXPO_PUBLIC_API_URL=http://<LAN-IP>:3000`). Android: kod musi się kompilować i przechodzić testy; bez ręcznego QA.
- Expo SDK 58 (`expo ~58.1.4`, stabilne od 2026-09-29; SDK 59 to w chwili decyzji canary). Scaffold: `npx create-expo-app app/mobile --template expo-template-blank-typescript@sdk-58 --no-install`, potem `npm install` (szablon `@latest` może już wskazywać inne SDK). Paczki natywne i `expo-*` wyłącznie przez `npx expo install <pkg>` (wersje zgodne z SDK). Zakaz podbijania SDK w trakcie harnessu.
- React Native i React w wersjach wyznaczonych przez SDK 58 (RN 0.89, React 19). New Architecture (domyślna).
- Testy: `jest-expo` 58 z presetem `jest-expo/ios` (Platform.OS = 'ios' w testach). Globalny `jest.setup.ts` (pisze implementer, nie jest zamrożony) mockuje moduły natywne: `expo-secure-store`, `expo-notifications`, `expo-image-picker`, `expo-constants`, `react-native-safe-area-context`. Test może nadpisać mock lokalnie.
- `app.json`: `name` "Warranty Tracker", `slug` "warranty-tracker", `scheme` "warrantytracker", `ios.bundleIdentifier` i `android.package` = `com.mikk1max.warrantytracker` (placeholder), `ios.supportsTablet: false`. Pluginy: `expo-router`, `expo-secure-store`, `expo-notifications`, `expo-image-picker` z tekstami uprawnień `cameraPermission` ("Warranty Tracker uses the camera to photograph receipts.") i `photosPermission` ("Warranty Tracker uses your photos to attach receipts.").
- UI na iOS: `SafeAreaView` z `react-native-safe-area-context`; formularze w `KeyboardAvoidingView` (`behavior="padding"` na iOS) i `ScrollView` z `keyboardShouldPersistTaps="handled"`.
- Pola dat (Purchase date, Repair date) to `TextInput` w formacie `YYYY-MM-DD` (bez natywnego pickera), walidowane klientem tym samym formatem co backend.
- Obrazy: `expo-image-picker` (kamera i galeria), `mediaTypes: ['images']`, `quality: 0.8` (iOS konwertuje wtedy HEIC na JPEG i zmniejsza plik). Backend nadal przyjmuje HEIC.
- Pobranie eksportu: `Linking.openURL(download_url)` z `react-native` (Safari na iOS).
- Push: prawdziwy token Expo wymaga EAS `projectId` (konto Expo), co jest poza harnessem. Brak `projectId` lub błąd pobrania tokenu = brak rejestracji, bez crasha i bez komunikatu dla użytkownika. Push jest weryfikowany testami z mockami.

## Backend: porty (src/ports.ts) i punkty styku testów

Zamrożone testy opierają się WYŁĄCZNIE na poniższych nazwach i sygnaturach. Implementer może je rozszerzać addytywnie (nowe metody/pola opcjonalne), nigdy nie zmieniać istniejących.

```ts
export type Clock = { now(): Date; today(): string };          // today() = data UTC YYYY-MM-DD
export type Sleep = (ms: number) => Promise<void>;
export interface Db {
  query<T = any>(sql: string, params?: unknown[]): Promise<{ rows: T[] }>;
  transaction<T>(fn: (tx: Db) => Promise<T>): Promise<T>;
}
export interface Storage {
  put(key: string, data: Buffer, contentType: string): Promise<string>;   // zwraca object URL (np. "local://receipts/abc.jpg")
  get(url: string): Promise<{ data: Buffer; contentType: string } | null>;
  delete(url: string): Promise<void>;
  signedUrl(url: string, ttlSeconds: number): Promise<string>;
  list(prefix: string): Promise<string[]>;                                 // object URL-e kluczy zaczynających się od prefix
}
export interface OcrService { recognize(image: Buffer, contentType: string): Promise<string>; }  // zwraca tekst; rzuca przy błędzie/timeout
export type PushMessage = { token: string; title: string; body: string; data: { product_id: number } };
export type PushResult = { token: string; status: 'ok' | 'invalid_token' | 'error'; error?: string };
export interface PushService { send(messages: PushMessage[]): Promise<PushResult[]>; }
export interface AuthVerifier { verify(token: string): Promise<{ authId: string; email: string }>; }  // rzuca przy nieprawidłowym tokenie
export interface Deps { db: Db; clock: Clock; sleep: Sleep; storage: Storage; ocr: OcrService; push: PushService; auth: AuthVerifier; }
```

- Serwisy domenowe NIGDY nie wołają `new Date()` ani `setTimeout` bezpośrednio: używają `deps.clock` i `deps.sleep` (testowalność dat i retry).
- Timeout OCR (15 s) należy do adaptera OCR (np. `AbortSignal.timeout` w prawdziwym adapterze), NIE do domeny: domena nie ściga `ocr.recognize` z `deps.sleep`. Każdy wyjątek z `recognize` to OCR_FAILED.
- `buildApp(deps: Deps): FastifyInstance` w `src/app.ts` (instancja nieuruchomiona; testy używają `app.inject`).
- Klucze obiektów w storage: paragony i obrazy OCR `receipts/<uuid>.<jpg|png|heic>`, eksporty `exports/<unixSeconds>-<uuid>.<csv|pdf>` (unixSeconds z `deps.clock` w chwili utworzenia).
- Daty w API zawsze jako stringi `YYYY-MM-DD` (adapter DB nie może zwracać obiektów Date do odpowiedzi).

### Migracje i baza (zgodne z późniejszym Supabase)

- Kod aplikacji i zapytania SQL piszemy ręcznie (bez ORM).
- Pliki w `app/backend/migrations/`, nazwy ustalone: `0001_foundation.sql` (users, error_logs), `0002_products.sql`, `0003_warranties.sql` (warranty_records + rękojmia dla istniejących produktów), `0004_notifications.sql` (devices, notification_logs), `0005_repairs.sql`, `0006_ocr.sql`. Migracja tworzy tylko tabele własnego epika (specs/03-database.sql, 09-epics), razem z indeksami z specs/03 dotyczącymi tych tabel.
- `runMigrations(db: Db, opts?: { until?: string }): Promise<string[]>` w `src/db/migrate.ts`: stosuje pliki w kolejności nazw, każdy w osobnej transakcji, zapisuje zastosowane w tabeli `schema_migrations (version TEXT PRIMARY KEY, applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP)`, jest idempotentny, zwraca nazwy zastosowanych teraz. `until` = 4-cyfrowy prefiks ostatniej migracji do zastosowania (włącznie), np. `'0002'`.
- Pliki migracji to czysty SQL PostgreSQL: bez `BEGIN`/`COMMIT` (transakcję robi runner), bez `CREATE EXTENSION`, bez cech specyficznych dla PGlite. Każda migracja kończy się `ALTER TABLE <t> ENABLE ROW LEVEL SECURITY;` dla każdej swojej tabeli (runner robi to samo dla `schema_migrations`): w Supabase schemat `public` jest wystawiony przez Data API, a backend łączy się jako właściciel tabel i RLS go nie ogranicza.
- Kolumny TIMESTAMP zostają jak w specs/03 (bez strefy); sesja DB pracuje w UTC.
- Adaptery Db: `src/db/pglite.ts` (PGlite, katalog albo pamięć) i `src/db/pg.ts` (`pg.Pool`, `options: '-c TimeZone=UTC'`). Oba zwracają: DATE jako string `YYYY-MM-DD`, TIMESTAMP jako string ISO 8601 UTC z `Z`, NUMERIC jako number, JSONB jako obiekt. Zagnieżdżone `transaction` w `tx` używa tego samego połączenia (bez nowej transakcji).
- Dla Supabase: połączenie bezpośrednie albo session pooler (port 5432), nie transaction pooler. `users.auth_id` przechowuje `sub` z tokenu (UUID jako tekst), bez FK do `auth.users`.

### src/testing (tworzą implementerzy E0-01 i E0-02, używa test-author)

Eksport z `src/testing/index.ts`:
- `FakeClock`: `new FakeClock('2026-06-15T10:00:00Z')`, `.set(iso)`, `.advanceDays(n)`, implementuje `Clock`.
- `FakeSleep`: implementuje `Sleep`, zapisuje `calls: number[]`, `.onCall(fn: (ms: number) => void | Promise<void>)` (fn jest wywoływana i awaitowana przed rozwiązaniem sleep; pozwala symulować zdarzenia „w trakcie oczekiwania”), potem kończy natychmiast.
- `FakeStorage`: w pamięci; `put` zwraca `fake://<key>`; `objects: Map<string, Buffer>` (klucz = object URL); `signedUrl(url, ttl)` zwraca `<url>?ttl=<ttl>` i zapisuje `signed: { url: string; ttlSeconds: number }[]`; `failNext('put' | 'get' | 'delete' | 'signedUrl' | 'list')` (następne wywołanie tej metody rzuca).
- `FakeOcr`: `.setText(text)`, `.failWith(error)`, `.calls`.
- `FakePush`: `.sent: PushMessage[]`, `.invalidTokens: Set<string>`, `.failTokens: Set<string>`, `.failTimes(n)` (pierwsze n wywołań `send` zwraca status 'error' dla wszystkich wiadomości), `.onSend(fn: (messages: PushMessage[]) => void | Promise<void>)` (awaitowana przed wyliczeniem wyników).
- `DevAuth`: implementuje `AuthVerifier`; token `dev:<email>` → `{authId: 'dev:<email>', email}`; inny format rzuca.
- `faultyDb(inner: Db, opts: { failOn: RegExp; times?: number }): Db`: przepuszcza zapytania do `inner`, ale rzuca `Error('injected db failure')`, gdy SQL pasuje do `failOn` (także wewnątrz `transaction`); `times` ogranicza liczbę awarii (domyślnie bez limitu).
- `createTestDb(opts?: { until?: string }): Promise<Db>`: PGlite w pamięci z migracjami (wszystkimi albo do `until`). Jeśli ustawione `TEST_DATABASE_URL`, używa prawdziwego Postgresa (`DROP SCHEMA public CASCADE; CREATE SCHEMA public` przed migracjami).
- `createTestApp(opts?: { configure?: (app: FastifyInstance) => void; deps?: Partial<Deps>; wrapDb?: (db: Db) => Db; until?: string })` zwraca `{ app, db, deps, fakes: { clock, sleep, storage, ocr, push }, headers(email?: string): Record<string,string>, close(): Promise<void> }`. `db` to surowa baza testowa (bez `wrapDb`), `deps.db` to baza po `wrapDb`. `headers()` daje `Authorization: Bearer dev:<email>` (domyślnie `user@example.com`). `configure` pozwala testowi dołożyć trasę przed `ready()`. Domyślny FakeClock: `2026-06-15T10:00:00Z`.
- `multipart(fields: Record<string,string>, files?: Record<string,{filename:string; contentType:string; data:Buffer}>)` zwraca `{ payload, headers }` do `app.inject`.
- `jpegBuffer(size?)`, `pngBuffer()`, `heicBuffer()`: małe bufory z poprawnymi sygnaturami typów (`size` pozwala zbudować bufor o dokładnym rozmiarze, np. na granicę 10 MB).
- `extractPdfText(pdf: Buffer): Promise<string>` (od E6-03, przez `pdfjs-dist`): tekst wszystkich stron do asercji na treści PDF.

## Backend: konwencje

- Błędy: klasa `AppError(code, httpStatus, message, fields?)`. Centralny handler zwraca `{code, message, fields?}` i zapisuje wiersz do error_logs (user_id, flow, error_code, message, context z request_id i id-kami), z wyjątkiem UNAUTHENTICATED. Nieoczekiwany wyjątek: 500 `INTERNAL_ERROR` (decyzja wykonawcza, spoza katalogu), logowany; klient pokazuje General Error Screen.
- Auth middleware: `Authorization: Bearer <token>` → `deps.auth.verify`; przy pierwszym żądaniu `INSERT ... ON CONFLICT (auth_id) DO NOTHING` w users (auth_id, email; email nie jest później aktualizowany); brak/nieprawidłowy token → 401 UNAUTHENTICATED. Bez auth: `GET /health` (`{status:'ok'}`) i `GET /files/*`.
- Blokady: wszystkie zapisy zależne od stanu produktu (Flow 4 tworzenie logu, Flow 5, Flow 7) biorą `SELECT ... FOR UPDATE` na wierszu produktu przez jeden helper `lockProduct(tx, userId, productId)` w `src/db/locks.ts`. Brak wiersza → PRODUCT_NOT_FOUND. PGlite nie pozwala przetestować prawdziwej współbieżności, dlatego poprawność blokad sprawdza detektyw przeglądem kodu (grep `lockProduct`), a testy współbieżności z `TEST_DATABASE_URL` są opcjonalne.
- Funkcje czyste wyodrębnione do testowania (nazwy i sygnatury ustalone tu):
  - `src/warranty/dates.ts`: `addMonthsClamped(isoDate: string, months: number): string` (months może być ujemne), `remainingDays(expiry: string, today: string): number`, `warrantyState(expiry: string, today: string): 'active' | 'expired'`, `computeBadge(records: {expiry_date: string}[], today: string): { nearest_expiry_date: string; days_remaining: number; badge: 'active' | 'expiring_soon' | 'expired' }`.
  - `src/jobs/thresholds.ts`: `pickThreshold(daysRemaining: number): 30 | 7 | 1 | null` (najmniejszy próg z {30,7,1} z dni <= próg; null gdy dni < 0 lub > 30).
  - `src/jobs/reminders.ts`: `runReminderJob(deps: Deps): Promise<{ created: number; sent: number; failed: number }>`. Opóźnienia retry: 60_000, 300_000, 900_000 ms przez `deps.sleep`.
  - `src/ocr/parse.ts`: `parseReceiptText(text: string, todayIso: string): { fields: { brand?: string; model?: string; purchase_date?: string; store_name?: string }; unreadable: boolean }`.
  - `src/export/csv.ts`: `toCsv(rows: Record<string, string | number | null>[]): string` z regułą apostrofu dla komórek zaczynających się od `= + - @`.
  - `src/export/purge.ts`: `purgeExpiredExports(deps: Deps): Promise<number>` kasuje obiekty `exports/` starsze niż 24 h (wg unixSeconds w kluczu i `deps.clock`), zwraca liczbę skasowanych.
- Scheduler: `src/scheduler.ts` eksportuje `startScheduler(deps: Deps, opts?: { schedule?: typeof cron.schedule }): { stop(): void }`; rejestruje przez node-cron (strefa UTC) `runReminderJob` na `0 9 * * *`, a od E6-02 także `purgeExpiredExports` na `0 * * * *`. Wyjątek zadania jest logowany do error_logs (flow FLOW_4 lub FLOW_6, error_code `JOB_FAILED`) i nie zatrzymuje schedulera.

## Backend: adaptery lokalne i serwer (uruchamialne bez kont)

- `src/storage/local.ts`: `new LocalStorage({ dir: string; secret: string; clock: Clock; publicBaseUrl: string })`, pliki w `dir`, URL-e `local://<key>`; `signedUrl` zwraca ABSOLUTNY URL `<publicBaseUrl>/files/<key>?exp=<unix>&sig=<hmac-sha256>` (ważność z `Clock`). `registerFileRoute(app: FastifyInstance, storage: LocalStorage): void` dodaje `GET /files/*` (bez auth): plik z jego content-type albo 403 `{code:'FORBIDDEN'}` przy złym podpisie lub po wygaśnięciu (nie logowane).
- `src/ocr/dev.ts` `DevOcr`: zwraca stały przykładowy tekst paragonu (ze sklepem, datą i produktem w formatach z specs/07).
- `src/push/console.ts` `ConsolePush`: loguje wiadomości, zwraca 'ok'.
- `DevAuth` jak wyżej (produkcyjnie używany przy `AUTH_MODE=dev`).
- `src/server.ts` eksportuje `createServer(env?: Record<string, string | undefined>): Promise<{ app: FastifyInstance; deps: Deps; start(): Promise<string>; stop(): Promise<void> }>` (domyślnie `process.env`). Zmienne: `PORT` (3000), `HOST` (`0.0.0.0`, żeby iPhone/symulator w sieci LAN łączył się z backendem), `DATA_DIR` (`.data`; PGlite w `<DATA_DIR>/db`, pliki w `<DATA_DIR>/files`), `DATABASE_URL` (jeśli ustawione → adapter `pg` zamiast PGlite), `PUBLIC_BASE_URL` (domyślnie `http://localhost:<PORT>`), `FILE_URL_SECRET` (jeśli brak: losowy przy starcie, z ostrzeżeniem w logu), `AUTH_MODE` (tylko `dev`; inna wartość → błąd startu). `createServer` stosuje migracje, buduje Deps z adapterami lokalnymi (LocalStorage, DevOcr, ConsolePush, DevAuth, prawdziwy zegar i sleep), rejestruje `/files/*`; `start()` nasłuchuje na HOST:PORT, uruchamia scheduler (od E3-06) i zwraca adres; `stop()` zatrzymuje scheduler i serwer.
- `src/main.ts`: `npm run dev` uruchamia `createServer().then(s => s.start())`.
- Prawdziwe adaptery (Supabase Auth, Supabase Storage/S3, Google Vision, Expo Push) NIE są częścią harnessu.

## Mobile: kontrakty

- Logowanie: `AuthAdapter { signIn(email?): Promise<void>; getToken(): Promise<string | null>; signOut(): Promise<void> }`. Domyślnie `DevAuthAdapter`: ekran `SignInScreen` z polem "Email" i przyciskiem "Sign in", token `dev:<email>`, trwały w `expo-secure-store`. Prawdziwy dostawca (Supabase Auth) to praca po harnessie.
- API: `src/api/client.ts` eksportuje `createApiClient({ baseUrl, getToken, fetchImpl?, onUnauthenticated? })`; typy w `src/api/types.ts`. Błędy to `ApiError { code, message, fields? }` (z kształtu `{code, message, fields}` backendu); błąd sieci to `ApiError` z code `NETWORK_ERROR`. Odpowiedź 401 wywołuje `onUnauthenticated` (aplikacja robi `signOut` i `router.replace('/sign-in')`) i rzuca `ApiError` UNAUTHENTICATED. `EXPO_PUBLIC_API_URL` ustawia baseUrl.

```ts
type FileInput = { uri: string; name: string; type: string };
interface ApiClient {
  listProducts(params?: { state?: 'all' | 'active' | 'expiring_soon' | 'expired'; q?: string; sort?: 'nearest_expiry' | 'purchase_date' | 'brand' }): Promise<ProductListItem[]>;
  getProduct(id: number): Promise<ProductDetails>;
  createProduct(input: { brand: string; model: string; serial_number?: string; store_name?: string; purchase_date: string;
    commercial_period_months?: number; commercial_terms?: string; receipt?: FileInput; draft_id?: number }): Promise<{ product_id: number }>;  // multipart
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

Błędy i logowanie:
- `flow` w error_logs wg trasy: POST /products → FLOW_1; /ocr-drafts* → FLOW_2; GET /products i GET /products/:id → FLOW_3; /devices* i job przypomnień → FLOW_4; /products/:id/repairs* → FLOW_5; POST /exports i purge eksportów → FLOW_6; PATCH /products/:id → FLOW_7; DELETE /products/:id → FLOW_8; pozostałe → SYSTEM.
- Nieoczekiwany błąd bazy: FLOW_1, FLOW_7, FLOW_8 → TRANSACTION_FAILED; FLOW_5 → DB_ERROR; FLOW_6 → EXPORT_GENERATION_FAILED; pozostałe → INTERNAL_ERROR. Błąd `storage.put` we Flow 1 i 2 → UPLOAD_FAILED; błąd storage we Flow 6 → STORAGE_ERROR.
- Nieprawidłowy JSON w body → 400 VALIDATION_ERROR z polem `body`. Nieznana trasa → 404 `{code:'ROUTE_NOT_FOUND'}`, nie logowane.
- Testy nie sprawdzają treści `message` (tylko `code`, `fields[].field` i status HTTP).

Produkt (Flow 1, 3, 7):
- brand, model, serial_number, store_name są przycinane i zapisywane po przycięciu; pusty string w polu opcjonalnym = null.
- Multipart (POST): pusty string w dowolnym polu = pole nieobecne; liczby przychodzą jako tekst i muszą być całkowite w zapisie dziesiętnym.
- purchase_date: ścisły format `YYYY-MM-DD` i istniejąca data kalendarzowa; zakres włącznie od `addMonthsClamped(today, -240)` do `today + 1 dzień`.
- Plik obrazu: maks. 10 MB = 10 485 760 bajtów włącznie (limit `@fastify/multipart` ustawiony powyżej, żeby przekroczenie dało błąd domenowy). Typ rozpoznawany po sygnaturze bajtów (JPEG `FF D8 FF`, PNG `89 50 4E 47 0D 0A 1A 0A`, HEIC: `ftyp` od bajtu 4 z marką heic/heix/hevc/mif1/msf1), deklarowany content-type jest ignorowany, a do storage trafia typ rozpoznany. Flow 1: brak, zły typ lub za duży paragon → VALIDATION_ERROR na polu `receipt`. Flow 2: te same przypadki → IMAGE_INVALID.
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
- Plik w `exports/<unixSeconds>-<uuid>.<ext>`; `download_url` = `signedUrl(url, 86400)`, `expires_at` = teraz + 24 h (ISO 8601 UTC); linki do paragonów w dokumencie = `signedUrl(receipt, 86400)`. Kasowanie po 24 h: `purgeExpiredExports` co godzinę (w Supabase/S3 dodatkowo reguła lifecycle na `exports/`).
- CSV: kolumny ze specs/07 w tej kolejności, separator `,`, koniec linii `\n`, UTF-8 bez BOM, cudzysłowy RFC 4180 dla pól z przecinkiem, cudzysłowem lub nową linią; reguła apostrofu tylko dla pól tekstowych (brand, model, serial_number, store_name), stosowana przed cudzysłowami; `repairs_total_cost` z dwoma miejscami po przecinku (`0.00` gdy brak napraw); kolejność wierszy wg kolejności `product_ids`.
- PDF: pdfkit z osadzonym fontem TTF obsługującym polskie znaki (z paczki npm, np. `dejavu-fonts-ttf`). Sekcja produktu: "<brand> <model>", pola produktu, linie "Commercial warranty: <active|expired>, expires <data>" albo "No commercial warranty", "Statutory warranty: <active|expired>, expires <data>", "Repairs:" z liniami "<data> | <opis> | <koszt> | <serwis>" albo "No repairs", "Receipt: <link>".
- Ekran Export (mobile): podsumowanie z `getProduct` dla każdego wybranego id (brand, model, daty wygaśnięcia gwarancji, last service date). Lista: Export eksportuje zaznaczone produkty, a gdy nic nie zaznaczono, wszystkie aktualnie przefiltrowane.

## Czego harness NIE robi

Prawdziwe adaptery zewnętrzne (Supabase Auth, Supabase Storage, Google Vision, Expo Push z EAS), publikacja w sklepach, CI/CD, hosting, usuwanie konta i retencja danych (specs/01), wygląd pixel-perfect.
