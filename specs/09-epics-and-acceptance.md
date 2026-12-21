# Epiki i kryteria akceptacji

Warranty Tracker wdrażamy w 6 epikach, od modułu nadrzędnego (Products) do modułów zależnych. Każdy epik dostarcza w pełni działający moduł: ekrany, API i baza działają end-to-end, błędy z Error catalog są obsłużone, nie ma mocków ani martwych przycisków. Elementy Products, które zależą od jeszcze niegotowych modułów, nie wchodzą do epika 1. Dorabiamy je w Products dopiero w epiku tego modułu.

Kolejność: 1 Products, 2 Warranties, 3 Notifications, 4 Repairs, 5 OCR, 6 Export. Zależności: Warranties, Repairs i OCR zależą od Products. Notifications zależą od Warranties. Export zależy od Warranties i Repairs.

## Co wchodzi do którego epika

- EPIC 1 PRODUCTS: CRUD produktów (Flow 1, 7, 8; tabela products). Fundament: users (weryfikacja tokenu), error_logs, ekran błędu, storage. Lista, szczegóły produktu (z podglądem paragonu), Product Form (Add / Edit), Delete Confirmation.
- EPIC 2 WARRANTIES: warranty_records, Flow 3 (statusy liczone przy odczycie), migracja: rękojmia dla istniejących produktów. Gwarancje w transakcji Flow 1 i 7 (rękojmia zawsze, gwarancja handlowa gdy podano okres). Pola gwarancji w Product Form, statusy i badge na liście i w szczegółach, filtr i sortowanie listy.
- EPIC 3 NOTIFICATIONS: devices, notification_logs, Flow 4 (progi 30, 7, 1 dzień, retry, job 09:00 UTC), rejestracja urządzenia: POST /devices po zgodzie na push. Tap na push otwiera szczegóły produktu. Flow 7: kasowanie logów przy zmianie expiry_date.
- EPIC 4 REPAIRS: repair_history, Flow 5, ekrany Repair History i Add Repair Form. Go to Repair History i ostatni serwis w szczegółach produktu. Flow 7: data zakupu nie późniejsza niż najwcześniejsza naprawa.
- EPIC 5 OCR: ocr_drafts, Flow 2, ekran OCR Scanner. Scan Receipt w Product Form, Flow 1 z draft_id.
- EPIC 6 EXPORT: Flow 6, ekran Export (PDF / CSV z linkiem do paragonu), pliki ważne 24 h. Wybór produktów i Export na liście, Export w szczegółach.

## Kryteria akceptacji

**Dla każdego epika:** działa end-to-end (ekrany, API, baza), wszystkie błędy z Error catalog są obsłużone zgodnie z tabelą, nie ma mocków ani martwych przycisków.

**EPIC 1 PRODUCTS**
- Dodanie produktu z paragonem tworzy produkt widoczny na liście i w szczegółach (z podglądem paragonu).
- Edycja zmienia dane produktu. Usunięcie kasuje produkt i plik paragonu.
- Cudzy lub nieistniejący produkt daje PRODUCT_NOT_FOUND. Błąd sieci lub 5xx otwiera General Error Screen i zapisuje wpis w error_logs.
- Na ekranach nie ma przycisków Export, Scan Receipt, Repair History ani pól gwarancji.

**EPIC 2 WARRANTIES**
- Dodanie produktu tworzy rękojmię (data zakupu + 24 miesiące), a gwarancję handlową tylko gdy podano okres.
- Lista pokazuje badge i days remaining, a filtr po stanie i sortowanie działają.
- Zmiana samej daty zakupu przelicza daty wygaśnięcia obu gwarancji (okres jest zapisany w period_months). Okres null w edycji usuwa gwarancję handlową.
- Migracja tworzy rękojmię (period_months = 24) dla produktów dodanych w epiku 1.

**EPIC 3 NOTIFICATIONS**
- Zarejestrowane urządzenie dostaje push przy progach 30, 7 i 1 dzień przed wygaśnięciem, każdy próg tylko raz. Dzień pominięty przez job jest nadrabiany przy następnym uruchomieniu.
- Błąd push daje do 3 ponowień, potem log ma status failed. Brak urządzenia daje failed z NO_DEVICE.
- Zmiana expiry_date gwarancji usuwa jej logi, więc przypomnienia startują od nowa. Edycja w trakcie pracy joba nie powoduje push z nieaktualną datą. Tap na push otwiera szczegóły produktu.

**EPIC 4 REPAIRS**
- Dodana naprawa pojawia się na liście napraw (najnowsza pierwsza), a szczegóły produktu pokazują datę ostatniego serwisu.
- Data naprawy nie może być z przyszłości ani wcześniejsza niż zakup. Edycja daty zakupu późniejszej niż najwcześniejsza naprawa jest odrzucona.
- Równoległe dodanie naprawy i edycja daty zakupu nie mogą zostawić naprawy sprzed zakupu (blokada wiersza produktu).

**EPIC 5 OCR**
- Zdjęcie paragonu daje draft wypełniony regułami z Technical decisions (pola, których nie znaleziono, są puste).
- Zatwierdzony draft tworzy produkt bez ponownego uploadu i zostaje powiązany z produktem.
- Nieczytelny paragon lub błąd OCR prowadzą do Fill manually. Discard ustawia status discarded.

**EPIC 6 EXPORT**
- Wybrane produkty eksportują się do PDF lub CSV w formacie z Technical decisions, a link działa 24 godziny.
- Pusta lista daje komunikat EXPORT_EMPTY na ekranie Export, bez ekranu błędu. Cudzy produkt daje PRODUCT_NOT_FOUND.
- Komórki CSV zaczynające się od =, +, - lub @ są poprzedzone apostrofem.
