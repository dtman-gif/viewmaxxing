"""Account credential generation per batch recipe."""
from __future__ import annotations
import random
import string

ADJECTIVES = [
    "Clever", "Silent", "Brave", "Lucky", "Fierce", "Curious", "Calm", "Wild",
    "Sharp", "Lazy", "Cosmic", "Loyal", "Witty", "Frosty", "Mellow", "Sunny",
    "Moody", "Crisp", "Vivid", "Quiet", "Wise", "Gentle", "Eager", "Fancy",
    "Bold", "Hidden", "Lone", "Misty", "Ancient", "Royal",
]
NOUNS = [
    "Fox", "Wolf", "Owl", "Bear", "Hawk", "Lynx", "Falcon", "Otter", "Raven",
    "Tiger", "Panther", "Eagle", "Coyote", "Jackal", "Heron", "Sparrow", "Crane",
    "Stag", "Pike", "Trout", "Cobra", "Viper", "Mantis", "Hornet", "Wasp",
]
GAMER_PREFIXES = ["xX", "x", "iX", "Sn", "Mr", "Lil", "Dr", "Mc", ""]
GAMER_SUFFIXES = ["Xx", "x", "_TTV", "_yt", "_ig", ""]
GAMER_CORES = [
    "Sniper", "Reaper", "Phantom", "Ghost", "Shadow", "Frost", "Blaze", "Storm",
    "Vortex", "Pulse", "Echo", "Rogue", "Nova", "Apex", "Drift", "Volt",
]
FIRST_NAMES = [
    "mike", "alex", "sam", "chris", "jordan", "taylor", "morgan", "casey",
    "jamie", "drew", "blake", "kai", "ryan", "owen", "noah", "ethan",
    "liam", "lucas", "max", "leo", "zane", "finn", "mason", "ari",
]
WORD_PAIRS = [
    ("night", "owl"), ("coffee", "drip"), ("rainy", "day"), ("warm", "soup"),
    ("late", "shift"), ("blue", "moon"), ("early", "bird"), ("paper", "moon"),
    ("quiet", "river"), ("misty", "ridge"), ("salt", "lake"), ("foggy", "hill"),
]


def gen_username(naming_pattern: str) -> str:
    """Match Twitch's rules: 4-25 chars, [a-zA-Z0-9_], cannot start with _."""
    if naming_pattern == "adj_noun_3digit":
        return f"{random.choice(ADJECTIVES)}{random.choice(NOUNS)}{random.randint(100, 999)}"
    if naming_pattern == "gamer_tag":
        prefix = random.choice(GAMER_PREFIXES)
        core = random.choice(GAMER_CORES)
        suffix = random.choice(GAMER_SUFFIXES)
        result = f"{prefix}{core}{suffix}"
        if len(result) < 4:
            result = result + str(random.randint(10, 99))
        return result
    if naming_pattern == "first_name_ish":
        first = random.choice(FIRST_NAMES)
        last_init = random.choice(string.ascii_lowercase)
        digits = random.randint(10, 99)
        return f"{first}_{last_init}{digits}"
    if naming_pattern == "lowercase_words":
        a, b = random.choice(WORD_PAIRS)
        return f"{a}{b}{random.randint(2, 9)}"
    raise ValueError(f"unknown naming_pattern: {naming_pattern}")


def gen_email(username: str, email_pattern: str, domain: str) -> str:
    """Generate an email alias matching the batch's pattern, using a catchall domain."""
    base = username.lower().replace("_", "")
    # Insert a separator depending on pattern (catchall accepts any local-part)
    if email_pattern == "first.last":
        # split somewhere
        mid = len(base) // 2
        local = f"{base[:mid]}.{base[mid:]}"
    elif email_pattern == "firstlast":
        local = base
    elif email_pattern == "first_last":
        mid = len(base) // 2
        local = f"{base[:mid]}_{base[mid:]}"
    elif email_pattern == "first.last.year":
        mid = len(base) // 2
        year = random.randint(1990, 2005)
        local = f"{base[:mid]}.{base[mid:]}.{year}"
    else:
        local = base
    return f"{local}@{domain}"


def gen_password(length: int = 16) -> str:
    """Cryptographically random password matching Twitch's rules."""
    alphabet = string.ascii_letters + string.digits + "!@#$%^&*"
    return "".join(random.SystemRandom().choices(alphabet, k=length))


def gen_birthday() -> tuple[int, int, int]:
    """Return (year, month, day) for an age between 19 and 38."""
    rng = random.SystemRandom()
    year = rng.randint(1987, 2006)
    month = rng.randint(1, 12)
    # Safe day range to avoid month-end edge cases
    day = rng.randint(1, 28)
    return year, month, day
