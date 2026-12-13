"""
providers – one module per code host. To add one (e.g. GitLab):

  1. create providers/gitlab.py with a class that subclasses base.Provider
     and implements its four calls (see base.py for the shapes they return)
  2. add it to PROVIDERS below

That's all: the web form, collection, seal, analysis and export pick it up.
"""

from .bitbucket import BitbucketProvider
from .github import GitHubProvider

PROVIDERS = {p.name: p for p in (BitbucketProvider, GitHubProvider)}


def provider_class(name):
    try:
        return PROVIDERS[name]
    except KeyError:
        raise ValueError("Unknown provider %r (known: %s)" % (name, ", ".join(PROVIDERS)))


def schemas():
    """Every provider's form description, for the web page."""
    return [p.schema() for p in PROVIDERS.values()]
