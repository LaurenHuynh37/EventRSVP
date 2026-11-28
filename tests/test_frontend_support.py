"""What the web front end needs from the server besides the API itself:
the public Supabase config it logs in with, and the built pages."""

import base64
import json

import pytest

import app as flaskApp
from fake_repository import FakeRepository

SERVICE_SECRET = "SERVICE-SECRET-VALUE-must-never-reach-a-browser"


def fakeJwt(role):
    """A Supabase-style JWT with the given role (signature is junk; only the payload is read)."""

    def part(data):
        return base64.urlsafe_b64encode(json.dumps(data).encode()).rstrip(b"=").decode()

    return f"{part({'alg': 'HS256'})}.{part({'role': role})}.signature"


@pytest.fixture
def client(monkeypatch):
    # The real function reads the repo-root .env; tests set the environment themselves.
    monkeypatch.setattr(flaskApp, "load_dotenv", lambda: None)
    monkeypatch.setattr(flaskApp, "getRepo", lambda: FakeRepository())
    flaskApp.app.config["TESTING"] = True
    return flaskApp.app.test_client()


@pytest.fixture
def configuredEnv(monkeypatch):
    monkeypatch.setenv("Supabase_URL", "https://example-project.supabase.co")
    monkeypatch.setenv("Supabase_Anon_Key", fakeJwt("anon"))
    monkeypatch.setenv("Supabase_Service_Key", SERVICE_SECRET)


# ---------- GET /api/config ----------


def test_config_gives_the_browser_the_url_and_anon_key(client, configuredEnv):
    response = client.get("/api/config")
    assert response.status_code == 200
    body = response.get_json()
    assert body["supabaseUrl"] == "https://example-project.supabase.co"
    assert body["supabaseAnonKey"].count(".") == 2
    assert set(body) == {"supabaseUrl", "supabaseAnonKey"}


def test_config_never_contains_the_service_key(client, configuredEnv):
    response = client.get("/api/config")
    assert SERVICE_SECRET not in response.get_data(as_text=True)


def test_config_needs_no_login(client, configuredEnv):
    # The browser needs this BEFORE anyone can log in.
    assert client.get("/api/config").status_code == 200


def test_config_accepts_a_new_style_publishable_key(client, configuredEnv, monkeypatch):
    monkeypatch.setenv("Supabase_Anon_Key", "sb_publishable_abc123")
    assert client.get("/api/config").get_json()["supabaseAnonKey"] == "sb_publishable_abc123"


@pytest.mark.parametrize("wrongKey", [fakeJwt("service_role"), "sb_secret_abc123"])
def test_config_refuses_to_serve_a_service_key_mislabelled_as_the_anon_key(client, configuredEnv, monkeypatch, wrongKey):
    # If the wrong key were pasted into Supabase_Anon_Key, serving it would hand
    # every visitor full database access. Fail loudly instead.
    monkeypatch.setenv("Supabase_Anon_Key", wrongKey)
    response = client.get("/api/config")
    assert response.status_code == 500
    assert response.get_json()["error"]["code"] == "SERVER_MISCONFIGURED"
    assert wrongKey not in response.get_data(as_text=True)


@pytest.mark.parametrize("missing", ["Supabase_URL", "Supabase_Anon_Key"])
def test_config_reports_missing_settings_without_leaking_anything(client, configuredEnv, monkeypatch, missing):
    monkeypatch.delenv(missing)
    response = client.get("/api/config")
    assert response.status_code == 500
    assert response.get_json()["error"]["code"] == "SERVER_MISCONFIGURED"
    assert SERVICE_SECRET not in response.get_data(as_text=True)


# ---------- the built front end ----------


@pytest.fixture
def builtSite(tmp_path, monkeypatch):
    (tmp_path / "index.html").write_text("<html><body>the single page app</body></html>")
    (tmp_path / "assets").mkdir()
    (tmp_path / "assets" / "app.js").write_text("console.log('app')")
    monkeypatch.setattr(flaskApp.app, "static_folder", str(tmp_path))
    return tmp_path


def test_the_root_page_serves_the_app(client, builtSite):
    response = client.get("/")
    assert response.status_code == 200
    assert "the single page app" in response.get_data(as_text=True)


def test_a_page_url_serves_the_app_so_a_refresh_survives(client, builtSite):
    # /invite/<token> and /events/<id> are pages now, not API calls.
    for path in ("/invite/some-token", "/events/abc", "/events/new", "/login"):
        response = client.get(path)
        assert response.status_code == 200, path
        assert "the single page app" in response.get_data(as_text=True)


def test_built_assets_are_served_as_themselves(client, builtSite):
    response = client.get("/assets/app.js")
    assert response.status_code == 200
    assert "console.log" in response.get_data(as_text=True)
    response.close()


def test_an_unknown_api_path_is_a_json_404_not_the_app(client, builtSite):
    response = client.get("/api/no-such-thing")
    assert response.status_code == 404
    assert response.get_json()["error"]["code"] == "NOT_FOUND"


def test_the_wrong_method_on_an_api_path_is_a_json_405(client, builtSite):
    response = client.post("/api/config")
    assert response.status_code == 405
    assert response.get_json()["error"]["code"] == "METHOD_NOT_ALLOWED"


def test_only_page_requests_get_the_app_back(client, builtSite):
    # A POST to a page URL is refused (405: pages only answer GET), never
    # answered with a copy of the page.
    response = client.post("/invite/some-token")
    assert response.status_code == 405
    assert "the single page app" not in response.get_data(as_text=True)


def test_before_the_front_end_is_built_the_server_says_how(client, tmp_path, monkeypatch):
    monkeypatch.setattr(flaskApp.app, "static_folder", str(tmp_path))  # empty: nothing built
    response = client.get("/")
    assert response.status_code == 404
    assert "npm run build" in response.get_data(as_text=True)
