# Validation rules

## Product (Flow 1, Flow 7)

- brand: wymagane, 1-255 znaków po przycięciu.
- model: wymagane, 1-255 znaków po przycięciu.
- serial_number: opcjonalne, do 255 znaków.
- store_name: opcjonalne, do 255 znaków.
- purchase_date: wymagane, data, nie później niż dziś + 1 dzień (UTC; tolerancja pokrywa strefy czasowe przed UTC), nie starsza niż 20 lat. Przy edycji nie może być późniejsza niż najwcześniejsze repair_date produktu (sprawdzane względem zapisanych danych, wewnątrz transakcji, po zablokowaniu wiersza produktu).
- receipt: wymagany przy dodawaniu produktu (wgrany obraz albo obraz potwierdzonego draftu OCR). JPG, PNG lub HEIC, do 10 MB. Nieedytowalny.
- draft_id: opcjonalne; draft musi należeć do użytkownika i mieć status pending, inaczej DRAFT_NOT_FOUND.
- commercial_period_months: opcjonalna liczba całkowita 1-120. commercial_terms: opcjonalne, do 2000 znaków, dozwolone tylko razem z okresem.
- Przy edycji (Flow 7) pola commercial są scalane z zapisanym rekordem: brak pola = bez zmiany; commercial_period_months = null usuwa gwarancję commercial razem z jej terms; liczba tworzy lub aktualizuje ją; commercial_terms = null lub pusty string usuwa terms; terms są dozwolone tylko gdy scalony wynik ma okres, inaczej VALIDATION_ERROR na commercial_terms. Gwarancja statutory (24 miesiące) nie jest edytowalna.

## OCR image (Flow 2)

image/jpeg, image/png lub image/heic, do 10 MB. Timeout serwisu OCR: 15 sekund. Draft przechowuje znalezione brand, model, purchase_date i store_name; dowolne z nich może brakować i użytkownik uzupełnia je przed potwierdzeniem. Odrzucenie draftu wymaga statusu pending, inaczej DRAFT_NOT_FOUND.

## Repair (Flow 5)

- repair_date: wymagane, data, nie później niż dziś + 1 dzień (UTC), nie przed purchase_date produktu (sprawdzane po załadowaniu i zablokowaniu produktu).
- description: opcjonalne, do 2000 znaków.
- cost: opcjonalne, liczba dziesiętna od 0 do 9 999 999,99 z co najwyżej 2 miejscami po przecinku.
- service_center: opcjonalne, do 255 znaków.

## Export (Flow 6)

product_ids: wymagane, 1-500 id, wszystkie muszą należeć do użytkownika. format: pdf lub csv. Pusta lista daje EXPORT_EMPTY. Bezpieczeństwo CSV: komórka tekstowa zaczynająca się od =, +, - lub @ jest poprzedzona apostrofem.

## Product list

state: all, active, expiring_soon lub expired. q: do 100 znaków. sort: nearest_expiry, purchase_date lub brand.

## Device

push_token: wymagany, 1-500 znaków, unikalny. platform: ios lub android.

## Validation response

HTTP 400 z kodem VALIDATION_ERROR i listą {field, message}. Formularz pokazuje komunikaty przy polach (General Error Screen nie jest używany). Reguły wymagające zapisanych danych (data naprawy względem daty zakupu, scalone pola commercial) są sprawdzane po załadowaniu i zablokowaniu produktu i zwracają ten sam VALIDATION_ERROR.
