> UWAGA: architektura zmieniona na Supabase bez serwera HTTP. Ten plik opisuje semantykę z HLD; kontrakt techniczny (RPC, Edge Functions) jest w decisions.md i specs/10-supabase-adaptation.md i ma pierwszeństwo.

# Technical decisions (z HLD)

UWAGA: konkretne wybory wykonawcze dla harnessu (frameworki, adaptery, punkty styku testów) są w `decisions.md`. Ten plik to stan z tablicy; `decisions.md` ma pierwszeństwo przy konflikcie.

## Stack

Klient: React Native z Expo i TypeScript (iOS i Android). Backend: Node.js z TypeScript, REST JSON API jak w API contract. Baza: PostgreSQL (03-database.sql), migracje tworzone per epik (tylko tabele budowanego epika). Storage plików: prywatny bucket zgodny z S3 z podpisanymi URL-ami. Push: Expo push notifications (FCM i APNs). Scheduler: job wyzwalany cronem w backendzie na jednej instancji, retry to opóźnienia w procesie.

## Uwierzytelnianie

Zewnętrzny dostawca tożsamości (na przykład Firebase Auth lub Supabase Auth). Aplikacja loguje się przez SDK dostawcy i wysyła ID token jako Bearer token. Backend tylko weryfikuje token; przy pierwszym żądaniu nowego użytkownika wstawia wiersz w users (auth_id z tokenu, email z tokenu). Brak własnej obsługi haseł.

## OCR (Flow 2)

Zewnętrzny serwis OCR zwraca zwykły tekst paragonu (na przykład Google Cloud Vision text detection, timeout 15 s). Backend parsuje tekst deterministycznymi regułami. Wynik to tylko propozycja; użytkownik przegląda i poprawia draft przed potwierdzeniem.

1. purchase_date: daty w formatach DD.MM.YYYY, DD-MM-YYYY, DD/MM/YYYY i YYYY-MM-DD; pierwsze dopasowanie, które nie jest późniejsze niż dziś + 1 dzień (UTC, ta sama tolerancja co w Validation rules); brak = puste.
2. store_name: pierwsza niepusta linia tekstu (do 255 znaków).
3. brand i model: linia z najwyższą kwotą (liczba z 2 miejscami po przecinku), która nie jest linią sumy (linia zawierająca SUMA, RAZEM, DO ZAPŁATY, TOTAL lub PTU); tekst tej linii bez kwot; pierwsze słowo to brand, reszta to model; brak takiej linii = oba puste.
4. OCR_UNREADABLE: tekst krótszy niż 20 znaków albo nie znaleziono ani purchase_date, ani linii produktu.

Każde nieznalezione pole zostaje puste w drafcie.

## Export (Flow 6)

Daty jako YYYY-MM-DD, UTF-8, wiersz nagłówka po angielsku, separator przecinek, generowane na serwerze.

- CSV: jeden wiersz na produkt z kolumnami brand, model, serial_number, store_name, purchase_date, statutory_expiry, commercial_expiry (puste, gdy brak), last_service_date (puste, gdy brak), repairs_count, repairs_total_cost, receipt_link.
- PDF: jedna sekcja na produkt z danymi produktu, obiema gwarancjami z ich statusem i datą wygaśnięcia, listą napraw (data, opis, koszt, serwis) i linkiem do paragonu.
- Link do paragonu jest podpisany i ważny tak długo jak plik (24 h). Reguła bezpieczeństwa CSV jest w Validation rules.

## Tabela users

users ma kolumnę auth_id (id od dostawcy tożsamości, unikalne, not null).
