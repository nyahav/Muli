"""Client for the official portal that gov.il links to for Yochananof.

Source: https://www.gov.il/he/pages/cpfta_prices_regulations
The user name is public and the password is empty, as published there.
"""

import gzip
import re
from dataclasses import dataclass

import requests

BASE = "https://url.publishedprices.co.il"
FILE_NAME = re.compile(
    r"^(?P<kind>PriceFull|PromoFull|Price|Promo)(?P<chain>\d+)-\d+-(?P<store>\d+)-(?P<stamp>\d{8}-\d{6})\.gz$"
)


@dataclass(frozen=True)
class PriceFile:
    name: str
    kind: str
    chain: str
    store: str
    stamp: str


def parse_name(name: str) -> PriceFile | None:
    m = FILE_NAME.match(name)
    return PriceFile(name, m["kind"], m["chain"], m["store"], m["stamp"]) if m else None


def _csrf(html: str) -> str:
    m = re.search(r'name="csrftoken"\s+content="([^"]+)"', html)
    if not m:
        raise RuntimeError("Portal page changed: no csrf token found")
    return m[1]


class Portal:
    def __init__(self, username: str):
        self.http = requests.Session()
        login = self._get("/login").text
        r = self.http.post(
            f"{BASE}/login/user",
            data={"username": username, "password": "", "Submit": "Sign in", "csrftoken": _csrf(login)},
            timeout=30,
        )
        r.raise_for_status()
        if "/login" in r.url:
            raise RuntimeError("Portal rejected the public login. Check the gov.il page for changes")
        self.csrf = _csrf(self._get("/file").text)

    def _get(self, path: str) -> requests.Response:
        r = self.http.get(BASE + path, timeout=120)
        r.raise_for_status()
        return r

    def names(self) -> list[str]:
        r = self.http.post(
            f"{BASE}/file/json/dir",
            data={"sEcho": 1, "iColumns": 5, "iDisplayStart": 0, "iDisplayLength": 100000,
                  "sSearch": "", "cd": "/", "csrftoken": self.csrf},
            timeout=60,
        )
        r.raise_for_status()
        return [row["fname"] for row in r.json()["aaData"]]

    def download(self, name: str) -> bytes:
        body = self._get(f"/file/d/{name}").content
        return gzip.decompress(body) if body[:2] == b"\x1f\x8b" else body
