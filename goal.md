# Cel

Zbudować aplikację Warranty Tracker (mobilna + backend) zgodną z HLD w `specs/`, przy wyborach wykonawczych z `decisions.md`. Praca idzie krok po kroku według `plan.md`, epik po epiku.

## Definicja ukończenia całości

- Backend (`app/backend`) realizuje flows 1-8, API contract, katalog błędów i reguły walidacji z `specs/`; wszystkie zamrożone testy przechodzą.
- Aplikacja mobilna (`app/mobile`) realizuje ekrany i nawigację z `specs/08-interface-schema.md` na API backendu; wszystkie zamrożone testy przechodzą.
- `npm run dev` w backendzie uruchamia działający serwer lokalny bez zewnętrznych kont; mobile łączy się z nim przez `EXPO_PUBLIC_API_URL`.
- Kod nie zawiera mocków w miejscach produkcyjnych, martwych przycisków ani TODO udających gotowe funkcje.

## Zasady, które się nie zmieniają

- Jeśli czegoś w `specs/` nie ma, nie dodawaj tego (poza wyborami z `decisions.md`).
- Krok planu = jeden zakres. Nie buduj funkcji z przyszłych kroków.
- Kryteria "zrobione" to zamrożone testy. Zmiana testu zamiast implementacji jest zakazana i cofana przez harness.
- Wartości oczekiwane pochodzą ze specs/, nie z implementacji.
