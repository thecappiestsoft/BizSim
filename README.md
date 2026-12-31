# BizSim Hot-Seat — Turowy Symulator Firmy (Mini-ERP)

🌐 **Opis, zrzuty ekranu i wskazówki dla nauczycieli:** [BizSim na CappySoft.pl](https://cappysoft.pl/2026/11/17/bizsim/)

Moduł 1/3 · architektura offline-first · © 2026 CappySoft.pl

Aplikacja do rozgrywek klasowych na jednym ekranie (tablica interaktywna / projektor).
Działa w przeglądarce: bez własnego serwera, bez bazy danych, bez CDN i bez zależności npm.

---

## Szybki start

| Sposób | Co zrobić |
|---|---|
| **Wersja deweloperska** | Otwórz `index.html` dwuklikiem (działa z `file://`). |
| **Jeden plik dla nauczyciela** | Otwórz `dist/bizsim-hotseat.html`, czyli gotowy plik ze wszystkim w środku. |
| **Przebudowa jednego pliku** | `node tools/build-single-file.js` (albo `npm run build`) |
| **Testy silnika** | `node --test tests/*.test.js` (albo `npm test`), wymaga Node.js ≥ 18 |

> Skrypty są ładowane jako klasyczne `<script>` (bez modułów ES), bo moduły ES nie działają
> przy otwieraniu pliku przez `file://`. Każdy plik rejestruje się we wspólnej przestrzeni
> nazw `window.BizSim`.

---

## Publikacja na GitHub Pages

Aplikacja to statyczna strona (sam HTML, CSS i JS), więc nie trzeba niczego budować.

1. Utwórz repozytorium na GitHubie i wgraj **zawartość tego folderu** tak, żeby `index.html` był w głównym katalogu repozytorium.
   ```bash
   git init
   git add .
   git commit -m "BizSim Hot-Seat"
   git branch -M main
   git remote add origin https://github.com/<uzytkownik>/<repozytorium>.git
   git push -u origin main
   ```
2. W repozytorium wejdź w **Settings → Pages**. W sekcji *Build and deployment* wybierz **Source: Deploy from a branch**, gałąź **main** i folder **/ (root)**, a potem kliknij **Save**.
3. Po 1–2 minutach aplikacja będzie dostępna pod adresem `https://<uzytkownik>.github.io/<repozytorium>/`.

Uwagi:
- Plik `.nojekyll` wyłącza przetwarzanie przez Jekyll. Pliki trafiają na stronę dokładnie w takiej postaci, w jakiej są w repozytorium.
- Wszystkie ścieżki są względne, więc strona działa także w podkatalogu (`/<repozytorium>/`).
- GitHub Pages rozróżnia wielkość liter w nazwach plików. Nowe pliki dodawaj w `index.html` dokładnie z taką nazwą, jaką mają na dysku.
- Workflow `.github/workflows/tests.yml` uruchamia testy i build przy każdym pushu (zakładka **Actions**). Nie wpływa na publikację strony.
- Na stronie przez HTTPS zapis do pliku `.bizsim` otwiera okno „Zapisz jako” (File System Access API) w Chrome i Edge. W innych przeglądarkach plik po prostu się pobiera.

---

## Funkcje

- Maszyna stanów: `SETUP → DECISION_PHASE (lobby ⇄ kurtyna ⇄ formularz) → SIMULATION_TICK → LEADERBOARD (raport / ranking)`
- **Kurtyna prywatności**: lobby pokazuje tylko statusy `[OCZEKUJE]` / `[GOTOWY]` / `[BANKRUT]`. Formularz zawsze startuje z wartości domyślnych, a po „Zatwierdź i ukryj” jest czyszczony.
- Formularz z suwakami (cena, produkcja, marketing, zatrudnienie) i **kalkulatorem progu rentowności** liczonym na żywo.
- Raport kwartalny: wykres słupkowy zysku netto, kołowy udziału w rynku, liniowy gotówki (czyste SVG) oraz zapowiedź zdarzenia na kolejny kwartał.
- Ranking końcowy z podium.
- Zapis/odczyt plików `.bizsim` (JSON + **SHA-256**). Plik edytowany ręcznie jest odrzucany.
- Autozapis w `localStorage` (`bizsim_autosave`) po każdej decyzji i turze, ostrzeżenie przy F5 (`beforeunload`).
- 3 scenariusze: Piekarnia, Software House, Kawiarnia.
- **Język PL | EN** oraz **motyw jasny / ciemny** (przełącznik z samymi ikonami). Oba ustawienia są zapamiętywane.
- **Panel nauczyciela** (przycisk w nagłówku, opcjonalnie chroniony PIN-em), z czterema zakładkami:
  - **Rynek**: popyt na zespół, elastyczność cenowa, koszt produkcji, płaca, wydajność pracownika, CIT, limit i odsetki debetu, kara/premia reputacji.
  - **Zespoły**: nazwy, premie i kary gotówkowe (±500 / ±1000 zł), reputacja, pracownicy, moce maszyn, ratowanie zespołu z bankructwa.
  - **Zdarzenia**: ręczny wybór zdarzenia na bieżący kwartał; losowanie zdarzeń włączone lub wyłączone.
  - **Gra**: liczba kwartałów (także wydłużenie zakończonej gry), widoczność kalkulatora progu rentowności i podpowiedzi o popycie, PIN, odblokowanie decyzji wszystkich zespołów, **cofnięcie ostatniego kwartału** (do 5 kroków wstecz, tylko w bieżącej sesji przeglądarki).

## Urządzenia zespołów (dodatek)

„Otwórz pokój” na ekranie startowym albo w lobby. Każdy zespół dołącza kodem lub QR ze swojego telefonu albo laptopa i wypełnia ten sam formularz co przy komputerze, równocześnie z innymi. Zespół bez urządzenia nadal podchodzi do komputera, a oba sposoby można łączyć w jednym kwartale.

- Finanse i decyzje zespołu dostają tylko jego urządzenia. Na wspólnym ekranie widać jedynie pieczątkę GOTOWY.
- Zespół wybiera się raz. Potem może go zmienić tylko osoba prowadząca („Pokaż kod” → „Osoby i zespoły”).
- Do końca kwartału decyzje można poprawić. Decyzje z innego kwartału są odrzucane.
- Losowe pseudonimy, bez kont. Treść jest szyfrowana, a serwery pośredniczące widzą tylko zaszyfrowane dane. Tylko ten dodatek wymaga internetu.
- Połączenie: [CappyRoom](https://github.com/thecappiestsoft/CappyRoom) (`js/kapi-room.js`, kopia modułu, nie zmieniać tutaj), obsługa w `js/room.js`. Test w przeglądarce: `node tools/room-test.js` (Chrome albo Edge).

## Wygląd

Motyw jasny to **zeszyt w kratkę**: czerwony margines, niebieski długopis, zakreślacz dla najważniejszych przycisków, suwaki w postaci linijek.
Motyw ciemny to **zielona tablica szkolna** z drewnianą ramą i kolorową kredą.
Statusy zespołów to **pieczątki** (GOTOWY / BANKRUT / POUFNE), zdarzenie rynkowe jest karteczką przyklejoną taśmą (lub przypiętą magnesem),
a kurtyna prywatności to zamknięta **teczka „POUFNE”**.

Fonty: **Big Shoulders** (nagłówki i liczby, czytelne z końca sali) i **Work Sans** (tekst).
Oba są dołączone lokalnie w `assets/fonts/` (licencja SIL OFL, okrojone do znaków polskich i łacińskich), więc działają bez internetu.

---

## Struktura katalogów

```
bizsim-hotseat/
├── index.html                    # punkt wejścia (GitHub Pages): kontenery, kolejność CSS i JS
├── .nojekyll                     # GitHub Pages: pliki serwowane bez Jekylla
├── .github/workflows/tests.yml   # CI: testy + build przy każdym pushu
├── .editorconfig / .gitignore
├── README.md
├── package.json                  # skróty: npm run build / npm test
├── assets/fonts/                 # Big Shoulders + Work Sans (.woff, licencja OFL)
├── css/
│   ├── base/
│   │   ├── fonts.css             # @font-face (lokalne pliki z assets/fonts)
│   │   ├── tokens.css            # typografia, odstępy, zaokrąglenia (bez kolorów)
│   │   ├── themes.css            # KOLORY: zeszyt (jasny) i tablica (ciemny), kolory zespołów --team-0…7
│   │   └── reset.css             # reset + klasy pomocnicze
│   ├── layout/app-shell.css      # nagłówek, treść, stopka, responsywność
│   ├── components/               # przyciski, formularze, karty, tabele, plakietki,
│   │                             # przełączniki, modale/toasty, wykresy
│   └── views/                    # style poszczególnych ekranów (1 plik = 1 widok)
├── js/
│   ├── core/sha256.js            # SHA-256 w czystym JS (działa też z file://)
│   ├── data/presets.js           # scenariusze + wspólne zasady gry (GAME_RULES)
│   ├── engine/
│   │   ├── engine.js             # CZYSTE funkcje symulacji: processTurn, progi, ranking
│   │   ├── events.js             # katalog zdarzeń rynkowych + deterministyczny RNG
│   │   └── factory.js            # tworzenie nowego GameState
│   ├── services/
│   │   ├── storage.js            # .bizsim, suma kontrolna, localStorage, File System Access API
│   │   └── preferences.js        # motyw i język
│   ├── i18n/
│   │   ├── i18n.js               # t(), formatowanie kwot i liczb
│   │   └── locales/{pl,en}.js    # słowniki tłumaczeń
│   ├── ui/
│   │   ├── dom.js                # html`` (auto-escape), mount, delegacja zdarzeń
│   │   ├── icons.js              # ikony SVG
│   │   ├── charts.js             # wykresy SVG: bar / pie / line
│   │   ├── components/           # header, modal, toast, event-card
│   │   └── views/                # setup, lobby, curtain, decision, simulation, report, final, teacher
│   ├── kapi-room.js              # moduł połączenia (kopia z repozytorium CappyRoom)
│   ├── room.js                   # urządzenia zespołów
│   ├── app.js                    # kontroler + maszyna stanów + akcje
│   └── main.js                   # start aplikacji
├── tests/engine.test.js          # testy jednostkowe (node:test)
├── tools/build-single-file.js    # bundler do jednego pliku HTML
└── dist/bizsim-hotseat.html      # gotowy plik jednoplikowy
```

### Zasady podziału kodu

- **Silnik (`js/engine`) nie zna DOM-u.** Można go testować w Node i podmieniać niezależnie od UI.
- **Widoki nie zmieniają stanu.** Dostają `ctx` (`game`, `ui`, `actions`) i wywołują akcje z `app.js`.
- **Każdy render widoku tworzy nowy kontener**, więc stare nasłuchiwacze zdarzeń nie kumulują się.
- **Teksty interfejsu są tylko w `js/i18n/locales/*.js`.** W kodzie widoków nie ma napisów na sztywno.
- **Kolory są tylko w `css/base/themes.css`.** Komponenty używają zmiennych `--c-*`.

---

## Silnik symulacji (`processTurn`)

| Krok | Wzór |
|---|---|
| 1. Atrakcyjność | `S_i = (P_avg / P_i)^E · (1 + ln(1 + M_i/1000)) · (R_i / 50)` |
| 2. Popyt | `D_total = D_base · Event_demand · (1 + 0.05·N)`, `D_i = floor(D_total · S_i/ΣS)` (gdy `ΣS = 0` → 0) |
| 3. Sprzedaż | `MaxCap = min(Prod, Employees·unitsPerEmployee, machineCapacity)`, `Sold = min(D, MaxCap)`, brak towaru oznacza reputację −3 |
| 4. Wynik | `Rev = Sold·P`, `Costs = MaxCap·UnitCost·Event_cost + Employees·Wage + M`, `EBIT = Rev − Costs`, CIT 9% tylko gdy `EBIT > 0` |
| 5. Gotówka | odsetki 15% od ujemnego salda, `Cash < −5000` oznacza bankructwo i blokadę zespołu |

**Odstępstwa od specyfikacji (świadome, łatwe do zmiany w `presets.js`):**

- Wydajność „150 szt./pracownika” jest parametrem `unitsPerEmployee` dla każdego scenariusza. Przy wartościach z przykładu w specyfikacji (płaca 4800 zł, 150 szt., cena 12,50 zł) każda firma bankrutowałaby w 2 turach.
- `baseMarketDemand = demandPerTeam × liczba zespołów`, dzięki czemu gra jest zbalansowana dla 2–8 grup.
- Reputacja rośnie o +1, gdy zespół obsłużył cały popyt (spec. opisuje tylko spadek o 3).
- Tura 1 ma zawsze zdarzenie „Stabilny rynek”. Kolejne zdarzenia są losowane deterministycznie z ziarna gry (`config.seed`).

---

## Format pliku `.bizsim`

JSON zgodny ze schematem ze specyfikacji (`meta`, `config`, `teams[]`), uzupełniony o
`config.seed`, `config.unitsPerEmployee`, `config.rules`, `defaultDecisions`, `phase`,
`finished`, `marketHistory[]` oraz `teams[].bankrupt`.

`meta.checksum` = SHA-256 z kanonicznego JSON-a (posortowane klucze) z polem `checksum`
ustawionym na `""`. Przy imporcie sprawdzane są wymagane klucze i suma kontrolna.

---

## Jak rozbudować

| Zadanie | Gdzie |
|---|---|
| Nowe zdarzenie rynkowe | `js/engine/events.js` (`EVENT_CATALOG`) + `events.<ID>` w obu plikach `locales` |
| Nowy scenariusz | `js/data/presets.js` (`PRESETS`) + `presets.<id>` w `locales` |
| Nowy język | skopiuj `js/i18n/locales/en.js`, dodaj `<script>` w `index.html` i kod w `Preferences.LANGS` oraz przycisk w `ui/components/header.js` |
| Zmiana kolorów | `css/base/themes.css` |
| Zmiana tekstu w stopce | klucz `app.footer` w `locales/*.js` |
| Nowe ustawienie w panelu nauczyciela | pole w `js/ui/views/teacher-view.js` (atrybut `data-path`) + `buildTeacherDraft` / `applyTeacherDraft` w `js/app.js` |
| Nowy widok | `js/ui/views/<nazwa>-view.js` + gałąź w `viewModule()` w `js/app.js` |

Po zmianach uruchom `npm test` i `npm run build`.

## Program na Windows, macOS i Linux

Gotowe wersje, które działają bez internetu i przeglądarki, są w [wydaniach](https://github.com/thecappiestsoft/BizSim/releases/latest). Nie mają płatnego podpisu, więc przy pierwszym uruchomieniu system pokaże ostrzeżenie.

Buduje je GitHub Actions z folderu [`desktop/`](desktop): podnieś wersję w `desktop/package.json`, scal zmianę i dodaj tag z tym samym numerem, np. `v1.0.1`. Paczki trafią do szkicu wydania.
