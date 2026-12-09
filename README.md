# FoodLoop — pametna borba protiv bacanja hrane (v12)

**Tim:** Vasilisa Kurilova (24/061) i Lidija Vujović (24/037) · UDG, Savremene tehnologije · oblast Zelena agenda

> FoodLoop: web aplikacija za smanjenje bacanja hrane kroz praćenje namirnica, personalizovane preporuke obroka i zajednicu za razmjenu viška, uz mjerenje ekološkog i finansijskog uticaja korisnika.

## Linkovi
| | |
|---|---|
| **Izvorni kod** | https://github.com/vujoviclidija24037/SavremeneTehnologije |
| **Demo (radi odmah u pregledaču, HTTPS)** | https://vujoviclidija24037.github.io/SavremeneTehnologije/ |
| **Preuzimanje aplikacije (ZIP)** | https://github.com/vujoviclidija24037/SavremeneTehnologije/archive/refs/heads/main.zip |

**Demo na GitHub Pages** radi bez instalacije, na računaru i telefonu. Rade kamera i QR skener, ostava, javne baze (Open Food Facts, Open Prices, TheMealDB, Our World in Data), recepti, razmjena, dashboard sa prognozom, izazovi i engleska verzija. Kad se podesi Firebase (UPUTSTVO_FIREBASE.md), rade i prijava, sinhronizacija i push.
GitHub Pages je statički hosting i ne pokreće `server.py`. Zato u demo-u:
- stavke fiskalnog računa se unose ručno (QR računa se i dalje čita: PIB, datum i iznos);
- proizvod kojeg nema u Open Food Facts bazi čuva se samo na tom uređaju, a ne u zajedničkoj FoodLoop bazi.

Za punu verziju preuzmite ZIP i pokrenite `start_foodloop` (koraci ispod).

## Novo u v12
| Funkcija | Kako radi | Gdje |
|---|---|---|
| **Prijava i nalog** | Firebase Authentication (e-mail + lozinka, zaboravljena lozinka). Pri odjavi se podaci naloga uklanjaju sa uređaja. | dugme **Prijava** gore desno · `js/cloud.js` |
| **Sinhronizacija između uređaja** | Stanje korisnika se 0,7 s nakon izmjene upisuje u Cloud Firestore (`users/{uid}`). Drugi uređaji dobijaju izmjenu uživo (`onSnapshot`). Konflikt: pobjeđuje posljednji upis. | `cloudSaveNow()`, `cloudOnUser()` |
| **Zajednička ostava u oblaku** | `households/{kod}` sa listom članova. Cimer se pridružuje skeniranjem QR poziva, a namirnice se sinhronizuju uživo. Kod ima 10 nasumičnih znakova. | tab **Ostava** · `hhCreate()`, `hhJoin()` |
| **Javna razmjena viška** | `offers/{id}`: ponude drugih korisnika vide se sa oznakom ☁️ uživo. Preuzimanje je transakcija, pa isti višak ne mogu preuzeti dvije osobe. Objavljivač automatski dobija „podijeljeno“ (+20 poena). | tab **Razmjena** · `cloudTakeOffer()` |
| **Push notifikacije i kad je aplikacija zatvorena** | Firebase Cloud Messaging: pregledač registruje token (`users/{uid}.tokens`). GitHub Actions svako jutro pokreće `tools/posalji_podsjetnike.py`, koji šalje podsjetnik za namirnice sa rokom 0–2 dana. `sw.js` prikazuje poruku. | `.github/workflows/podsjetnici.yml` |
| **Predviđanje potrošnje** | Eksponencijalno izglađivanje sedmične potrošnje po vrsti, rizik bacanja po namirnici (FIFO), preporuka za kupovinu, prognoza u listi za kupovinu | tab **Uticaj** + Pregled · `js/prognoza.js` |
| **Engleska verzija (CG/EN)** | Prekidač u zaglavlju, izbor se pamti. Prevodi se cijeli interfejs, uključujući poruke i dijaloge. | `js/i18n.js`, `js/i18n-en.js` |
| **Instalacija kao aplikacija (PWA)** | `manifest.webmanifest` + ikonice: „Install“ na računaru, „Add to Home Screen“ na telefonu (potrebno za push na iPhone-u) | |

**Bez podešenog Firebase-a** (prazan `firebase-config.js`) aplikacija radi lokalno, kao v11. Podešavanje traje oko 15 minuta: **UPUTSTVO_FIREBASE.md**.

### Model podataka u Cloud Firestore
| Kolekcija / dokument | Polja | Ko smije (firestore.rules) |
|---|---|---|
| `users/{uid}` | `state` (ostava, događaji, računi, poeni, lista za kupovinu, domaćinstvo), `device`, `saveId`, `email`, `name`, `lang`, `tz`, `tokens[]`, `updatedAt` | samo vlasnik |
| `households/{kod}` | `name`, `members[]` (uid), `inv[]`, `updatedBy`, `saveId`, `updatedAt` | čitaju i mijenjaju članovi; nečlan smije samo da doda sebe (QR poziv); član smije da izađe |
| `offers/{id}` | `name`, `qty`, `cat`, `expiry`, `place`, `lat`, `lng`, `by`, `uid`, `status` (dostupno/preuzeto), `takenBy`, `takenByName`, `takenAt`, `createdAt` | svi prijavljeni čitaju; vlasnik upravlja; drugi smije samo dostupno → preuzeto, sa svojim uid-om |

### Prognoza potrošnje (formule)
- `x_t` = kg iskorištene i podijeljene hrane jedne vrste u sedmici *t* (posljednjih 8 sedmica)
- `F_1 = x_1`, `F_{t+1} = α·x_t + (1−α)·F_t`, `α = 0,4` → prognoza za sljedeću sedmicu; dnevna potrošnja `r = F / 7`
- Rizik (FIFO po roku): `očekivano bačeno = max(0, min(kg_i, Σkg do i − r·(dana do roka + 1)))`
- Nivo: visok ako je očekivano bačeno ≥ 50 % količine, srednji ako je > 0, inače nizak. Za vrstu sa manje od 2 događaja u 8 sedmica piše „Nema istorije“ (ništa se ne izmišlja).
- Preporuka za kupovinu = prognoza za 7 dana − zaliha kojoj rok ističe za 3 ili više dana

## Pokretanje
1. Raspakujte ZIP u jedan folder.
2. **Mac:** dvoklik na `start_foodloop.command`. **Windows:** dvoklik na `start_foodloop.bat`.
   Ručno: u folderu pokrenite `python server.py` i otvorite `http://localhost:8000`.
3. Dozvolite pristup kameri, a po želji i notifikacijama.

Ne otvarajte `index.html` dvoklikom: u `file://` režimu kamera ne radi. Za kameru je potreban **localhost ili HTTPS**.
`server.py` koristi samo standardnu Python biblioteku (bez instalacije paketa).

## Struktura
| Fajl / folder | Namjena |
|---|---|
| `index.html` | Aplikacija (HTML, CSS, JavaScript); čitači QR/EAN koda su ugrađeni |
| `js/cloud.js` | v12: Firebase (prijava, sinhronizacija, zajednička ostava, razmjena, push token) |
| `js/prognoza.js` | v12: predviđanje potrošnje i rizika bacanja |
| `js/i18n.js`, `js/i18n-en.js` | v12: prekidač jezika i engleski prevod |
| `firebase-config.js` | v12: podaci Firebase projekta (prazno = lokalni režim) |
| `firestore.rules` | v12: pravila pristupa za Cloud Firestore |
| `vendor/firebase/` | Firebase JS SDK 10.14.1 (Apache-2.0), lokalna kopija |
| `tools/posalji_podsjetnike.py`, `.github/workflows/podsjetnici.yml` | v12: dnevni push podsjetnik preko GitHub Actions |
| `manifest.webmanifest`, `icons/` | v12: instalacija kao aplikacija (PWA) |
| `UPUTSTVO_FIREBASE.md` | v12: podešavanje Firebase-a korak po korak |
| `server.py` | Lokalni server: statički fajlovi, `/api/proxy` (samo javne baze sa liste), `/api/racun` (fiskalni račun), FoodLoop baza, `/api/status` |
| `sw.js` | Service worker: notifikacije „troši prvo“ i push poruke (Firebase Cloud Messaging) |
| `vendor/chart.umd.js` | Chart.js 4.4.1 (MIT), grafikoni rade i bez interneta |
| `data/co2-factors-owid.json` | Rezervna kopija OWID faktora (38 vrsta), koristi se samo kad OWID nije dostupan |
| `data/foodloop-proizvodi.json` | FoodLoop baza proizvoda kojih nema u Open Food Facts bazi (puni je `server.py`) |
| `test-kodovi/` | Testni GS1 QR, FoodLoop QR, EAN-13 i testni (izmišljeni) QR računa — opis u `OPIS.txt` |

## Javne baze podataka (uživo)
| # | Baza | Šta daje | Endpoint | Ažuriranje | Licenca | Funkcije |
|---|---|---|---|---|---|---|
| 1 | **Open Food Facts** | naziv, brend, količina, kategorije, slika, oznaka zemlje | `/api/v2/product/{bar-kod}.json`, `/cgi/search.pl?…&tag_0=montenegro` | kontinuirano (zajednica) | ODbL | `offProduct()`, `searchOFF()`, `lookupBarcode()` |
| 2 | **Open Prices** | stvarne cijene po bar-kodu, datum, grad | `prices.openfoodfacts.org/api/v1/prices?product_code=…` | kontinuirano | ODbL | `openPrices()` |
| 3 | **TheMealDB** | recepti po sastojku, priprema | `filter.php?i=…`, `lookup.php?i=…` | povremeno | besplatno za edukaciju | `renderMealDB()`, `mealDetail()` |
| 4 | **Our World in Data** (Poore & Nemecek 2018) | kg CO₂e po kg za 38 vrsta hrane | `ourworldindata.org/grapher/ghg-per-kg-poore.csv` | statično (studija 2018, podaci 2010) | CC BY 4.0 | `loadCo2Factors()` |
| 5 | **Uprava prihoda i carina CG** | stavke fiskalnog računa iz QR koda | `mapr.tax.gov.me/ic/api/verifyInvoice` (preko `server.py`) | pri svakoj kupovini; provjera do 90 dana | javni servis | `parseFiscal()`, `handleReceipt()` |

**Kako se poziva:** `pubFetch(url)` prvo zove javni API direktno iz pregledača; ako to blokira CORS ili mreža, ide preko `server.py → /api/proxy`, koji propušta **samo** domene sa liste i šalje User-Agent aplikacije.
**Panel „Javne baze podataka (uživo)"** pokazuje dostupnost svake baze i lokalnog servera. Servis Poreske uprave nema javnu provjeru dostupnosti, pa se on provjerava tek pri skeniranju pravog računa (panel to jasno piše, ne prikazuje lažno ✅).

## Unos preko QR koda
| Kod | Parser | Šta se dešava |
|---|---|---|
| **Fiskalni račun (CG)** | `parseFiscal()` | Čita IKOF, PIB, datum, iznos; preko `server.py` preuzima stavke; korisnik potvrđuje stavke, vrstu, cijenu i rok. Isti račun ne može dva puta. |
| **GS1 QR / Digital Link** | `parseGS1()` | Pretraga po GTIN-u, **automatski rok** (AI 17) i LOT (AI 10). |
| **FoodLoop QR** `FOODLOOP:{…}` | `parseFoodLoop()` | Preuzimanje podijeljene hrane, poziv u zajedničku ostavu, etiketa domaće hrane. |
| **EAN/UPC bar-kod** | regex | **FoodLoop baza → Open Food Facts → keš u pregledaču → forma za novi proizvod**; cijena iz Open Prices. |

Svaki kadar kamere (~6 u sekundi) i svaka fotografija prolaze kroz `BarcodeDetector` (ako postoji), **jsQR 1.4.0** i **ZXing 0.21.3**.

## FoodLoop baza (proizvodi kojih nema u Open Food Facts)
Kad je bar-kod pročitan, a proizvoda nema u OFF bazi (HTTP 404), aplikacija:
1. prikaže pročitani bar-kod i zemlju GS1 prefiksa (npr. 860 = Srbija, 389 = Crna Gora);
2. otvori formu: naziv (obavezno), brend, količina, vrsta za CO₂, rok, cijena;
3. sačuva proizvod u `data/foodloop-proizvodi.json` (preko `server.py`) i doda ga u ostavu.

Sljedeće skeniranje ga prepoznaje odmah, i kod drugog korisnika istog servera. Bez `server.py` proizvod se čuva samo na tom uređaju.
**API:** `GET /api/foodloop/proizvod?code=` · `POST /api/foodloop/proizvod` (provjerava bar-kod 8–14 cifara i naziv) · `GET /api/foodloop/proizvodi?q=`

## Formule
- `masa (kg)` iz količine: `330 ml → 0,33` · `500 g → 0,5` · `1 l → 1` · `6 kom jaja → 6 × 0,06` · `2 x 250 g → 0,5`
- `CO₂e spašene hrane = Σ masa iskorištene i podijeljene hrane × EF(vrsta)` · primjer: 0,2 kg sira × 23,88 = **4,78 kg CO₂e**
- `CO₂e bačene hrane = Σ masa bačene i kompostirane hrane × EF(vrsta)`
- `Ušteda € = Σ cijena iskorištenih + podijeljenih namirnica`
- `Stopa bacanja = bačeno kg ÷ (sačuvano kg + bačeno kg)` (kompost se računa kao gubitak hrane)

**Napomena o CO₂:** „CO₂e spašene hrane" je otisak (emisija iz proizvodnje) hrane koja je pojedena umjesto bačena. Ta emisija je već nastala, pa je ne nazivamo „izbjegnutom". Stvarno izbjegnuta emisija postoji tek kad korisnik zbog manjeg bacanja kupuje manje nove hrane.
Faktori emisije: **Poore & Nemecek (2018), Our World in Data** (globalni prosjek, podaci 2010). Kategorija „Ostalo (procjena)" = 2,0 i **nije iz studije**, nego je procjena tima.

## MVP funkcije
- **Digitalna ostava:** ručni unos, QR računa, GS1 QR, bar-kod, FoodLoop baza; sortiranje; akcije *Potrošeno / Podijeli / Kompost / Bačeno*.
- **Podsjetnici „troši prvo":** baner + sistemske notifikacije za rok ≤ 2 dana (pri otvaranju i svakih sat vremena).
- **Recepti:** 12 lokalnih + TheMealDB; bodovi = Σ težina sastojaka (rok ≤ 1 dan → 3, ≤ 3 → 2, ostalo → 1) + udio pronađenih. „Skuvao/la sam" pita koliko je od svake namirnice iskorišteno (sve, ¾, pola, ¼, ništa); ostatak ostaje u ostavi.
- **Razmjena viška:** objava, mjesto preuzimanja, udaljenost (Geolocation + haversine), OpenStreetMap, QR za preuzimanje.
- **Impact dashboard:** €, kg, CO₂e spašene i bačene hrane, stopa bacanja, Chart.js grafikoni.
- **Gejmifikacija:** poeni, nivoi, 8 bedževa, „Zero Waste sedmica", rang-lista (demo).
- **Zajednička ostava** i **lista za kupovinu bez duplog kupovanja**.

## Podaci i privatnost
- Stanje se čuva u `localStorage` pregledača (ključ `foodloop_v6`).
- **Demo istorija** postoji za prethodne mjesece i za tekući mjesec (označeno; dugme „Ukloni demo podatke" je briše).
- Poreskoj upravi idu samo IKOF, PIB i vrijeme računa. U FoodLoop bazu ide samo opis proizvoda (bez ličnih podataka).

## Izmjene u v11
| Problem u v9 | Ispravka |
|---|---|
| „Izbjegnuto CO₂e" je cijeli otisak pojedene hrane | Natpisi „CO₂e spašene hrane", objašnjenje u „Kako računamo" i prikaz CO₂e bačene hrane |
| Nepoznat bar-kod → „HTTP 404" | FoodLoop baza + forma (v10) u `server.py` i `index.html` |
| Nedostajali `vendor/`, `data/`, `test-kodovi/` | Dodati (Chart.js 4.4.1, OWID kopija, testni kodovi) |
| Dashboard „Ovaj mjesec" = 0 na početku | Demo događaji i za tekući mjesec (i za postojeće podatke) |
| „Potrošeno" na isteklu namirnicu tiho upisano kao bačeno | Korisnik bira: potrošeno (bez poena) ili bačeno |
| Datumi po UTC-u (00:00–01:00 = jučerašnji dan, DEMO račun sat ranije) | `ymd()`, `todayStr()`, `datePlus()`, `localIso()` po lokalnom vremenu |
| Namirnica istekla juče prikazana kao „Ističe danas" | `daysLeft()` računa kalendarske dane |
| Poeni za svako skeniranje, i kad proizvod nije pronađen | Poeni tek kad je namirnica dodata, jednom po kodu dnevno; neprepoznat kod se ne broji kao sken |
| „Skuvao/la sam" trošilo cijelu namirnicu | Izbor dijela (sve / ¾ / pola / ¼ / ništa), funkcija `consumePart()` |
| `2 x 250 g` = 0,25 kg | `kgOf()` prepoznaje višestruka pakovanja → 0,5 kg |
| Panel prikazivao Poresku kao „dostupno" | Panel provjerava `/api/status` lokalnog servera; za Poresku piše da se provjerava pri skeniranju |

## Testirano (v12)
Automatski testovi u Chromium-u (Playwright), vremenska zona Europe/Podgorica:
- **Oblak: 17/17 provjera** sa test-zamjenom Firebase-a (mock) i dva „uređaja“ (različiti origin-i):
  - registracija i upis stanja;
  - sinhronizacija na drugi uređaj (spajanje bez duplikata) i uživo nazad;
  - zajednička ostava sa drugim korisnikom (QR poziv, namirnice u oba smjera, broj članova);
  - razmjena (objava, preuzimanje transakcijom, automatski „podijeljeno“ kod objavljivača);
  - push token, odjava (podaci naloga uklonjeni sa uređaja).
- **Push skripta:** test sa lažnim Firestore/FCM provjerava:
  - izbor namirnica sa rokom 0–2 dana (isteklo i daleki rok se ne šalju);
  - CG/EN tekst i zajedničku ostavu;
  - uklanjanje neispravnog tokena.
- **Engleski:** automatski prolaz kroz svih 7 tabova i glavne tokove: nema neprevedenog teksta, osim naziva koje unosi korisnik.
- **Lokalni režim (bez Firebase-a) i GitHub Pages:** svih 7 tabova bez JavaScript grešaka; testni kodovi se i dalje čitaju sa fotografije.

**Nije moglo biti testirano iz razvojnog okruženja (nema pristupa Google serverima):**
- pravi Firebase projekat;
- `firestore.rules` u emulatoru;
- stvarna isporuka push poruke.

Provjerite ih po koraku 7 u UPUTSTVO_FIREBASE.md.

## Testirano (v11)
U Chromium-u (Playwright), vremenska zona Europe/Podgorica, odgovori javnih baza simulirani u njihovom dokumentovanom formatu:
- svih 11 ispravki iz tabele iznad (21 automatska provjera, bez JavaScript grešaka);
- FoodLoop baza: OFF 404 → forma → upis u `data/foodloop-proizvodi.json` → drugi profil pregledača prepoznaje proizvod;
- svi kodovi iz `test-kodovi/` pročitani sa fotografije bez `BarcodeDetector`-a (kao Chrome na Windows-u);
- datum u 00:30 po lokalnom vremenu daje tačan dan.

**Nije moglo biti testirano iz razvojnog okruženja:** pravi pozivi javnim bazama i servisu Poreske uprave (nema interneta). Testirajte pravi fiskalni račun (do 90 dana) prije prezentacije.

## Ograničenja v12
- Sinhronizacija koristi pravilo „pobjeđuje posljednji upis“: ako dva uređaja istovremeno mijenjaju istu ostavu bez interneta, zadnji upis prepisuje prethodni.
- Push podsjetnik se šalje jednom dnevno (GitHub Actions cron može kasniti nekoliko minuta). Na iPhone-u radi samo kad je aplikacija dodata na početni ekran.
- Prognoza je jednostavan model (jedna vrsta, bez sezonskih uticaja) i treba bar 2 događaja po vrsti. Sa demo istorijom prikazuje ilustrativne brojke.
- Recepti iz TheMealDB su na engleskom i u crnogorskoj verziji.

## Licenca podataka
Open Food Facts i Open Prices: ODbL/DbCL. Our World in Data: CC BY 4.0. Pri objavljivanju izvedene baze navedite izvor.
