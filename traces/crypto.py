"""AES-256-GCM at-rest encryption for sensitive columns.

Per amendment #9: traces.db is high-risk. Key is NOT stored on machine in production
— it's prompted at supervisor startup (kept in memory only). For dev, VM_DB_KEY_DEV_ONLY
env var can hold the key (DO NOT use in production).

Key derivation: HKDF-SHA256 from a passphrase + a salt stored in supervisor_state.
"""
from __future__ import annotations
import os
import getpass
import base64
from typing import Optional
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.hkdf import HKDF
from cryptography.hazmat.primitives import hashes


_cached_key: Optional[bytes] = None
_INFO = b"viewmaxxing-aes-key-v1"


def _derive_key(passphrase: str, salt: bytes) -> bytes:
    hkdf = HKDF(algorithm=hashes.SHA256(), length=32, salt=salt, info=_INFO)
    return hkdf.derive(passphrase.encode("utf-8"))


def get_or_prompt_key(salt: bytes) -> bytes:
    """Returns the encryption key. Prompts user if not cached and no dev override."""
    global _cached_key
    if _cached_key is not None:
        return _cached_key

    dev_override = os.environ.get("VM_DB_KEY_DEV_ONLY")
    if dev_override:
        _cached_key = _derive_key(dev_override, salt)
        return _cached_key

    passphrase = getpass.getpass("viewmaxxing DB passphrase: ")
    if not passphrase:
        raise RuntimeError("empty passphrase")
    _cached_key = _derive_key(passphrase, salt)
    return _cached_key


def encrypt(plaintext: bytes, key: bytes) -> bytes:
    """AES-256-GCM. Output: 12-byte nonce || ciphertext || 16-byte tag."""
    nonce = os.urandom(12)
    aes = AESGCM(key)
    ct = aes.encrypt(nonce, plaintext, None)
    return nonce + ct


def decrypt(blob: bytes, key: bytes) -> bytes:
    nonce, ct = blob[:12], blob[12:]
    aes = AESGCM(key)
    return aes.decrypt(nonce, ct, None)


def encrypt_str(s: str, key: bytes) -> bytes:
    return encrypt(s.encode("utf-8"), key)


def decrypt_str(blob: bytes, key: bytes) -> str:
    return decrypt(blob, key).decode("utf-8")
