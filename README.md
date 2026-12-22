# Warranty Tracker: harness agentowy

Pętla epizodów budująca aplikację z HLD (`specs/`) krok po kroku według `plan.md`.
Wzorzec z warsztatu: scout (zwykły kod, bez modelu) + role-agenci `claude -p`.

## Architektura aplikacji (`app/`, osobne repo git)

- `app/supabase/`: back-end bez własnego serwera. Migracje SQL (`migrations/2026070100000N_*.sql`: tabele, RLS, funkcje RPC, polityki Storage, joby pg_cron) i Edge Functions (`functions/ocr-receipt`, `send-reminders`, `export-products`, `purge-exports`; logika w `handler.ts`, `index.ts` to cienkie spięcie Deno). Szczegóły i odstępstwa od HLD: `specs/10-supabase-adaptation.md`, kontrakty: `decisions.md`.
- `app/` (korzeń repo aplikacji): aplikacja mobilna, Expo SDK 58 (iOS-first) na `@supabase/supabase-js` za interfejsem `ApiClient`.

Testy agentów nie potrzebują kont, sieci ani Dockera:
- SQL na PGlite (Postgres w WASM) z atrapą schematu Supabase (`auth`, role, `storage`, `cron`, `net`, `vault`) w `app/supabase/tests/support`; RLS działa naprawdę (`SET LOCAL ROLE authenticated`).
- Edge Functions: `handler.ts` testowany vitestem w Node z wstrzykniętymi fake'ami (OCR, Push, Storage, zegar).
- Mobile: jest-expo na atrapie klienta Supabase.

Zamrożone testy: `app/supabase/tests/frozen/` i `app/tests/frozen/`.

## Jak to działa

Jeden epizod = jeden krok planu:

1. **test-author** (jeśli krok nie ma jeszcze testów) pisze testy akceptacyjne wprost ze specs. Harness je zamraża (hash + kopia w `.harness/frozen-copies/`).
2. **implementer** pisze kod w `app/` tak, żeby testy przeszły.
3. **release-manager** (tani, haiku) sprawdza higienę repo: śmieci, sekrety, ruszone testy.
4. **scout** sam uruchamia kryterium kroku i pełną regresję (typecheck + wszystkie testy `app/supabase` i aplikacji Expo w korzeniu `app/`). To fakty, nie opinie agentów.
5. **detektyw** dostaje fakty scouta, czyta diff względem specs i wydaje werdykt: `advance`, `retry` (z tropami) albo `walled`.
6. Decyzja: `advance` przechodzi tylko, gdy kryterium i regresja są zielone, niezależnie od zdania detektywa. Potem harness odhacza krok w `plan.md` i robi commit w repo `app/`.

Zabezpieczenia: zamrożone testy i pliki (`goal.md`, `decisions.md`, `specs/`, `.claude/`, kod harnessu) są przywracane, jeśli agent je ruszy, a taki epizod nie może zakończyć się `advance`. Limity: 6 prób na krok, 3 identyczne porażki z rzędu → `walled`, 40 epizodów i $60 na jedno `run`. Błąd API (limit konta, 429) zatrzymuje pętlę kodem 3.

## Pierwsze uruchomienie (robisz Ty)

1. **Przeczytaj i zatwierdź `decisions.md` i `specs/10-supabase-adaptation.md`.** Wybory techniczne (Supabase: RPC, RLS, Edge Functions, pg_cron; PGlite w testach; Expo SDK 58 iOS-first). Po starcie są zamrożone. Zmieniasz teraz albo wcale.
2. **Sprawdź `specs/02-flows.md`, Flow 2 (OCR).** Odtworzyłem go z pamięci sesji, bo nie czytałem oryginału z Miro. Porównaj z tablicą. Reszta specs odzwierciedla poprawki, które wprowadziliśmy na tablicy.
3. Przejrzyj `plan.md` (41 kroków, E0-EZ; E1-05..E1-07 to zachowane kroki mobilne sprzed przejścia na Supabase). Możesz dopisać/usunąć kroki (format w nagłówku pliku).
4. `./setup.sh`: tworzy repo git w `app/`, uruchamia testy harnessu, zamraża pliki.
5. Odpal jeden epik na próbę:
   ```
   node harness.js run --epic E0
   ```
   Siedź przy pierwszym epiku: patrz, co mówi konsola, i czytaj `episodes/CHRONICLE.md`. Szczegóły sesji są w `episodes/episode-N/*.jsonl`.

## Codzienna praca

```
node harness.js status                       # postęp, następny krok, ewentualny wall
node harness.js run --epic E1                # jeden epik
node harness.js run                          # całość (do limitów)
node harness.js run --max-episodes 3         # ostrożnie, kilka epizodów
node harness.js run --note "decyzja: ..."    # wznowienie po walled (nota trafia do implementera)
node harness.js refreeze                     # po ręcznej zmianie chronionych plików/testów
```

Kody wyjścia: 0 koniec (epik/plan), 2 walled, 3 błąd API (poczekaj na limit i uruchom ponownie, stan jest zapisany), 4 limit epizodów lub kosztu.

Po każdym epiku:
- sprawdź `episodes/CHRONICLE.md` (werdykty, naruszenia, tropy),
- `git -C app log --oneline` i przejrzyj diff,
- kroki mobilne (E1-08, E1-09, E2-06, E2-07, E3-06, E4-03, E5-05, E6-05): uruchom aplikację ręcznie na lokalnym stosie Supabase (niżej) i oceń wygląd w iOS Simulator. Testy sprawdzają logikę, nie estetykę. Push z prawdziwym tokenem wymaga konta EAS, więc ręcznie go nie sprawdzisz.

## Ręczna kontrola na lokalnym Supabase (tylko Ty, nie agenci)

Wymaga Dockera (Docker Desktop albo OrbStack) i CLI: `brew install supabase/tap/supabase`. Agenci tego nie używają; ich testy idą na PGlite.

```
cd app
supabase start                      # Postgres, Auth, Storage, Studio; wypisuje API URL i anon key
supabase db reset                   # stosuje app/supabase/migrations od zera
supabase functions serve            # Edge Functions lokalnie (adaptery dev: OCR_MODE=dev, PUSH_MODE=dev)
EXPO_PUBLIC_SUPABASE_URL=http://127.0.0.1:54421 EXPO_PUBLIC_SUPABASE_ANON_KEY=<anon key> npx expo start --ios
```

Na fizycznym iPhonie zamiast `127.0.0.1` podaj adres IP Maca w sieci lokalnej. Lokalny `pg_cron` nie zawoła funkcji bez sekretów Vault (`project_url`, `cron_secret`); przypomnienia sprawdzisz ręcznie: `curl -X POST -H "x-cron-secret: <sekret>" http://127.0.0.1:54421/functions/v1/send-reminders`.

## Co robić, gdy jest `walled`

Przeczytaj powód w konsoli i w CHRONICLE. Typowe przyczyny i reakcje:
- sprzeczność lub luka w specs → popraw `specs/` (lub `decisions.md`), `node harness.js refreeze`, `run --note "..."`,
- błędny zamrożony test → popraw albo usuń plik w `app/*/tests/frozen/`, `refreeze`, `run --note "test poprawiony"`. Tylko ręczne `refreeze` zapomina usunięte pliki; `run` przy starcie zawsze przywraca zamrożone testy, więc agent nie może testu skasować i „zapomnieć”,
- krok za duży → podziel go w `plan.md`, `run --note "..."`,
- agent kręci się w kółko → daj wskazówkę w `--note`.

## Koszty

Jedna sesja agenta to ok. 35 tys. tokenów kontekstu na starcie (haiku około $0.05, sonnet kilkukrotnie więcej). Krok to 3-4 sesje, a z retry kilkanaście. Całość to dziesiątki do setek sesji; zakładaj kilkadziesiąt dolarów albo więcej i pilnuj limitów konta. Dla porównania: pierwszy run (12 kroków starego planu, 18 epizodów) kosztował $18.41 i trwał około 3,5 godziny; plan Supabase (38 otwartych kroków) szacuję na $55-95 i 10-12 godzin pracy pętli, po jednym epiku na `run`. Limity per sesja i per `run` są w `scout-config.json`.

## Zmiana ustawień

`scout-config.json`: model, effort, tury i budżet per rola, limity, polecenia regresji, `autoCommit` (domyślnie true: commity trafiają tylko do lokalnego repo `app/`, bez Co-Authored-By; nic nie jest wypychane). Zmiany działają od następnego `run`.

## Czego harness nie zrobi (zostaje Tobie, po harnessie)

Lista ręcznych kroków powstaje w EZ-01 jako `app/MANUAL-STEPS.md`. W skrócie: konto i projekt Supabase, `supabase link`, wdrożenie migracji (integracja GitHub „Deploy to production” albo `supabase db push`) i Edge Functions (`supabase functions deploy`), sekrety Vault (`project_url`, `cron_secret`) i sekrety funkcji, ustawienia Auth (potwierdzanie e-mail, Google, Apple), prawdziwy OCR (Google Vision) i Expo Push (konto EAS, `projectId`), sprawdzenie PDF w środowisku Edge i sesji w SecureStore na urządzeniu; dalej hosting, CI/CD, sklepy, usuwanie konta i retencja danych przed produkcją, pixel-perfect UI. W harnessie wszystko działa na adapterach dev (`decisions.md`).

## Struktura

```
goal.md decisions.md CLAUDE.md specs/   zamrożone wejście
plan.md                                  plan (odhacza tylko harness)
.claude/agents/                          role: test-author, implementer, release-manager, detektyw
harness.js scout.js frozen.js            pętla, deterministyczny scout, ochrona plików
scout-config.json                        konfiguracja
test/ scout.test.js                      testy harnessu (fake-claude); `npm test`
app/                                     kod aplikacji (osobne repo git): supabase/ (back-end) i aplikacja Expo w korzeniu (src/, tests/, package.json)
episodes/                                logi epizodów i CHRONICLE.md
.harness/                                stan scouta, rejestr zamrożonych plików
```
