"""
identity.py – works out "who am I?" on each source once, and caches it in the
database (meta key "identity:<source id>"), so resumed runs don't spend an
API call on it.
"""

import json

from commit_ledger.core import log
from commit_ledger.core.config import ConfigError
from commit_ledger.core.http_client import HttpError


def resolve_identity(db, provider, emails, refresh=False):
    """
    Returns the provider's Identity dict ({"ids", "name", "login"}) plus
    "emails" (your commit emails from step 2).

    A 401 means bad credentials (fatal for this source). A 403 – the token
    can't read your profile – isn't fatal: we match by your emails only.
    """
    source = provider.source
    key = "identity:%s" % source.id
    cached = db.get_meta(key)
    identity = json.loads(cached) if cached and not refresh else None

    if identity is None:
        try:
            identity = provider.current_user()
            identity["ids"] = [i for i in identity.get("ids") or [] if i]
            db.set_meta(key, json.dumps(identity))
        except HttpError as e:
            if e.status == 401:
                raise ConfigError("%s rejected the token (401). Check the settings for this source in step 2."
                                  % source.label)
            if e.status != 403:
                raise
            log.warn("%s: couldn't read your profile (403). Matching commits by your emails only." % source.label)
            identity = {"ids": [], "name": None, "login": None}

    if not identity["ids"] and not emails:
        raise ConfigError("%s: can't tell which commits are yours – your profile couldn't be read and "
                          "\"Your commit emails\" is empty." % source.label)
    identity["emails"] = list(emails)
    return identity
