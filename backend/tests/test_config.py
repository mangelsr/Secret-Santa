from unittest.mock import MagicMock, patch

from botocore.exceptions import ClientError

from app.core.config import _parse_allowed_origins, _resolve_smtp_password


def test_resolve_smtp_password_direct_and_ssm(monkeypatch):
    monkeypatch.setenv("SMTP_PASSWORD", "direct-secret")
    assert _resolve_smtp_password() == "direct-secret"

    monkeypatch.delenv("SMTP_PASSWORD", raising=False)
    monkeypatch.delenv("SMTP_PASSWORD_PARAM", raising=False)
    assert _resolve_smtp_password() == ""

    monkeypatch.setenv("SMTP_PASSWORD_PARAM", "/santa-secreto/dev/smtp-password")
    mock_ssm = MagicMock()
    mock_ssm.get_parameter.return_value = {"Parameter": {"Value": "ssm-secret"}}
    with patch("app.core.config.boto3.client", return_value=mock_ssm):
        assert _resolve_smtp_password() == "ssm-secret"

    mock_ssm.get_parameter.side_effect = ClientError(
        {"Error": {"Code": "ParameterNotFound", "Message": "missing"}}, "GetParameter"
    )
    with patch("app.core.config.boto3.client", return_value=mock_ssm):
        assert _resolve_smtp_password() == ""


def test_parse_allowed_origins():
    assert _parse_allowed_origins("https://a.example.com/, http://localhost:5173 ") == [
        "https://a.example.com",
        "http://localhost:5173",
    ]
    assert _parse_allowed_origins(" , ") == ["http://localhost:5173", "http://127.0.0.1:5173"]
