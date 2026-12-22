# Cel

Zbudować aplikację Warranty Tracker (mobilna + back-end na Supabase) zgodną z HLD w `specs/`, przy wyborach wykonawczych z `specs/10-supabase-adaptation.md` i `decisions.md`. Praca idzie krok po kroku według `plan.md`, epik po epiku.

## Definicja ukończenia całości

- Back-end (`app/supabase`) realizuje flows 1-8, katalog błędów i reguły walidacji z `specs/` jako migracje SQL (tabele, RLS, funkcje RPC, polityki Storage, joby pg_cron) i Edge Functions (`ocr-receipt`, `send-reminders`, `export-products`, `purge-exports`); wszystkie zamrożone testy (PGlite + vitest) przechodzą.
- Aplikacja mobilna (korzeń repo `app/`, Expo) realizuje ekrany i nawigację z `specs/08-interface-schema.md` na kliencie supabase-js; wszystkie zamrożone testy przechodzą.
- Wszystko jest budowane i testowane bez kont zewnętrznych i bez Dockera. Ręcznie aplikacja działa na lokalnym stosie `supabase start` (mobile przez `EXPO_PUBLIC_SUPABASE_URL` i `EXPO_PUBLIC_SUPABASE_ANON_KEY`); prawdziwe konta i usługi to praca po harnessie.
- Kod nie zawiera mocków w miejscach produkcyjnych, martwych przycisków ani TODO udających gotowe funkcje.

## Zasady, które się nie zmieniają

- Jeśli czegoś w `specs/` nie ma, nie dodawaj tego (poza wyborami z `decisions.md`).
- Krok planu = jeden zakres. Nie buduj funkcji z przyszłych kroków.
- Kryteria "zrobione" to zamrożone testy. Zmiana testu zamiast implementacji jest zakazana i cofana przez harness.
- Wartości oczekiwane pochodzą ze specs/, nie z implementacji.
