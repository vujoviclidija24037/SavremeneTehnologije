#!/usr/bin/env python3
"""FoodLoop lokalni server.

Pokretanje:  python server.py        (zatim otvori http://localhost:8000)

1) Servira statičke fajlove aplikacije (kao `python -m http.server`).
2) /api/proxy?url=…  -> prosljeđuje zahtjeve javnim bazama (Open Food Facts, Open Prices,
   TheMealDB, Our World in Data) kad ih pregledač ne može pozvati direktno (CORS).
3) /api/racun?iic=..&tin=..&crtd=..  -> proxy ka servisu Poreske uprave Crne Gore
   za provjeru fiskalnog računa i vraća stavke računa u jednostavnom JSON formatu.
   Proxy je potreban jer pregledač (CORS) ne dozvoljava direktan poziv tog servisa.
4) /api/foodloop/proizvod (GET ?code= / POST JSON) i /api/foodloop/proizvodi?q=
   -> FoodLoop baza proizvoda kojih nema u Open Food Facts bazi (data/foodloop-proizvodi.json).
5) /api/status -> provjera da je lokalni server pokrenut.

Napomena: servis za provjeru računa nije zvanično dokumentovan javni API;
format odgovora se može promijeniti. Aplikacija tada prelazi na ručni unos stavki.
Samo standardna Python biblioteka - nije potrebna instalacija paketa.
"""
import datetime
import http.server
import json
import os
import re
import socketserver
import sys
import threading
import urllib.error
import urllib.parse
import urllib.request

PORT = next((int(a) for a in sys.argv[1:] if a.isdigit()), 8000)
BASE_DIR = os.path.dirname(os.path.abspath(__file__))
FL_DB = os.path.join(BASE_DIR, "data", "foodloop-proizvodi.json")  # FoodLoop baza: proizvodi kojih nema u OFF
FL_LOCK = threading.Lock()


def fl_load():
    try:
        with open(FL_DB, encoding="utf-8") as f:
            d = json.load(f)
        return d.get("proizvodi", []) if isinstance(d, dict) else []
    except (FileNotFoundError, json.JSONDecodeError):
        return []


def fl_save(items):
    os.makedirs(os.path.dirname(FL_DB), exist_ok=True)
    tmp = FL_DB + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump({"opis": "FoodLoop baza proizvoda kojih nema u Open Food Facts bazi", "proizvodi": items},
                  f, ensure_ascii=False, indent=1)
    os.replace(tmp, FL_DB)  # atomski upis: fajl nikad nije polu-zapisan
VERIFY_URL = "https://mapr.tax.gov.me/ic/api/verifyInvoice"

# Javne baze koje aplikacija koristi uživo. Proxy prosljeđuje SAMO ove domene (nije otvoren proxy).
PUBLIC_HOSTS = {
    "world.openfoodfacts.org",   # Open Food Facts — proizvodi
    "prices.openfoodfacts.org",  # Open Prices — cijene
    "www.themealdb.com",         # TheMealDB — recepti
    "ourworldindata.org",        # Our World in Data — CO2 faktori
}
USER_AGENT = "FoodLoopStudentProject/1.0 (UDG, educational prototype)"


def first(d, *keys, default=None):
    """Vrati prvu postojeću vrijednost iz rječnika (servis ne mora koristiti ista imena polja)."""
    for k in keys:
        if isinstance(d, dict) and d.get(k) not in (None, ""):
            return d[k]
    return default


def normalize(raw):
    """Pretvori odgovor Poreske uprave u {seller, date, total, items:[{name, quantity, unit, price}]}."""
    items = []
    for it in first(raw, "items", "invoiceItems", default=[]) or []:
        name = first(it, "name", "itemName", "nameOfItem")
        if not name:
            continue
        items.append({
            "name": str(name).strip(),
            "quantity": first(it, "quantity", "qty", default=1),
            "unit": first(it, "unit", "unitOfMeasure", default="kom"),
            "price": first(it, "priceAfterVat", "priceAfterVAT", "totalPrice", "price", "unitPriceAfterVat", default=0),
        })
    seller = first(raw, "seller", default={})
    return {
        "seller": first(seller, "name", default="") if isinstance(seller, dict) else str(seller),
        "date": first(raw, "dateTimeCreated", "issueDateTime", default=""),
        "total": first(raw, "totalPrice", "totPrice", default=None),
        "items": items,
    }


class Handler(http.server.SimpleHTTPRequestHandler):
    # Ispravni MIME tipovi (na Windows-u registry ponekad vraća pogrešan tip za .js)
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map,
                      ".js": "application/javascript", ".mjs": "application/javascript",
                      ".json": "application/json", ".html": "text/html; charset=utf-8",
                      ".css": "text/css", ".svg": "image/svg+xml", ".webmanifest": "application/manifest+json"}
    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def do_GET(self):
        url = urllib.parse.urlparse(self.path)
        if url.path == "/api/racun":
            return self.racun(urllib.parse.parse_qs(url.query))
        if url.path == "/api/proxy":
            return self.proxy((urllib.parse.parse_qs(url.query).get("url") or [""])[0])
        if url.path == "/api/status":
            return self.send_json(200, {"ok": True, "server": "FoodLoop server.py", "foodloop_baza": len(fl_load())})
        if url.path == "/api/foodloop/proizvod":
            code = (urllib.parse.parse_qs(url.query).get("code") or [""])[0].strip()
            p = next((x for x in fl_load() if x.get("barcode") == code), None)
            return self.send_json(200, p) if p else self.send_json(404, {"error": "Proizvod nije u FoodLoop bazi."})
        if url.path == "/api/foodloop/proizvodi":
            q = (urllib.parse.parse_qs(url.query).get("q") or [""])[0].strip().lower()
            items = [x for x in fl_load() if not q or q in (x.get("name", "") + " " + x.get("brand", "")).lower()]
            return self.send_json(200, {"count": len(items), "proizvodi": items[:50]})
        return super().do_GET()

    def do_POST(self):
        url = urllib.parse.urlparse(self.path)
        if url.path != "/api/foodloop/proizvod":
            return self.send_json(404, {"error": "Nepoznata adresa."})
        try:
            n = int(self.headers.get("Content-Length") or 0)
            if n > 20000:
                return self.send_json(413, {"error": "Zahtjev je prevelik."})
            body = json.loads(self.rfile.read(n).decode("utf-8") or "{}")
        except (ValueError, json.JSONDecodeError):
            return self.send_json(400, {"error": "Neispravan JSON."})
        clean = lambda k, m=120: str(body.get(k) or "").strip()[:m]
        code, name = clean("barcode", 14), clean("name")
        if not re.fullmatch(r"\d{8,14}", code):
            return self.send_json(400, {"error": "Bar-kod mora imati 8–14 cifara."})
        if len(name) < 2:
            return self.send_json(400, {"error": "Naziv proizvoda je obavezan."})
        item = {"barcode": code, "name": name, "brand": clean("brand"), "quantity": clean("quantity", 40),
                "cat": clean("cat", 30), "country": clean("country", 40), "source": "FoodLoop baza",
                "updated": datetime.date.today().isoformat()}
        with FL_LOCK:
            items = [x for x in fl_load() if x.get("barcode") != code]
            items.append(item)
            fl_save(items)
        return self.send_json(201, item)

    def send_json(self, code, obj):
        body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def proxy(self, target):
        """Prosljeđuje GET zahtjev javnoj bazi kad pregledač ne može direktno (CORS / mreža)."""
        u = urllib.parse.urlparse(target)
        if u.scheme != "https" or u.hostname not in PUBLIC_HOSTS:
            return self.send_json(403, {"error": "Dozvoljene su samo javne baze FoodLoop-a."})
        req = urllib.request.Request(target, headers={"User-Agent": USER_AGENT, "Accept": "application/json, text/csv"})
        try:
            with urllib.request.urlopen(req, timeout=20) as r:
                body, ctype, code = r.read(), r.headers.get("Content-Type", "application/json"), r.status
        except urllib.error.HTTPError as e:
            body, ctype, code = e.read(), e.headers.get("Content-Type", "application/json"), e.code
        except Exception as e:
            return self.send_json(502, {"error": f"Javna baza nije dostupna ({e.__class__.__name__})"})
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def racun(self, q):
        g = lambda k: (q.get(k) or [""])[0].strip()
        iic, tin = g("iic"), g("tin")
        crtd = g("crtd").replace(" ", "+")  # '+' u vremenskoj zoni se u URL-u često pretvori u razmak
        if not (iic and tin and crtd):
            return self.send_json(400, {"error": "Nedostaju iic, tin ili crtd iz QR koda."})
        if iic.upper().startswith("DEMO"):
            return self.send_json(400, {"error": "DEMO račun nema stavke na servisu."})
        data = urllib.parse.urlencode({"iic": iic, "tin": tin, "dateTimeCreated": crtd}).encode()
        req = urllib.request.Request(VERIFY_URL, data=data, method="POST", headers={
            "Content-Type": "application/x-www-form-urlencoded",
            "Accept": "application/json",
            "User-Agent": "FoodLoop-student-prototype/1.0",
        })
        try:
            with urllib.request.urlopen(req, timeout=15) as r:
                raw = json.loads(r.read().decode("utf-8"))
        except urllib.error.HTTPError as e:
            return self.send_json(502, {"error": f"Servis Poreske uprave je vratio HTTP {e.code}"})
        except Exception as e:  # mreža, timeout, neočekivan format
            return self.send_json(502, {"error": f"Servis Poreske uprave nije dostupan ({e.__class__.__name__})"})
        result = normalize(raw)
        if not result["items"]:
            result["error"] = "Račun je pronađen, ali bez čitljivih stavki."
            return self.send_json(404, result)
        return self.send_json(200, result)


if __name__ == "__main__":
    socketserver.TCPServer.allow_reuse_address = True
    with socketserver.ThreadingTCPServer(("127.0.0.1", PORT), Handler) as httpd:
        print(f"FoodLoop radi na http://localhost:{PORT}  (Ctrl+C za kraj)")
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            pass
