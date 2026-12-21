# Warranty Tracker: harness agentowy

Pętla epizodów budująca aplikację z HLD (`specs/`) krok po kroku według `plan.md`.
Wzorzec z warsztatu: scout (zwykły kod, bez modelu) + role-agenci `claude -p`.

## Jak to działa

Jeden epizod = jeden krok planu:

1. **test-author** (jeśli krok nie ma jeszcze testów) pisze testy akceptacyjne wprost ze specs. Harness je zamraża (hash + kopia w `.harness/frozen-copies/`).
2. **implementer** pisze kod w `app/` tak, żeby testy przeszły.
3. **release-manager** (tani, haiku) sprawdza higienę repo: śmieci, sekrety, ruszone testy.
4. **scout** sam uruchamia kryterium kroku i pełną regresję (typecheck + wszystkie testy backendu i mobile). To fakty, nie opinie agentów.
5. **detektyw** dostaje fakty scouta, czyta diff względem specs i wydaje werdykt: `advance`, `retry` (z tropami) albo `walled`.
6. Decyzja: `advance` przechodzi tylko, gdy kryterium i regresja są zielone, niezależnie od zdania detektywa. Potem harness odhacza krok w `plan.md` i robi commit w repo `app/`.

Zabezpieczenia: zamrożone testy i pliki (`goal.md`, `decisions.md`, `specs/`, `.claude/`, kod harnessu) są przywracane, jeśli agent je ruszy, a taki epizod nie może zakończyć się `advance`. Limity: 6 prób na krok, 3 identyczne porażki z rzędu → `walled`, 40 epizodów i $60 na jedno `run`. Błąd API (limit konta, 429) zatrzymuje pętlę kodem 3.

## Pierwsze uruchomienie (robisz Ty)

1. **Przeczytaj i zatwierdź `decisions.md`.** To moje propozycje wyborów technicznych (Fastify, PGlite, Expo SDK 58 iOS-first, porty/fake'i, migracje zgodne z Supabase). Po starcie są zamrożone. Zmieniasz teraz albo wcale.
2. **Sprawdź `specs/02-flows.md`, Flow 2 (OCR).** Odtworzyłem go z pamięci sesji, bo nie czytałem oryginału z Miro. Porównaj z tablicą. Reszta specs odzwierciedla poprawki, które wprowadziliśmy na tablicy.
3. Przejrzyj `plan.md` (39 kroków, E0-EZ). Możesz dopisać/usunąć kroki (format w nagłówku pliku).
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
- kroki mobilne (E1-05..E1-07, E2-06, E2-07, E3-07, E4-04, E5-04, E6-04): uruchom aplikację ręcznie (`npm run dev` w `app/backend`, potem `npx expo start --ios` w `app/mobile` z `EXPO_PUBLIC_API_URL`, iOS Simulator) i oceń wygląd. Testy sprawdzają logikę, nie estetykę. Push z prawdziwym tokenem wymaga konta EAS, więc ręcznie go nie sprawdzisz.

## Co robić, gdy jest `walled`

Przeczytaj powód w konsoli i w CHRONICLE. Typowe przyczyny i reakcje:
- sprzeczność lub luka w specs → popraw `specs/` (lub `decisions.md`), `node harness.js refreeze`, `run --note "..."`,
- błędny zamrożony test → popraw plik w `app/*/tests/frozen/`, `refreeze`, `run --note "test poprawiony"`,
- krok za duży → podziel go w `plan.md`, `run --note "..."`,
- agent kręci się w kółko → daj wskazówkę w `--note`.

## Koszty

Jedna sesja agenta to ok. 35 tys. tokenów kontekstu na starcie (haiku około $0.05, sonnet kilkukrotnie więcej). Krok to 3-4 sesje, a z retry kilkanaście. Całość to dziesiątki do setek sesji; zakładaj kilkadziesiąt dolarów albo więcej i pilnuj limitów konta. Limity per sesja i per `run` są w `scout-config.json`.

## Zmiana ustawień

`scout-config.json`: model, effort, tury i budżet per rola, limity, polecenia regresji, `autoCommit` (domyślnie true: commity trafiają tylko do lokalnego repo `app/`, bez Co-Authored-By; nic nie jest wypychane). Zmiany działają od następnego `run`.

## Czego harness nie zrobi (zostaje Tobie, po harnessie)

Prawdziwe adaptery: logowanie (Supabase Auth), Supabase Storage, Google Vision, Expo Push (EAS); wdrożenie bazy na Supabase (migracje są pod to przygotowane, `decisions.md`); hosting, CI/CD, sklepy; usuwanie konta i retencja danych przed produkcją; pixel-perfect UI. Aplikacja działa lokalnie na adapterach dev (`decisions.md`).

## Struktura

```
goal.md decisions.md CLAUDE.md specs/   zamrożone wejście
plan.md                                  plan (odhacza tylko harness)
.claude/agents/                          role: test-author, implementer, release-manager, detektyw
harness.js scout.js frozen.js            pętla, deterministyczny scout, ochrona plików
scout-config.json                        konfiguracja
test/ scout.test.js                      testy harnessu (fake-claude); `npm test`
app/                                     kod aplikacji (osobne repo git)
episodes/                                logi epizodów i CHRONICLE.md
.harness/                                stan scouta, rejestr zamrożonych plików
```
