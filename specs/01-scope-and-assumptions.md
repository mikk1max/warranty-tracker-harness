# Warranty Tracker: zakres i założenia

Źródło: tablica Miro HLD (https://miro.com/app/board/uXjVEWKz1q8=/), stan z 2026-12-21, po rewizji logiki dat gwarancji.

## Produkt

Aplikacja mobilna (iOS i Android) z backendem API i relacyjną bazą (PostgreSQL). Użytkownik rejestruje kupione produkty, trzyma rekordy gwarancji per produkt (commercial = gwarancja, statutory = rękojmia), loguje naprawy, dostaje push przed wygaśnięciem gwarancji i eksportuje dane.

Dane: produkty (brand, model, numer seryjny, sklep, data zakupu, paragon), rekordy gwarancji, historia napraw, logi powiadomień, urządzenia (tokeny push), drafty OCR, error log.

## Uwierzytelnianie

Logowanie, rejestracja i reset hasła są poza tym HLD. Każde żądanie wykonuje zalogowany użytkownik (bearer token niosący user_id). Użytkownik ma dostęp tylko do swoich danych: każde zapytanie filtruje po user_id.

## W zakresie (MVP)

Flows 1-8: rejestracja produktu, skan paragonu OCR, sprawdzenie statusu gwarancji, przypomnienia o wygaśnięciu, log naprawy, eksport, edycja produktu, usunięcie produktu. Ekrany z Interface Schema. Filtrowanie i sortowanie listy produktów.

## Poza zakresem (przyszłość)

Expiry Timeline View, Barcode/QR lookup, Family/Household sharing, wymiana paragonu istniejącego produktu, edycja i usuwanie wpisu naprawy, logowanie i zarządzanie kontem, usuwanie konta i retencja danych, ustawienia powiadomień, sprzątanie niepotwierdzonych draftów OCR i ich obrazów, Idempotency-Key dla żądań tworzących (klient blokuje podwójny submit; duplikaty są możliwe i dozwolone), optimistic locking edycji (dwa urządzenia edytujące ten sam produkt: wygrywa ostatni zapis).

Jeśli czegoś tu nie ma, nie dodawaj tego.

## Reguły gwarancji

- statutory (rękojmia): expiry_date = purchase_date + 24 miesiące, tworzona zawsze.
- commercial (gwarancja): expiry_date = purchase_date + okres w miesiącach (1-120), tworzona tylko gdy użytkownik poda okres; terms to opcjonalny tekst.
- Jeśli dzień docelowy nie istnieje w miesiącu docelowym, używany jest ostatni dzień tego miesiąca (31 stycznia + 1 miesiąc = 28 lutego, w roku przestępnym 29).
- Każdy rekord przechowuje period_months (24 dla statutory, 1-120 dla commercial) oraz wyliczone expiry_date. Oba są przeliczane w tej samej transakcji, gdy zmieni się purchase_date lub period_months (Flow 7).
- Gwarancja jest wygasła, gdy expiry_date jest wcześniejsza niż dziś. remaining days = expiry_date - dziś (0 w dniu wygaśnięcia: gwarancja jest wtedy jeszcze aktywna; ujemne, gdy wygasła).
- Nie ma przechowywanego flagi statusu ani przechowywanej daty ostatniego serwisu (ostatni serwis = najnowsze repair_date).
- Gdy produkt nie ma rekordu commercial, Product details pokazuje "No commercial warranty".
- Rękojmia to uproszczenie: towary używane, zakupy firmowe i inne kraje nie są modelowane; aplikacja jest informacyjna, nie jest poradą prawną.

## Daty i czas

Wszystkie daty są w UTC. Dziś = bieżąca data UTC na serwerze. Data zakupu i data naprawy są akceptowane do dziś + 1 dzień (UTC), żeby zakup zrobiony dziś w strefie czasowej przed UTC nie został odrzucony. Job przypomnień działa codziennie o 09:00 UTC na jednej instancji schedulera.

## Lista produktów

Zwraca wszystkie produkty użytkownika (bez paginacji w MVP). Pozycja: product_id, brand, model, purchase_date, nearest_expiry_date (najwcześniejsze expiry_date, które nie jest przed dziś; jeśli wszystkie wygasły, najpóźniejsze expiry_date), days_remaining, badge (active, expiring soon = 30 dni lub mniej, expired). Filtr: state (all, active, expiring soon, expired) i wyszukiwanie tekstowe w brand i model. Sortowanie: najbliższe wygaśnięcie rosnąco (domyślnie), data zakupu, brand.

## Powiadomienia

Treść push: "brand model: commercial or statutory warranty expires in N days" (N = pozostałe dni, 0-30). Dla każdej gwarancji job wybiera najmniejszy próg z 30, 7 i 1 dni, który pozostałe dni osiągnęły (dni <= próg, niewygasła) i wysyła go raz; dzień pominięty przez job jest nadrabiany przy następnym uruchomieniu. Gdy expiry_date gwarancji się zmieni, jej logi są kasowane i przypomnienia startują od nowa. Payload niesie product_id; tap otwiera Product details tego produktu. Po zalogowaniu aplikacja prosi o zgodę na push (dialog systemowy); po zgodzie wywołuje POST /devices z tokenem, po odmowie nic nie jest rejestrowane. Token odrzucony przez serwis push jako nieprawidłowy jest usuwany.

## Współbieżność

Zapisy zależne od stanu produktu (dodanie naprawy, edycja produktu, utworzenie logu przypomnienia w jobie) biorą blokadę wiersza produktu (SELECT ... FOR UPDATE) wewnątrz swojej transakcji, żeby równoległe żądania nie złamały reguł dat ani przypomnień; usunięcie produktu bierze tę samą blokadę samo z siebie. Job nie trzyma blokady podczas oczekiwania na retry: przed każdą próbą ponownie sprawdza log i expiry_date.

## Pliki i prywatność

Paragony i obrazy OCR (JPG, PNG lub HEIC, do 10 MB) oraz pliki eksportu są w prywatnym magazynie obiektów; baza trzyma tylko URL-e obiektów, a API zwraca podpisane URL-e ważne 15 minut (receipt_url). Pliki eksportu są kasowane po 24 godzinach. Paragony to dane osobowe: usuwanie konta i retencja nie są częścią MVP i muszą być rozwiązane przed produkcją.

## Język UI

Angielski w MVP.

## Nazewnictwo

Używaj commercial i statutory w kodzie, API i bazie (gwarancja = commercial, rękojmia = statutory).

## Legenda diagramów flow

Elipsa = proces, prostokąt = dane, chmura = serwis zewnętrzny lub storage. Ten sam kolor zawsze oznacza ten sam magazyn: pomarańczowy = Product catalog (products), niebieski = rekordy gwarancji, fioletowy = repair history log, zielony = drafty OCR, turkusowy = notification log, różowy = devices (tokeny push), czerwony = Error Log. Białe prostokąty to dane nie będące magazynem.

## Hierarchia modułów (zależności)

Products jest rodzicem. OCR, Warranties i Repairs zależą od Products (FK). Notifications zależą od Warranties. Export zależy od Warranties i Repairs. Usługi wspólne: Users (konta i urządzenia), Storage (paragony, obrazy OCR, pliki eksportu), Scheduler (job 09:00 UTC), Error handling (Error Log i ogólna odpowiedź błędu).
