# Interface Schema (ekrany i nawigacja)

Graf ekranów z listą elementów. Układ wizualny i style nie są określone: patrz `decisions.md` (sekcja Mobile UI).

## Ekrany

**Product list**
- Lista produktów z badge statusu gwarancji (liczone z expiry_date).
- Days remaining do najbliższego wygaśnięcia.
- Go to Product Details.
- Add Product.
- Filter / Sort.
- Select products (checkboxy).
- Export (wybrane lub przefiltrowane produkty).
- Stan pusty: "No products yet".

**Product details**
- Dane produktu (brand, model, serial number, store, purchase date), zdjęcie paragonu (podgląd, podpisany link).
- Status i wygaśnięcie gwarancji commercial ("No commercial warranty", gdy brak).
- Status i wygaśnięcie gwarancji statutory (purchase date + 24 miesiące).
- Last service date (najnowsza data naprawy, wyliczana).
- Go to Repair History.
- Edit Product.
- Export.
- Delete Product.

**Delete Confirmation**
- Tekst: "Are you sure? Deletes warranties, repairs and notification logs".
- Confirm delete, Cancel.

**Repair History**
- Lista wizyt serwisowych (data, koszt, opis, serwis), najnowsza pierwsza.
- Add Repair.

**Add Repair Form**
- Formularz wpisu naprawy, Submit.

**Export**
- Podsumowanie wyeksportowanych danych (wybrane produkty, ich gwarancje i naprawy).
- Wybór formatu (PDF / CSV).
- Download (link ważny 24 h).

**Product Form (Add / Edit)**
- Formularz danych produktu (brand, model, serial number, store, purchase date).
- Opcjonalna gwarancja commercial: okres w miesiącach, terms. Przy edycji pola są wstępnie wypełnione; pusty okres usuwa gwarancję.
- Podgląd zdjęcia paragonu (tylko Add).
- Statutory warranty liczona automatycznie.
- Scan Receipt (tylko Add).
- Submit, Cancel.

**OCR Scanner**
- Widok kamery / obrazu.
- Dane wyciągnięte z paragonu (draft).
- Confirm draft, Fill manually, Cancel.

**General Error Screen**
- Komunikat błędu (kod, tekst).
- Retry the last request.
- Back to Product list.
- Każdy ekran otwiera go przy ogólnym błędzie żądania. Błędy walidacji i EXPORT_EMPTY są pokazywane inline (patrz Error catalog).

## Nawigacja

- Product list: Go to Product Details → Product details; Add Product → Product Form (Add); Export → Export; Delete (przez details).
- Product Form: Submit → Product details; Scan Receipt → OCR Scanner; Cancel → poprzedni ekran.
- OCR Scanner: Confirm draft / Fill manually → Product Form; Cancel → Product Form.
- Product details: Go to Repair History → Repair History; Edit Product → Product Form (Edit); Export → Export; Delete Product → Delete Confirmation.
- Delete Confirmation: Confirm delete → Product list; Cancel → Product details.
- Repair History: Add Repair → Add Repair Form. Add Repair Form: Submit → Repair History.
- Tap na push otwiera Product details tego produktu.
- General Error Screen: Retry → ponawia ostatnie żądanie; Back to Product list → Product list.
