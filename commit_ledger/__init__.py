"""
commit-ledger: turn your Bitbucket commit history into a verifiable work profile.

Everything runs on your own computer. The only network calls are:
  * your code hosts' APIs – Bitbucket, GitHub (read-only, with your own tokens)
  * OpenTimestamps calendar servers, which receive ONE 32-byte hash (step 5)
"""

__version__ = "4.0.0"
