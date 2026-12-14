"""Keeps private files in a SharePoint document library, through Microsoft Graph."""
import threading
import time
from io import BytesIO
from urllib.parse import quote, urlsplit

import requests
from django.conf import settings
from django.core.files.base import File
from django.core.files.storage import Storage
from django.utils.deconstruct import deconstructible

GRAPH = "https://graph.microsoft.com/v1.0"
TIMEOUT = 30


class SharePointError(Exception):
    pass


class _Token:
    """One app token for the whole process, renewed shortly before it expires."""

    def __init__(self):
        self.value, self.expires, self.lock = "", 0, threading.Lock()

    def get(self):
        with self.lock:
            if time.monotonic() > self.expires:
                response = requests.post(
                    f"https://login.microsoftonline.com/{settings.SHAREPOINT_TENANT_ID}/oauth2/v2.0/token",
                    data={
                        "grant_type": "client_credentials",
                        "client_id": settings.SHAREPOINT_CLIENT_ID,
                        "client_secret": settings.SHAREPOINT_CLIENT_SECRET,
                        "scope": "https://graph.microsoft.com/.default",
                    },
                    timeout=TIMEOUT,
                )
                if not response.ok:
                    raise SharePointError(f"SharePoint sign-in failed ({response.status_code}).")
                data = response.json()
                self.value = data["access_token"]
                self.expires = time.monotonic() + data["expires_in"] - 300
            return self.value


token = _Token()


@deconstructible
class SharePointStorage(Storage):
    def __init__(self, library):
        self.library = library
        self._drive = None

    def _request(self, method, url, missing_ok=False, **kwargs):
        response = requests.request(
            method, url, headers={"Authorization": f"Bearer {token.get()}", **kwargs.pop("headers", {})},
            timeout=TIMEOUT, **kwargs,
        )
        if response.status_code == 404 and missing_ok:
            return None
        if not response.ok:
            raise SharePointError(f"SharePoint answered {response.status_code} to {method}.")
        return response

    @property
    def drive(self):
        if not self._drive:
            site = urlsplit(settings.SHAREPOINT_SITE_URL)
            path = site.path.rstrip("/")
            address = f"{GRAPH}/sites/{site.netloc}:{quote(path)}" if path else f"{GRAPH}/sites/{site.netloc}"
            site_id = self._request("GET", address).json()["id"]
            drives = self._request("GET", f"{GRAPH}/sites/{site_id}/drives").json()["value"]
            found = next((d["id"] for d in drives if d["name"] == self.library), None)
            if not found:
                raise SharePointError(f"The SharePoint site has no library named {self.library}.")
            self._drive = found
        return self._drive

    def _item(self, name, suffix=""):
        return f"{GRAPH}/drives/{self.drive}/root:/{quote(name)}{suffix}"

    def _save(self, name, content):
        content.seek(0)
        self._request(
            "PUT", self._item(name, ":/content"), data=content.read(),
            headers={"Content-Type": "application/octet-stream"},
        )
        return name

    def _open(self, name, mode="rb"):
        response = self._request("GET", self._item(name, ":/content"), missing_ok=True)
        if response is None:
            raise FileNotFoundError(name)
        return File(BytesIO(response.content), name=name)

    def exists(self, name):
        return self._request("GET", self._item(name), missing_ok=True) is not None

    def delete(self, name):
        self._request("DELETE", self._item(name), missing_ok=True)

    def size(self, name):
        return self._request("GET", self._item(name)).json()["size"]

    def web_url(self, name):
        """Where staff with SharePoint access can see the file. The portal never sends donors there."""
        return self._request("GET", self._item(name)).json()["webUrl"]


def web_url(file):
    """A stored file's SharePoint address, or nothing if it is kept elsewhere."""
    return file.storage.web_url(file.name) if file and hasattr(file.storage, "web_url") else ""
