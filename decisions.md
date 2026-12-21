# Decisions and defaults

STATUS: PROPOZYCJA do zatwierdzenia przez człowieka przed pierwszym `node harness.js run`. Po zatwierdzeniu plik jest zamrożony (agenci go nie zmieniają). Jeśli czegoś brakuje, agent wybiera najprostszą opcję zgodną z tym plikiem i specs/, zapisuje decyzję w swoim sygnale i NIE pyta.

Pierwszeństwo: decisions.md > specs/07-technical-decisions.md > reszta specs/. To, co tu jest sprzeczne z HLD, jest świadomym wyborem wykonawczym.

## Zasada naczelna: wszystko działa lokalnie, bez kont zewnętrznych

Harness buduje aplikację, którą da się uruchomić i przetestować bez Firebase, Google Vision, S3 i Expo Push. Każdy zewnętrzny serwis jest PORTEM (interfejs) z adapterem lokalnym/fake. Prawdziwe adaptery to osobna, ręczna praca po harnessie (patrz README).

## Struktura repo (app/ to osobne repo git)

```
app/
  backend/    Node 22, TypeScript (strict, ESM), Fastify 5, zod, vitest, @electric-sql/pglite, pg
  mobile/     Expo (aktualny SDK), TypeScript strict, expo-router, @tanstack/react-query, react-hook-form + zod, jest-expo + @testing-library/react-native
```

Menedżer pakietów: npm. Brak monorepo-tooling (osobne package.json). Testy zamrożone: `app/backend/tests/frozen/` i `app/mobile/tests/frozen/` (pisze je wyłącznie rola test-author).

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
}
export interface OcrService { recognize(image: Buffer, contentType: string): Promise<string>; }  // zwraca tekst; rzuca przy błędzie/timeout
export type PushMessage = { token: string; title: string; body: string; data: { product_id: number } };
export type PushResult = { token: string; status: 'ok' | 'invalid_token' | 'error'; error?: string };
export interface PushService { send(messages: PushMessage[]): Promise<PushResult[]>; }
export interface AuthVerifier { verify(token: string): Promise<{ authId: string; email: string }>; }  // rzuca przy nieprawidłowym tokenie
export interface Deps { db: Db; clock: Clock; sleep: Sleep; storage: Storage; ocr: OcrService; push: PushService; auth: AuthVerifier; }
```

- Serwisy domenowe NIGDY nie wołają `new Date()` ani `setTimeout` bezpośrednio: używają `deps.clock` i `deps.sleep` (testowalność dat i retry).
- `buildApp(deps: Deps): FastifyInstance` w `src/app.ts` (instancja nieuruchomiona; testy używają `app.inject`).
- Kod aplikacji i zapytania SQL piszemy ręcznie (bez ORM). Migracje: `app/backend/migrations/NNNN_nazwa.sql`, runner `runMigrations(db)` zapisuje zastosowane w `schema_migrations` i jest idempotentny. Migracja tworzy tylko tabele własnego epika (patrz specs/03-database.sql i 09-epics).
- Daty w API zawsze jako stringi `YYYY-MM-DD` (adapter DB nie może zwracać obiektów Date do odpowiedzi).

### src/testing (tworzy implementer w E0-01, używa test-author)

Eksport z `src/testing/index.ts`:
- `FakeClock`: `new FakeClock('2026-06-15T10:00:00Z')`, `.set(iso)`, `.advanceDays(n)`, implementuje `Clock`.
- `FakeSleep`: implementuje `Sleep`, zapisuje `calls: number[]` i kończy natychmiast.
- `FakeStorage`: w pamięci, `objects: Map<string, Buffer>`, `failNext('put' | 'delete' | 'signedUrl')`.
- `FakeOcr`: `.setText(text)`, `.failWith(error)`, `.calls`.
- `FakePush`: `.sent: PushMessage[]`, `.invalidTokens: Set<string>`, `.failTokens: Set<string>`, `.failTimes(n)` (pierwsze n wywołań `send` zwraca status 'error').
- `DevAuth`: implementuje `AuthVerifier`; token `dev:<email>` → `{authId: 'dev:<email>', email}`; inny format rzuca.
- `createTestDb()`: PGlite w pamięci z zastosowanymi wszystkimi migracjami. Jeśli ustawione `TEST_DATABASE_URL`, używa prawdziwego Postgresa (schemat czyszczony między testami).
- `createTestApp(opts?: { configure?: (app: FastifyInstance) => void; deps?: Partial<Deps> })` zwraca `{ app, deps, fakes: { clock, sleep, storage, ocr, push }, headers(email?: string): Record<string,string>, close(): Promise<void> }`. `headers()` daje `Authorization: Bearer dev:<email>` (domyślnie `user@example.com`). `configure` pozwala testowi dołożyć trasę przed `ready()`.
- `multipart(fields: Record<string,string>, files?: Record<string,{filename:string; contentType:string; data:Buffer}>)` zwraca `{ payload, headers }` do `app.inject`.
- `jpegBuffer(size?)`, `pngBuffer()`, `heicBuffer()`: małe bufory z poprawnymi nagłówkami typów.

## Backend: konwencje

- Błędy: klasa `AppError(code, httpStatus, message, fields?)`. Centralny handler zwraca `{code, message, fields?}` i zapisuje wiersz do error_logs (flow, error_code, message, context z request_id i id-kami), z wyjątkiem UNAUTHENTICATED. Nieoczekiwany wyjątek: 500 `INTERNAL_ERROR` (decyzja wykonawcza, spoza katalogu), logowany; klient pokazuje General Error Screen.
- Auth middleware: `Authorization: Bearer <token>` → `deps.auth.verify`; przy pierwszym żądaniu upsert w users (auth_id, email); brak/nieprawidłowy token → 401 UNAUTHENTICATED. `GET /health` bez auth zwraca `{status:'ok'}`.
- Blokady: wszystkie zapisy zależne od stanu produktu (Flow 4 tworzenie logu, Flow 5, Flow 7) biorą `SELECT ... FOR UPDATE` na wierszu produktu przez jeden helper `lockProduct(tx, userId, productId)` w `src/db/locks.ts`. Brak wiersza → PRODUCT_NOT_FOUND. PGlite nie pozwala przetestować prawdziwej współbieżności, dlatego poprawność blokad sprawdza detektyw przeglądem kodu (grep `lockProduct`), a testy współbieżności z `TEST_DATABASE_URL` są opcjonalne.
- Funkcje czyste wyodrębnione do testowania (nazwy i sygnatury ustalone tu):
  - `src/warranty/dates.ts`: `addMonthsClamped(isoDate: string, months: number): string`, `remainingDays(expiry: string, today: string): number`, `warrantyState(expiry: string, today: string): 'active' | 'expired'`, `computeBadge(records: {expiry_date: string}[], today: string): { nearest_expiry_date: string; days_remaining: number; badge: 'active' | 'expiring_soon' | 'expired' }`.
  - `src/jobs/thresholds.ts`: `pickThreshold(daysRemaining: number): 30 | 7 | 1 | null` (najmniejszy próg z {30,7,1} z dni <= próg; null gdy dni < 0 lub > 30).
  - `src/jobs/reminders.ts`: `runReminderJob(deps: Deps): Promise<{ created: number; sent: number; failed: number }>`. Opóźnienia retry: 60_000, 300_000, 900_000 ms przez `deps.sleep`.
  - `src/ocr/parse.ts`: `parseReceiptText(text: string, todayIso: string): { fields: { brand?: string; model?: string; purchase_date?: string; store_name?: string }; unreadable: boolean }`.
  - `src/export/csv.ts`: `toCsv(rows: Record<string, string | number | null>[]): string` z regułą apostrofu dla komórek zaczynających się od `= + - @`.
- Scheduler: `src/scheduler.ts` rejestruje `runReminderJob` przez node-cron `0 9 * * *` w strefie UTC.

## Backend: adaptery lokalne (uruchamialne bez kont)

- `LocalStorage` (katalog `.data/files`), URL-e `local://<key>`; `signedUrl` = `/files/<key>?exp=<unix>&sig=<hmac>` (HMAC z sekretu z env, ważność z `Clock`); trasa `GET /files/*` zwraca plik albo 403 przy złym podpisie/po wygaśnięciu.
- `DevOcr`: zwraca stały przykładowy tekst paragonu (ze sklepem, datą i produktem w formatach z specs/07).
- `ConsolePush`: loguje wiadomości, zwraca 'ok'.
- `DevAuth` jak wyżej.
- `src/server.ts` składa to wszystko: `npm run dev` startuje backend na `PORT` (domyślnie 3000) z PGlite w `.data/db` (lub `DATABASE_URL` → adapter `pg`), `AUTH_MODE=dev`. Prawdziwe adaptery (Firebase, Vision, S3, Expo Push) NIE są częścią harnessu.

## Mobile

- Rozwiązanie logowania: `AuthAdapter { signIn(email?): Promise<void>; getToken(): Promise<string | null>; signOut(): Promise<void> }`. Domyślnie `DevAuthAdapter`: ekran `SignInScreen` z polem e-mail, token `dev:<email>`, trwały w `expo-secure-store`. Prawdziwy dostawca to praca po harnessie.
- API: `src/api/client.ts` eksportuje `createApiClient({ baseUrl, getToken, fetchImpl? })` z metodami `listProducts`, `getProduct`, `createProduct`, `updateProduct`, `deleteProduct`, `listRepairs`, `createRepair`, `registerDevice`, `createOcrDraft`, `discardOcrDraft`, `createExport`. Błędy to `ApiError { code, message, fields? }` (z kształtu `{code, message, fields}` backendu); błąd sieci to `ApiError` z code `NETWORK_ERROR`. `EXPO_PUBLIC_API_URL` ustawia baseUrl.
- Dostarczanie zależności: `ApiProvider` i `AuthProvider` (context). `src/testing/renderWithProviders.tsx` eksportuje `renderWithProviders(ui, { api?: Partial<ApiClient>, auth?: Partial<AuthAdapter> })` z QueryClient bez retry.
- Ekrany to osobne komponenty eksportowane z `src/screens/`: `SignInScreen`, `ProductListScreen`, `ProductDetailsScreen`, `ProductFormScreen` (prop `mode: 'add' | 'edit'`), `DeleteConfirmationScreen`, `RepairHistoryScreen`, `AddRepairFormScreen`, `ExportScreen`, `OcrScannerScreen`, `GeneralErrorScreen`. Trasy expo-router w `src/app/` tylko je renderują. Nawigacja przez `router` z `expo-router` (testy robią `jest.mock('expo-router')`).
- Ogólny błąd żądania na ekranie renderuje `GeneralErrorScreen` z przyciskami "Retry" i "Back to Product list". Błędy walidacji i EXPORT_EMPTY są inline.
- Selektory dla testów: teksty widoczne dokładnie jak w specs/08-interface-schema.md ("Add Product", "Export", "Edit Product", "Delete Product", "Confirm delete", "Cancel", "Submit", "Scan Receipt", "Confirm draft", "Fill manually", "Add Repair", "Go to Repair History", "Retry", "Back to Product list", "No products yet", "No commercial warranty"). Etykiety pól: "Brand", "Model", "Serial number", "Store", "Purchase date", "Commercial warranty period (months)", "Commercial warranty terms" (dostępne przez `getByLabelText`). Dla elementów bez tekstu `testID` w kebab-case od nazwy elementu (np. `receipt-preview`).
- UI: bez systemu designu; komponenty bazowe React Native, prosty plik motywu (`src/theme.ts`), czytelne odstępy, jedna spójna paleta, czytelne stany pusty/ładowanie/błąd. Treści po angielsku. Wygląd NIE jest weryfikowany przez harness; człowiek ocenia go ręcznie po każdym epiku mobilnym (README).
- Push: `expo-notifications`; po zgodzie `registerDevice`; tap otwiera `ProductDetailsScreen` produktu z `data.product_id`.
- Obrazy: `expo-image-picker` (kamera/galeria) dla paragonu i OCR.

## Czego harness NIE robi

Prawdziwe adaptery zewnętrzne, publikacja w sklepach, CI/CD, hosting, logowanie dostawcy tożsamości, usuwanie konta i retencja danych (specs/01), wygląd pixel-perfect.
