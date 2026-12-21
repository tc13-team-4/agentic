import pytest


@pytest.fixture(autouse=True)
def configure(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("QWEN_CHAT_URL", "https://test.invalid/chat/completions")
    monkeypatch.setenv("QWEN_API_KEY", "private-key")
    monkeypatch.setenv("QWEN_MODEL", "qwen")
    monkeypatch.setenv("QWEN_TIMEOUT_SECONDS", "3")
