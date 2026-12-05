"""Sign-in: the browser signs in with Google through Firebase and sends the resulting ID token with each
request (`Authorization: Bearer <token>`). The token is a JWT signed by Google; we check it ourselves:

  1. the signature, against Google's public keys (fetched over HTTPS, cached as long as Google says),
  2. that it was issued for our Firebase project (aud) by Firebase (iss),
  3. that it has not expired (exp).

No Firebase secret or service-account key is needed: public keys and the project ID are enough.
"""
import json
import re
import threading
import time
import urllib.request

import jwt
from cryptography.x509 import load_pem_x509_certificate
from fastapi import Depends, HTTPException, Request
from pydantic import BaseModel

from app.settings import Settings, get_settings

CERTS_URL = "https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com"
_keys: dict = {"by_kid": {}, "expires": 0.0}
_lock = threading.Lock()


class User(BaseModel):
    uid: str
    email: str | None = None
    name: str | None = None
    is_admin: bool = False


def signing_keys() -> dict:
    """Google's current public keys by key id; refreshed when the Cache-Control max-age runs out."""
    with _lock:
        if _keys["by_kid"] and time.time() < _keys["expires"]:
            return _keys["by_kid"]
        with urllib.request.urlopen(CERTS_URL, timeout=10) as resp:
            certs = json.loads(resp.read())
            max_age = re.search(r"max-age=(\d+)", resp.headers.get("Cache-Control", ""))
        _keys["by_kid"] = {kid: load_pem_x509_certificate(pem.encode()).public_key() for kid, pem in certs.items()}
        _keys["expires"] = time.time() + (int(max_age.group(1)) if max_age else 3600)
        return _keys["by_kid"]


def verify_token(token: str, settings: Settings) -> User:
    project = settings.firebase_project_id
    key = signing_keys().get(jwt.get_unverified_header(token).get("kid"))
    if key is None:
        raise jwt.InvalidTokenError("unknown signing key")
    claims = jwt.decode(token, key, algorithms=["RS256"], audience=project,
                        issuer=f"https://securetoken.google.com/{project}",
                        options={"require": ["exp", "iat", "sub", "aud", "iss"]}, leeway=30)
    email = claims.get("email") if claims.get("email_verified") else None  # only a verified email grants admin
    return User(uid=claims["sub"], email=email, name=claims.get("name"),
                is_admin=bool(email) and email.lower() in settings.admin_email_set())


def current_user(request: Request, settings: Settings = Depends(get_settings)) -> User:
    if not settings.firebase_project_id:
        raise HTTPException(503, "Sign-in is not configured on this server.")
    header = request.headers.get("Authorization", "")
    if not header.startswith("Bearer "):
        raise HTTPException(401, "Please sign in first.", headers={"WWW-Authenticate": "Bearer"})
    try:
        return verify_token(header.removeprefix("Bearer ").strip(), settings)
    except jwt.ExpiredSignatureError:
        raise HTTPException(401, "Your sign-in has expired; please sign in again.") from None
    except jwt.PyJWTError:
        raise HTTPException(401, "Your sign-in could not be verified; please sign in again.") from None


def admin_user(user: User = Depends(current_user)) -> User:
    if not user.is_admin:
        raise HTTPException(403, "Only the site's admins can see this.")
    return user
