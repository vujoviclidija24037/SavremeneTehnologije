#!/usr/bin/env python3
"""FoodLoop — slanje dnevnih push podsjetnika "troši prvo" (Firebase Cloud Messaging).

Pokreće ga GitHub Actions (.github/workflows/podsjetnici.yml) svako jutro, pa podsjetnik
stiže i kad je aplikacija zatvorena. Može se pokrenuti i ručno:

    pip install -r tools/requirements.txt
    FIREBASE_SERVICE_ACCOUNT="$(cat kljuc.json)" python tools/posalji_podsjetnike.py --proba

Šta radi:
 1. čita sve korisnike (users/{uid}) koji imaju bar jedan push token;
 2. uzima njihovu ostavu (ili zajedničku ostavu iz households/{kod}, ako su članovi);
 3. bira namirnice kojima rok ističe danas, sjutra ili prekosjutra (0–2 dana, po vremenskoj zoni korisnika);
 4. šalje jednu poruku po korisniku na sve njegove uređaje;
 5. briše tokene koji više ne važe (odjavljen pregledač, obrisana aplikacija).
Opcija --proba ispisuje šta bi bilo poslato, bez slanja. U izlazu nema imena ni e-mailova, samo brojevi.
"""
import datetime
import json
import os
import sys
from zoneinfo import ZoneInfo

DANA = 2  # isti prag kao podsjetnici u aplikaciji (rok ≤ 2 dana)


def rok_za(inv, danas):
    """Vrati [(dana_do_roka, naziv)] za namirnice kojima rok ističe za 0..DANA dana, sortirano po roku."""
    out = []
    for x in inv or []:
        try:
            d = (datetime.date.fromisoformat(str(x.get("expiry", ""))[:10]) - danas).days
        except ValueError:
            continue
        if 0 <= d <= DANA:
            out.append((d, str(x.get("name", "")).strip() or "namirnica"))
    return sorted(out)


def poruka(soon, lang):
    """Naslov i tekst poruke na jeziku korisnika."""
    en = lang == "en"
    def kada(d):
        if en:
            return "today" if d == 0 else "tomorrow" if d == 1 else f"in {d} days"
        return "danas" if d == 0 else "sjutra" if d == 1 else f"za {d} dana"
    prvi = ", ".join(f"{n} ({kada(d)})" for d, n in soon[:3])
    ostalo = len(soon) - 3
    if en:
        title = "FoodLoop · use first"
        body = f"Expiring soon: {prvi}" + (f" and {ostalo} more" if ostalo > 0 else "") + ". Open recipes for ideas."
    else:
        title = "FoodLoop · troši prvo"
        body = f"Uskoro ističe: {prvi}" + (f" i još {ostalo}" if ostalo > 0 else "") + ". Otvori recepte za ideje."
    return title, body


def main(proba=False):
    import firebase_admin
    from firebase_admin import credentials, firestore, messaging

    raw = os.environ.get("FIREBASE_SERVICE_ACCOUNT", "").strip()
    if not raw:
        sys.exit("Nedostaje FIREBASE_SERVICE_ACCOUNT (JSON ključ servisnog naloga). Vidi UPUTSTVO_FIREBASE.md.")
    firebase_admin.initialize_app(credentials.Certificate(json.loads(raw)))
    db = firestore.client()

    korisnika = poslato = neispravnih = 0
    for doc in db.collection("users").stream():
        d = doc.to_dict() or {}
        tokens = [t for t in (d.get("tokens") or []) if isinstance(t, str) and t]
        if not tokens:
            continue
        korisnika += 1
        state = d.get("state") or {}
        inv = state.get("inv") or []
        hh = state.get("hh") or {}
        if hh.get("cloud") and hh.get("code"):
            h = db.collection("households").document(hh["code"]).get()
            if h.exists and doc.id in ((h.to_dict() or {}).get("members") or []):
                inv = (h.to_dict() or {}).get("inv") or inv
        try:
            danas = datetime.datetime.now(ZoneInfo(d.get("tz") or "Europe/Podgorica")).date()
        except Exception:
            danas = datetime.datetime.now(ZoneInfo("Europe/Podgorica")).date()
        soon = rok_za(inv, danas)
        if not soon:
            continue
        title, body = poruka(soon, d.get("lang", "sr"))
        if proba:
            print(f"[proba] korisnik #{korisnika}: {len(soon)} namirnica, {len(tokens)} uređaj(a) → {title}: {body}")
            continue
        msg = messaging.MulticastMessage(
            tokens=tokens,
            # samo "data": poruku prikazuje sw.js (onBackgroundMessage), pa klik otvara tab Recepti
            data={"title": title, "body": body, "url": "./#recipes", "tag": "foodloop-" + danas.isoformat()},
            webpush=messaging.WebpushConfig(headers={"TTL": "43200", "Urgency": "normal"}),
        )
        res = messaging.send_each_for_multicast(msg)
        poslato += res.success_count
        losi = [tokens[i] for i, r in enumerate(res.responses)
                if not r.success and isinstance(r.exception, (messaging.UnregisteredError, messaging.SenderIdMismatchError))]
        if losi:
            neispravnih += len(losi)
            doc.reference.update({"tokens": firestore.ArrayRemove(losi)})
    print(f"Korisnika sa push-om: {korisnika} · poslatih poruka: {poslato} · uklonjenih neispravnih tokena: {neispravnih}")


if __name__ == "__main__":
    main(proba="--proba" in sys.argv)
