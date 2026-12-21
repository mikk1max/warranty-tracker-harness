# Flows 1-8

Każdy flow to przepływ danych (DFD). Błędy są obsługiwane tak: zapis do error_logs i odpowiedź do użytkownika zgodnie z 05-error-catalog.md.

## Flow 1: Register a New Product

Użytkownik przesyła dane produktu (brand, model, serial number, store, purchase date), opcjonalną gwarancję commercial (okres w miesiącach, terms) i zdjęcie paragonu. System waliduje dane. Jeśli walidacja się nie powiedzie, błąd jest obsłużony: zapisany w Error Log i zwrócony użytkownikowi. Jeśli dane są poprawne, system wgrywa paragon do cloud storage, a następnie w jednej transakcji bazodanowej zapisuje produkt, rekord gwarancji statutory (period_months = 24, expiry_date = purchase_date + 24 miesiące) i, jeśli podano okres, rekord gwarancji commercial (period_months, expiry_date = purchase_date + okres, terms). Jeśli upload lub transakcja się nie powiedzie, nic nie jest zapisane: system robi rollback, kasuje wgrany paragon, zapisuje błąd i zwraca go użytkownikowi. Jeśli dane pochodzą z potwierdzonego draftu OCR (Flow 2), upload jest pomijany, a ta sama transakcja powiązuje też draft z nowym produktem i ustawia go na confirmed.

Notatki: walidacja wg 04-validation-rules.md. Z draftu OCR: pomiń upload, URL = raw_image_url draftu; draft musi być pending i należeć do użytkownika, inaczej DRAFT_NOT_FOUND. statutory: period_months 24, expiry = purchase_date + 24 miesiące. Przy błędzie: rollback i kasowanie paragonu.

## Flow 2: Scan Receipt with OCR

UWAGA: opis zrekonstruowany z API contract, Validation rules, Technical decisions i DDL. Oryginalny opis tekstowy z ramki Flow 2 w Miro nie był czytany w tej rewizji. Zweryfikuj z tablicą.

Użytkownik robi zdjęcie paragonu albo wybiera obraz. System waliduje obraz (image/jpeg, image/png, image/heic, do 10 MB), wgrywa go do cloud storage, wysyła do zewnętrznego serwisu OCR (timeout 15 s), parsuje zwrócony tekst deterministycznymi regułami (07-technical-decisions.md) i zapisuje draft w ocr_drafts (status pending, extracted_data z polami brand, model, purchase_date, store_name; dowolne z nich może brakować). Zwraca draft_id, raw_image_url i extracted_data. Użytkownik poprawia dane w Product Form i potwierdza (POST /products z draft_id) albo wybiera Fill manually, albo odrzuca draft (discard: status discarded). Błędy: IMAGE_INVALID, UPLOAD_FAILED, OCR_FAILED, OCR_UNREADABLE (przy każdym użytkownik może przejść do Fill manually).

## Flow 3: Check Warranty Status

Użytkownik otwiera Product details (ta sama kalkulacja daje badge i days remaining na Product list). System sprawdza, że produkt istnieje i należy do użytkownika, czyta jego rekordy gwarancji i liczy pozostałe dni dla każdego rekordu z expiry_date i dzisiejszej daty (UTC). Rekord jest wygasły, gdy jego expiry_date jest przed dziś. Nic nie jest zapisywane do magazynu danych. Nie ma osobnego endpointu: status jest częścią odpowiedzi GET /products/{id} i GET /products. Jeśli produkt nie zostanie znaleziony (lub należy do innego użytkownika) albo nie ma rekordów gwarancji, błąd jest obsłużony: zapisany w Error Log i zwrócony użytkownikowi.

## Flow 4: Send Expiry Reminder Notification

Scheduler uruchamia job codziennie (09:00 UTC, jedna instancja schedulera). System czyta wszystkie rekordy gwarancji i wybiera te należne: dla każdego rekordu najmniejszy próg z 30, 7 i 1 dni, który jego pozostałe dni osiągnęły (dni <= próg, niewygasła), jeśli ten próg nie ma jeszcze logu powiadomienia (dzień pominięty przez job jest nadrabiany przy następnym uruchomieniu). Dla każdego dopasowania system blokuje produkt-właściciela, tworzy log powiadomienia (status pending) i wysyła push do wszystkich urządzeń właściciela przez zewnętrzny serwis push. Przed każdą próbą ponownie sprawdza, że log nadal istnieje, a expiry_date jest niezmieniona (edycja Flow 7 kasuje logi), w przeciwnym razie próba jest odrzucana. Token odrzucony przez serwis push jako nieprawidłowy usuwa to urządzenie. Przy sukcesie log jest ustawiany na sent. Przy porażce, jeśli retry_count (liczba już wykonanych ponowień) jest poniżej 3, ten sam bieg joba czeka i ponawia (ponowienie 1 po 1 minucie, 2 po 5 minutach, 3 po 15 minutach) i zwiększa retry_count; gdy ponowienie 3 też się nie uda, log jest ustawiany na failed (ostateczny), a błąd zapisany w Error Log. Log pozostawiony jako pending po crashu jest ponawiany przez następny dzienny bieg. Użytkownik bez zarejestrowanego urządzenia dostaje log failed z last_error NO_DEVICE i bez ponowień. Jeśli nic nie pasuje, job kończy się do następnego dnia.

Notatki: wybór progu: najmniejszy osiągnięty próg z 30, 7, 1 (dni <= próg), raz: UNIQUE(warranty_id, threshold_days); treść push pokazuje rzeczywiste pozostałe dni. Wiersz produktu jest blokowany podczas tworzenia logu, nie podczas oczekiwania na retry. Przed każdą próbą: log istnieje i expiry_date bez zmian, inaczej próba jest odrzucana (bez błędu). Brak urządzenia: log failed, last_error NO_DEVICE, bez retry.

## Flow 5: Log a Repair or Service Visit

Użytkownik przesyła wpis naprawy (data, opis, koszt, serwis). System waliduje format wpisu, następnie w jednej krótkiej transakcji blokuje wiersz produktu, sprawdza, że produkt istnieje i należy do użytkownika oraz że data naprawy nie jest wcześniejsza niż data zakupu, i wstawia wpis do repair history log (blokada zapobiega sytuacji, w której równoległa edycja daty zakupu zostawia naprawę sprzed zakupu). Jeśli wpis jest nieprawidłowy, produkt nie zostanie znaleziony lub baza zawiedzie, błąd jest obsłużony: zapisany w Error Log i zwrócony użytkownikowi. Data ostatniego serwisu produktu nie jest przechowywana; zawsze jest to najnowsze repair_date w historii napraw.

Notatki: data nie później niż dziś + 1 dzień (UTC); koszt >= 0; opis max 2000. Data nie przed datą zakupu jest sprawdzana po załadowaniu i zablokowaniu produktu. Jedna krótka transakcja: blokada wiersza produktu, sprawdzenie daty, INSERT. Ostatni serwis = MAX(repair_date), nie przechowywany.

## Flow 6: Export Warranty Data

Użytkownik żąda eksportu wybranych produktów (z Product list: wybrane lub przefiltrowane; z Product details: jeden produkt) w PDF lub CSV. System sprawdza, że użytkownik jest właścicielem wszystkich wybranych produktów (uprawnienie = własność danych) i czyta produkty, ich rekordy gwarancji i historię napraw. System generuje ustrukturyzowany dokument, zapisuje go tymczasowo w cloud storage (ważny 24 godziny) i zwraca użytkownikowi link do pobrania. Jeśli nie wybrano produktów, system zapisuje pusty log eksportu (kod błędu EXPORT_EMPTY) i powiadamia użytkownika. Jeśli użytkownik nie jest właścicielem produktu, produkt nie zostanie znaleziony albo generowanie lub zapis się nie powiedzie, błąd jest obsłużony: zapisany w Error Log i zwrócony użytkownikowi.

## Flow 7: Edit a Product

Użytkownik edytuje produkt w formularzu i zapisuje; formularz jest wstępnie wypełniony z GET /products/{id}, w tym period_months. System waliduje format zmian. Następnie, w jednej transakcji bazodanowej, blokuje wiersz produktu, sprawdza, że produkt istnieje i należy do użytkownika, waliduje zmiany względem zapisanych danych (data zakupu nie później niż najwcześniejsza naprawa, pola commercial scalone z zapisanym rekordem) i aktualizuje produkt. Dla każdego rekordu gwarancji przelicza expiry_date = purchase_date + period_months; rekord commercial jest tworzony, aktualizowany lub usuwany stosownie do potrzeby (okres null usuwa go), a rekord statutory zawsze zostaje. Gdy expiry_date się zmieni, logi powiadomień tej gwarancji są kasowane w tej samej transakcji, żeby przypomnienia ruszyły od nowa dla nowej daty. Jeśli zmiany są nieprawidłowe, produkt nie zostanie znaleziony lub transakcja się nie powiedzie, błąd jest obsłużony: zapisany w Error Log i zwrócony użytkownikowi. Paragonu nie można wymienić.

Notatki: edytowalne: brand, model, serial no., store, purchase date, okres commercial (null usuwa) i terms. Paragon nieedytowalny. expiry = purchase_date + period_months, przeliczane przy każdej edycji. Logi gwarancji, której expiry_date się zmieniła, są kasowane (przypomnienia startują od nowa); gdy expiry_date się nie zmieniła (np. clamp końca miesiąca), logi zostają.

## Flow 8: Delete a Product

Użytkownik potwierdza usunięcie produktu na ekranie Delete Confirmation. System sprawdza, że produkt istnieje i należy do użytkownika. W jednej transakcji bazodanowej system usuwa produkt razem z jego rekordami gwarancji, historią napraw, logami powiadomień i powiązanym draftem OCR. Po transakcji system kasuje paragon z cloud storage; jeśli to się nie powiedzie, błąd jest tylko logowany (RECEIPT_DELETE_FAILED), a usunięcie jest nadal potwierdzane użytkownikowi. Jeśli produkt nie zostanie znaleziony lub transakcja się nie powiedzie, błąd jest obsłużony: zapisany w Error Log i zwrócony użytkownikowi.

Notatki: ekran Delete Confirmation jest pokazywany przed wysłaniem żądania. CASCADE: warranty_records, repair_history, notification_logs, ocr_drafts. Plik paragonu jest jednocześnie obrazem draftu, więc jest kasowany raz.
