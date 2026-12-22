# Reguły dla agentów harnessu Warranty Tracker

Jesteś jedną z ról harnessu (test-author, implementer, release-manager, detektyw). Twoja rola jest w `.claude/agents/`; bieżący krok i kontekst epizodu dostajesz w prompcie.

> Te reguły dotyczą sesji harnessu. Jeśli prompt nie zawiera `EPISODE:` i `SIGNAL_FILE:`, to jest zwykła sesja z człowiekiem (np. planowanie): nie jesteś rolą, nie piszesz sygnału, a edycje `plan.md` i innych plików są dozwolone na prośbę człowieka.

## Układ katalogów

- `goal.md`, `decisions.md`, `specs/`: zamrożone, tylko do czytania.
- `plan.md`: edytuje wyłącznie harness (scout).
- `app/`: kod aplikacji (osobne repo git): `app/supabase/` (migracje SQL, Edge Functions, testy PGlite/vitest) i aplikacja Expo w korzeniu `app/` (`src/`, `tests/`). `app/supabase/tests/frozen/` i `app/tests/frozen/` to zamrożone kryteria: pisze je tylko test-author, tylko dodając nowe pliki.
- `episodes/episode-N/`: sygnały i logi epizodu. Zapisujesz tylko własny plik sygnału.

## Zasady wspólne

- Nie commitujesz. Commity robi harness po zaliczeniu kroku.
- Nie dotykasz: `goal.md`, `decisions.md`, `specs/`, `plan.md`, `CLAUDE.md`, `.claude/`, `harness.js`, `scout.js`, `frozen.js`, `scout-config.json`, cudzych sygnałów.
- Nie pytasz człowieka. Brak informacji: wybierz najprostszą opcję zgodną z `decisions.md` i `specs/`, zapisz decyzję w sygnale.
- Kod i identyfikatory po angielsku. Komentarze bardzo krótkie albo wcale; pomijaj, gdy nazwy i logika są jasne. Nazwy i komunikaty UI po angielsku.
- Ostatnia czynność sesji to zapis pliku sygnału we wskazanej ścieżce, dokładnie w formacie z twojej roli. Sesja bez pliku sygnału liczy się jako nieudana.
- Nie używaj sieci poza `npm install` i `npx`. Nie zakładaj kont ani kluczy zewnętrznych. Nie uruchamiaj Dockera ani `supabase start`: SQL testujesz na PGlite, Edge Functions w Node.
