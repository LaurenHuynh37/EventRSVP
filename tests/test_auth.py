import auth
from fake_repository import FakeRepository


def makeRepo():
    repo = FakeRepository()
    repo.addProfile("alice", "alice@example.com")
    return repo


# ---------- parseBearerToken ----------


def test_parse_bearer_token_returns_the_token():
    assert auth.parseBearerToken("Bearer abc123") == "abc123"


def test_parse_bearer_token_scheme_is_case_insensitive():
    assert auth.parseBearerToken("bearer abc123") == "abc123"


def test_parse_bearer_token_returns_none_for_a_missing_header():
    assert auth.parseBearerToken(None) is None
    assert auth.parseBearerToken("") is None


def test_parse_bearer_token_returns_none_for_a_non_bearer_scheme():
    assert auth.parseBearerToken("Basic abc123") is None


def test_parse_bearer_token_returns_none_for_a_malformed_header():
    assert auth.parseBearerToken("Bearer") is None
    assert auth.parseBearerToken("Bearer a b") is None


# ---------- resolveActor ----------


def test_resolve_actor_returns_the_profile_for_a_valid_token():
    assert auth.resolveActor("token-alice", makeRepo()) == {"id": "alice", "email": "alice@example.com"}


def test_resolve_actor_returns_none_for_an_unknown_token():
    assert auth.resolveActor("token-nobody", makeRepo()) is None


def test_resolve_actor_returns_none_when_a_valid_token_has_no_profile():
    # Refusing is safer than inventing an identity for someone the database doesn't know.
    repo = makeRepo()
    repo.tokens["token-ghost"] = "ghost"
    assert auth.resolveActor("token-ghost", repo) is None
