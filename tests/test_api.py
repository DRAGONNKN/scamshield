"""API behaviour: validation, security headers, rate limiting, AI fallback."""

from app import gemini, main
from app.schemas import Analysis
from tests.test_media import png  # noqa: E402

PNG = png(1080, 2400)


def fake_analysis(**_kwargs):
    return Analysis(risk_score=91, scam_type="digital_arrest", red_flags=["Fake police"], summary="Scam.")


def use_fake_ai(monkeypatch):
    async def fake(settings, text, media=None, media_type=None, live=False, client=None):
        fake.calls.append({"text": text, "media_type": media_type, "live": live})
        return fake_analysis()

    fake.calls = []
    monkeypatch.setattr(gemini, "analyze", fake)
    return fake


def test_health_reports_ai_status(client):
    response = client.get("/api/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok", "ai_enabled": True}


def test_security_headers_present(client):
    response = client.get("/api/health")
    assert "default-src 'self'" in response.headers["content-security-policy"]
    assert response.headers["x-content-type-options"] == "nosniff"
    assert response.headers["x-frame-options"] == "DENY"
    assert response.headers["cache-control"] == "no-store"


def test_homepage_served(client):
    response = client.get("/")
    assert response.status_code == 200
    assert "ScamShield" in response.text


def test_analyze_text(client, monkeypatch):
    fake = use_fake_ai(monkeypatch)
    response = client.post("/api/analyze", data={"text": "CBI officer, stay on video call"})
    assert response.status_code == 200
    body = response.json()
    assert body["analysis"]["risk_score"] == 91
    assert body["analysis"]["scam_type"] == "digital_arrest"
    assert fake.calls[0]["live"] is False


def test_analyze_image_upload(client, monkeypatch):
    fake = use_fake_ai(monkeypatch)
    response = client.post("/api/analyze", files={"file": ("shot.png", PNG, "image/png")})
    assert response.status_code == 200
    assert fake.calls[0]["media_type"] == "image/png"


def test_live_mode_and_audio_alias(client, monkeypatch):
    fake = use_fake_ai(monkeypatch)
    response = client.post(
        "/api/analyze",
        data={"mode": "live"},
        files={"file": ("c.wav", b"RIFF....WAVE", "audio/x-wav")},
    )
    assert response.status_code == 200
    assert fake.calls[0] == {"text": "", "media_type": "audio/wav", "live": True}


def test_fake_audio_rejected_by_signature(client):
    response = client.post("/api/analyze", files={"file": ("a.mp3", b"<html>not audio", "audio/mpeg")})
    assert response.status_code == 415


def test_static_assets_cached_and_compressed(client):
    response = client.get("/js/rules.js", headers={"accept-encoding": "gzip"})
    assert response.status_code == 200
    assert response.headers["cache-control"] == "public, no-cache"
    assert "etag" in response.headers
    assert response.headers["content-encoding"] == "gzip"


def test_share_target_fallback_discards_content(client):
    response = client.post("/share-target", data={"text": "secret sms"}, follow_redirects=False)
    assert response.status_code == 303
    assert response.headers["location"] == "/"


def test_empty_request_rejected(client):
    assert client.post("/api/analyze", data={"text": "   "}).status_code == 400


def test_too_long_text_rejected(client):
    assert client.post("/api/analyze", data={"text": "a" * 5001}).status_code == 413


def test_wrong_file_type_rejected(client):
    response = client.post("/api/analyze", files={"file": ("x.exe", b"MZ", "application/octet-stream")})
    assert response.status_code == 415


def test_fake_image_rejected_by_magic_bytes(client):
    response = client.post("/api/analyze", files={"file": ("x.png", b"<script>", "image/png")})
    assert response.status_code == 415


def test_oversized_image_rejected(client):
    big = PNG + b"\x00" * (5 * 1024 * 1024)
    response = client.post("/api/analyze", files={"file": ("big.png", big, "image/png")})
    assert response.status_code == 413


def test_ai_failure_returns_503_for_offline_fallback(client, monkeypatch):
    async def broken(*_args, **_kwargs):
        raise gemini.AIUnavailableError("down")

    monkeypatch.setattr(gemini, "analyze", broken)
    response = client.post("/api/analyze", data={"text": "hello"})
    assert response.status_code == 503
    assert "Offline protection" in response.json()["detail"]


def test_rate_limit(client, monkeypatch):
    use_fake_ai(monkeypatch)
    monkeypatch.setattr(main, "limiter", main.RateLimiter(limit=2))
    codes = [client.post("/api/analyze", data={"text": "hi"}).status_code for _ in range(3)]
    assert codes == [200, 200, 429]


def test_no_api_docs_exposed(client):
    assert client.get("/docs").status_code == 404
    assert client.get("/openapi.json").status_code == 404


def test_repeated_text_is_answered_from_cache(client, monkeypatch):
    fake = use_fake_ai(monkeypatch)
    for _ in range(3):
        assert client.post("/api/analyze", data={"text": "Your KYC is blocked"}).status_code == 200
    assert len(fake.calls) == 1  # one paid AI call, two instant cache hits


def test_uploads_are_never_cached(client, monkeypatch):
    fake = use_fake_ai(monkeypatch)
    for _ in range(2):
        client.post("/api/analyze", files={"file": ("chat.png", PNG, "image/png")})
    assert len(fake.calls) == 2


def test_daily_ai_budget_caps_cost(client, monkeypatch):
    fake = use_fake_ai(monkeypatch)
    monkeypatch.setattr(main, "budget", main.DailyBudget(limit=2))
    codes = [client.post("/api/analyze", data={"text": f"message {i}"}).status_code for i in range(3)]
    assert codes == [200, 200, 503]
    assert len(fake.calls) == 2


MP4 = b"\x00\x00\x00\x18ftypmp42" + b"\x00" * 64
PDF = b"%PDF-1.7\n1 0 obj << >> endobj\n%%EOF"


def test_video_upload_accepted(client, monkeypatch):
    fake = use_fake_ai(monkeypatch)
    r = client.post("/api/analyze", files={"file": ("call.mp4", MP4, "video/mp4")})
    assert r.status_code == 200
    assert fake.calls[0]["media_type"] == "video/mp4"


def test_pdf_upload_accepted(client, monkeypatch):
    fake = use_fake_ai(monkeypatch)
    r = client.post("/api/analyze", files={"file": ("notice.pdf", PDF, "application/pdf")})
    assert r.status_code == 200
    assert fake.calls[0]["media_type"] == "application/pdf"


def test_fake_video_and_pdf_rejected(client):
    assert (
        client.post(
            "/api/analyze", files={"file": ("x.mp4", b"MZ\x90\x00 not video", "video/mp4")}
        ).status_code
        == 415
    )
    assert (
        client.post(
            "/api/analyze", files={"file": ("x.pdf", b"<html>not pdf</html>", "application/pdf")}
        ).status_code
        == 415
    )


def test_oversized_video_rejected(client):
    big = MP4 + b"\x00" * (12 * 1024 * 1024)
    assert client.post("/api/analyze", files={"file": ("big.mp4", big, "video/mp4")}).status_code == 413
