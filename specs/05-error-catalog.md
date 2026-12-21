# Error catalog

## Format odpowiedzi błędu

`{code, message}`, plus `fields` dla VALIDATION_ERROR (lista `{field, message}`). Każdy obsłużony błąd jest zapisywany do error_logs: user_id, flow (FLOW_1 ... FLOW_8), error_code, message, context (id-ki i request id). Błędy w jobie schedulera są logowane bez odpowiedzi do użytkownika.

## Kody

| Code | HTTP | Flow | Co widzi użytkownik |
|---|---|---|---|
| VALIDATION_ERROR | 400 | 1, 5, 7 | Komunikaty przy polach formularza. Bez ekranu ogólnego błędu. |
| IMAGE_INVALID | 400 | 2 | Komunikat na ekranie skanu i opcja Fill manually. |
| UPLOAD_FAILED | 502 | 1, 2 | General Error Screen z Retry (we Flow 2 także Fill manually). Nic nie jest zapisane. |
| OCR_FAILED | 502 | 2 | Komunikat i opcja Fill manually. |
| OCR_UNREADABLE | 422 | 2 | Komunikat i opcja Fill manually. |
| PRODUCT_NOT_FOUND | 404 | 3, 5, 6, 7, 8 | General Error Screen z Back to Product list. Zwracane także, gdy produkt należy do innego użytkownika. |
| DRAFT_NOT_FOUND | 404 | 1, 2 | General Error Screen z Back to Product list. Draft nie istnieje, należy do innego użytkownika lub nie jest pending. |
| WARRANTY_NOT_FOUND | 500 | 3, 7 | General Error Screen. Produkt bez rekordów gwarancji (we Flow 7: bez rekordu statutory) to błąd danych; we Flow 7 transakcja jest wycofywana. |
| TRANSACTION_FAILED | 500 | 1, 7, 8 | General Error Screen z Retry. Transakcja jest wycofywana; we Flow 1 wgrany paragon jest kasowany. |
| DB_ERROR | 500 | 5 | General Error Screen z Retry. |
| EXPORT_EMPTY | 422 | 6 | Komunikat inline na ekranie Export: nic do wyeksportowania. Logowane z error_code EXPORT_EMPTY. |
| EXPORT_GENERATION_FAILED | 500 | 6 | General Error Screen z Retry. |
| STORAGE_ERROR | 502 | 6 | General Error Screen z Retry. |
| UNAUTHENTICATED | 401 | wszystkie | Aplikacja wraca do logowania (poza tym HLD). Nie logowane. |

## Błędy wewnętrzne (bez odpowiedzi do użytkownika)

- RECEIPT_DELETE_FAILED (Flow 8): logowane, usunięcie jest nadal potwierdzane.
- NO_DEVICE (Flow 4): log powiadomienia dostaje status failed, last_error NO_DEVICE, bez retry.
- PUSH_FAILED (Flow 4): dopóki retry_count (wykonane ponowienia) jest poniżej 3, ten sam bieg joba czeka i ponawia (po 1, 5 i 15 minutach) i retry_count + 1; gdy ponowienie 3 też się nie uda, log jest failed (ostateczny), last_error jest ustawione, a błąd zalogowany. Log pozostawiony jako pending po crashu jest ponawiany przez następny dzienny bieg. Przed każdą próbą job sprawdza, że log nadal istnieje, a expiry_date jest niezmieniona; jeśli nie (produkt edytowany lub usunięty), próba jest odrzucana bez błędu.

## Po stronie klienta

Błąd sieci lub timeout po stronie klienta otwiera General Error Screen z Retry. Retry powtarza ostatnie żądanie; Back to Product list opuszcza nieudaną akcję.
