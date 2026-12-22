# Adaptacja HLD do Supabase (bez własnego serwera)

Decyzja właściciela: zamiast osobnego backendu Node/Fastify cały back-end to Supabase: Postgres (RLS + funkcje SQL), Auth, Storage, Edge Functions i pg_cron. Status tablicy Miro jest na końcu pliku; ten plik i `decisions.md` są źródłem prawdy. Przy konflikcie z `specs/01-09` wygrywa ten plik (potem `decisions.md`).

## Mapa przepływów

| HLD | Implementacja w Supabase |
|---|---|
| Auth (dostawca tożsamości, token Bearer) | Supabase Auth. Użytkownik to `auth.users`; `auth.uid()` w RLS i RPC. Tabela `users` i kolumna `auth_id` znikają, `user_id` wszędzie jest `uuid`. Google/Apple dodaje się później w konfiguracji, bez zmian schematu. |
| Flow 1 Register product | Klient wgrywa paragon do bucketu `receipts` (`<user_id>/<uuid>.jpg`), potem woła RPC `register_product`. Jedna transakcja: product + gwarancja statutory + commercial. Błąd: klient kasuje wgrany plik (poza plikiem z draftu OCR). |
| Flow 2 OCR scan | Klient wgrywa obraz do `receipts`, woła Edge Function `ocr-receipt` (`{path}`). Funkcja pobiera obraz z RLS użytkownika, woła port OCR (timeout 15 s), parsuje tekst (`parse.ts`), zapisuje `ocr_drafts`, zwraca draft i podpisany URL. |
| Flow 3 Warranty status | Wyliczany przy odczycie w RPC `list_products` i `get_product` (bez kolumny statusu). |
| Flow 4 Reminders | `pg_cron` -> Edge Function `send-reminders` (patrz „Retry” niżej). |
| Flow 5 Repairs | RPC `add_repair`, `list_repairs`, z blokadą wiersza produktu. |
| Flow 6 Export | Edge Function `export-products`: CSV/PDF do bucketu `exports`, podpisany link 24 h. Sprzątanie: cron -> `purge-exports` (Storage API). |
| Flow 7 Edit | RPC `update_product` (blokada wiersza, przeliczenie wygaśnięć). |
| Flow 8 Delete | RPC `delete_product` (kaskada), potem klient/funkcja kasuje plik paragonu; błąd kasowania pliku tylko logowany. |

## Odstępstwa od HLD (świadome)

1. **Retry przypomnień.** HLD: czekanie 1, 5 i 15 minut w jednym biegu. Edge Function nie może czekać 21 minut, więc stan retry jest w bazie: `notification_logs.retry_count` i `next_retry_at`. Opóźnienia bez zmian (1, 5, 15 min po kolejnych porażkach, potem `failed`), ale wykonuje je cron co minutę, który wywołuje funkcję tylko gdy są należne ponowienia. Zachowanie dla użytkownika identyczne.
2. **Brak REST API.** Kontrakt `06-api-contract.md` jest zastąpiony kontraktem RPC/funkcji z `decisions.md`. Semantyka (walidacja, kody błędów, kolejność, sortowanie) zostaje; statusy HTTP nie istnieją. Błąd domenowy to `{ ok: false, code, fields? }` zwracane przez RPC, a klient mapuje go na `ApiError`.
3. **error_logs.** Wyjątek w plpgsql cofa też wpis do logu, więc RPC łapie wyjątek w bloku `EXCEPTION`, a potem zapisuje wpis przez `log_error` (SECURITY DEFINER) i zwraca `{ok:false, code}`.
4. **Użytkownicy.** `users` zastąpione przez `auth.users`; brak własnej tabeli.
5. **Obrazy paragonów: optymalizacja po stronie klienta.** Darmowy plan Supabase ma 1 GB Storage. Klient przed wysłaniem zmniejsza obraz (`expo-image-manipulator`: dłuższy bok maks. 1600 px, JPEG, jakość 0.7, docelowo 200-500 KB; HEIC jest konwertowany na JPEG). Bucket `receipts` przyjmuje tylko `image/jpeg` (i `image/png`), maks. 2 MB (zamiast 10 MB z HLD). Szacunek: ok. 2000-5000 paragonów na 1 GB. Pliki sierot (nieudana rejestracja, porzucone drafty OCR starsze niż 24 h) czyści cron.
6. **Eksport.** Pliki w prywatnym bucketcie `exports` z podpisanym linkiem na 24 h. Kasowanie po 24 h robi cron + funkcja przez Storage API (nie SQL-em), bo bezpośrednie kasowanie z tabeli `storage.objects` zostawia pliki.
7. **Skala OCR.** Prawdziwy dostawca OCR jest za portem; w harnessie adapter deweloperski (stały tekst). Klucze zewnętrzne poza harnessem.

## Testowanie (bez kont i bez Dockera w pętli harnessu)

- SQL (migracje, RLS, RPC) testowany na PGlite z atrapą schematu Supabase w helperze testowym (`auth.users`, `auth.uid()` z `request.jwt.claims`, role `authenticated`/`anon`, `storage.buckets/objects`). Migracje są czystym SQL zgodnym z Supabase i NIE zawierają atrap.
- Logika Edge Functions w TypeScript bez API Deno (standardowe `Request`/`Response`, zależności wstrzykiwane), testowana vitestem w Node. `index.ts` funkcji to cienkie spięcie (`Deno.serve`, supabase-js) i nie jest testowane.
- Pełny stos (`supabase start`, Docker) służy do ręcznej kontroli człowieka, nie do testów agentów.

## Konsekwencje dla repo

- `app/backend/` znika (Fastify, adaptery, trasy). Przeżywa logika czysta (daty, parser OCR, CSV, progi) i treść migracji 0001-0002 (przepisana na uuid + RLS).
- Nowy układ: `app/supabase/` (migracje `YYYYMMDDHHMMSS_name.sql`, `functions/`, `tests/`) i aplikacja mobilna Expo w korzeniu `app/`.
- Migracje stosowane później przez integrację GitHub Supabase ("Deploy to production") lub `supabase db push`; zastosowanych migracji się nie edytuje.

## Status Miro

Tablica HLD zaktualizowana 2026-12-21: ramki Technical decisions, API contract, opisy Flow 2/3/4 i naklejki (limit 2 MB, retry przez `next_retry_at`) oraz DDL (`users` zastąpione `auth.users`, `next_retry_at`). Diagramy graficzne flow (węzły i strzałki) nie były przerysowywane; opis tekstowy w ramce flow ma pierwszeństwo przy rozbieżności, np. „Cloud storage" = Supabase Storage, „retry" = kolejny bieg crona.
