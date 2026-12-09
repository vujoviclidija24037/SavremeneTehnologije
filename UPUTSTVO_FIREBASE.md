# FoodLoop v12: podešavanje Firebase-a (oko 15 minuta)

Bez ovog podešavanja FoodLoop radi **lokalno**, kao v11: sve osim prijave, sinhronizacije zajedničke ostave i razmjene između uređaja i push notifikacija.
Sve što je potrebno je besplatno: Firebase plan **Spark**, Cloud Messaging i GitHub Actions za javni repozitorijum.

## 1. Napravi Firebase projekat
1. Otvori https://console.firebase.google.com i prijavi se Google nalogom.
2. **Add project** → naziv `foodloop` → Google Analytics **isključi** → Create project.

## 2. Registruj web aplikaciju i popuni `firebase-config.js`
1. ⚙️ **Project settings** → dolje **Your apps** → ikonica **`</>`** (Web) → nadimak `FoodLoop` → **Register app** (Hosting ne treba).
2. Prikazaće se `firebaseConfig`. Prepiši vrijednosti u fajl **`firebase-config.js`**: `apiKey`, `authDomain`, `projectId`, `storageBucket`, `messagingSenderId`, `appId`.
   Ovi podaci nisu tajni. Podatke korisnika štite pravila iz koraka 4.

## 3. Uključi prijavu e-mailom
1. **Build → Authentication → Get started → Sign-in method → Email/Password → Enable → Save.**
2. **Authentication → Settings → Authorized domains → Add domain:** `vujoviclidija24037.github.io`.
   `localhost` je već na listi.

## 4. Napravi bazu (Cloud Firestore) i postavi pravila
1. **Build → Firestore Database → Create database** → lokacija `eur3 (europe-west)` → **Start in production mode** → Create.
2. Tab **Rules** → obriši sve → zalijepi cijeli sadržaj fajla **`firestore.rules`** → **Publish**.

## 5. Push notifikacije (podsjetnik i kad je aplikacija zatvorena)
1. ⚙️ **Project settings → Cloud Messaging → Web configuration → Web Push certificates → Generate key pair.**
2. Kopiraj ključ (dugi niz) u `firebase-config.js` kao `vapidKey`.
3. ⚙️ **Project settings → Service accounts → Generate new private key** → preuzme se JSON fajl.
   ⚠️ **Ovo je TAJNI ključ. Ne stavljaj ga u repozitorijum i ne šalji ga nikome.**
4. Na GitHub-u: repozitorijum → **Settings → Secrets and variables → Actions → New repository secret**
   - Name: `FIREBASE_SERVICE_ACCOUNT`
   - Secret: zalijepi **cijeli sadržaj** JSON fajla → **Add secret**.
5. Provjeri da postoji fajl `.github/workflows/podsjetnici.yml`. Ako se folder `.github` nije prenio prevlačenjem (skriveni folder na Mac-u): **Add file → Create new file** → naziv `.github/workflows/podsjetnici.yml` → zalijepi sadržaj iz ZIP-a → Commit.
6. Test: **Actions → FoodLoop podsjetnici → Run workflow.** U logu piše npr. `Korisnika sa push-om: 1 · poslatih poruka: 1`.
   Nakon toga se isto pokreće samo, svaki dan u 08:17 po crnogorskom vremenu.

## 6. Postavi izmijenjen `firebase-config.js` na GitHub
Repozitorijum → klik na `firebase-config.js` → ✏️ (Edit) → zalijepi popunjen sadržaj → **Commit changes**. GitHub Pages se osvježi za 1–2 minuta.

## 7. Provjera (5 minuta, dva uređaja)
1. Otvori demo: https://vujoviclidija24037.github.io/SavremeneTehnologije/ → **Prijava → Registruj se**.
2. Tab **Skeniraj QR → Provjeri dostupnost**: red *Firebase* mora pisati „prijavljen/a“.
3. Na telefonu se prijavi istim nalogom: ostava je ista. Dodaj namirnicu na telefonu i ona se za par sekundi pojavi na računaru.
4. Lidija napravi svoj nalog. Ti u tabu **Ostava** klikni **☁️ Uključi zajedničku ostavu u oblaku → Pozovi cimera QR kodom**, a ona skenira kod.
5. **Razmjena:** objavi višak. Drugi nalog ga vidi sa oznakom **☁️ uživo** i može da ga preuzme.
6. **Pregled → Uključi notifikacije** (dozvoli). Zatim pokreni workflow iz koraka 5.6. Notifikacija stiže i kad je kartica zatvorena.
   Na iPhone-u push radi samo ako je aplikacija dodata na početni ekran (Share → Add to Home Screen).

## Česte greške
| Poruka | Rješenje |
|---|---|
| „Ova adresa nije dozvoljena u Firebase-u“ | Korak 3.2: dodaj domen |
| „U Firebase-u nije uključena prijava e-mailom“ | Korak 3.1 |
| `Missing or insufficient permissions` | Pravila nisu objavljena (korak 4.2) |
| Push status se ne mijenja | `vapidKey` nije upisan, ili notifikacije nisu dozvoljene u pregledaču |
| Workflow: „Nedostaje FIREBASE_SERVICE_ACCOUNT“ | Korak 5.4: tačan naziv tajne |
