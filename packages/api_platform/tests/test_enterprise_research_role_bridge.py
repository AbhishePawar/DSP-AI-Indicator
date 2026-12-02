from types import SimpleNamespace

import pytest

import auth

from security_platform.security.middleware import (
    _authenticate_enterprise_bearer,
)

from security_platform.security.roles import Role
from security_platform.security.permissions import Permission


@pytest.mark.parametrize(
    "roles,expected,can_analyze",
    [
        (["research_analyst"], Role.RESEARCHER, True),
        (["senior_analyst"], Role.RESEARCHER, True),
        (["researcher"], Role.RESEARCHER, True),
        (["read_only"], Role.CLIENT, False),
        (["viewer"], Role.CLIENT, False),
        (["enterprise_client"], Role.CLIENT, False),
        (["client"], Role.CLIENT, False),
        (["administrator"], Role.ADMIN, True),
        (["super_admin"], Role.ADMIN, True),
        (["advisor"], Role.ADVISOR, True),
        (["analyst"], Role.ADVISOR, True),
        (
            ["read_only", "research_analyst"],
            Role.RESEARCHER,
            True,
        ),
    ],
)
def test_enterprise_role_translation(
    monkeypatch, roles, expected, can_analyze
):

    def current_user(token):

        assert token == "test-token"

        return {
            "user_id": "regression-test-user",
            "username": "regression-test",
            "roles": roles,
        }

    monkeypatch.setattr(
        auth,
        "get_auth_service",
        lambda: SimpleNamespace(
            current_user=current_user
        ),
    )

    principal = _authenticate_enterprise_bearer(
        "Bearer test-token"
    )

    assert principal is not None
    assert principal.role == expected

    assert (
        Permission.ANALYZE_COMPANY
        in principal.permissions
    ) is can_analyze

    if expected == Role.RESEARCHER:

        assert (
            Permission.RUN_WORKFLOW
            not in principal.permissions
        )


@pytest.mark.parametrize(
    "roles",
    [
        [],
        ["unknown_role"],
        ["unapproved_admin"],
    ],
)
def test_unknown_roles_fail_closed(monkeypatch, roles):

    monkeypatch.setattr(
        auth,
        "get_auth_service",
        lambda: SimpleNamespace(
            current_user=lambda token: {
                "user_id": "test-user",
                "username": "test-user",
                "roles": roles,
            }
        ),
    )

    assert _authenticate_enterprise_bearer(
        "Bearer test-token"
    ) is None


def test_invalid_token_cannot_receive_permissions(monkeypatch):

    def reject(token):
        raise ValueError("Invalid token")

    monkeypatch.setattr(
        auth,
        "get_auth_service",
        lambda: SimpleNamespace(current_user=reject),
    )

    assert _authenticate_enterprise_bearer(
        "Bearer invalid-token"
    ) is None


@pytest.mark.parametrize(
    "header",
    [
        None,
        "",
        "Bearer ",
        "Basic test-token",
    ],
)
def test_missing_bearer_rejected(header):

    assert _authenticate_enterprise_bearer(header) is None


@pytest.mark.parametrize(
    "endpoint",
    [
        "/api/v1/analyse",
        "/api/v1/analyze/company",
    ],
)
@pytest.mark.parametrize(
    "roles,expected_status",
    [
        (["research_analyst"], 200),
        (["senior_analyst"], 200),
        (["read_only"], 403),
        (["enterprise_client"], 403),
        (["unknown_role"], 401),
        (None, 401),
    ],
)
def test_http_gateway_authorization(
    monkeypatch, endpoint, roles, expected_status
):
    from fastapi import FastAPI
    from fastapi.testclient import TestClient

    from security_platform.security.auth import (
        SecurityBundle,
        SecuritySettings,
    )

    from security_platform.security.middleware import (
        SecurityMiddleware,
    )

    def current_user(token):
        if token != "enterprise-test-token":
            raise ValueError("Invalid token")

        return {
            "user_id": "http-regression-user",
            "username": "http-regression-user",
            "roles": roles or [],
        }

    monkeypatch.setattr(
        auth,
        "get_auth_service",
        lambda: SimpleNamespace(
            current_user=current_user
        ),
    )

    app = FastAPI()

    reached = []

    @app.post(endpoint)
    def analysis():
        reached.append(True)
        return {"authorized": True}

    bundle = SecurityBundle.create(
        SecuritySettings(
            require_auth=True,
            allow_guest=False,
        ),
        seed_admin=False,
    )

    app.add_middleware(
        SecurityMiddleware,
        bundle=bundle,
    )

    headers = (
        {"Authorization": "Bearer enterprise-test-token"}
        if roles is not None
        else {}
    )

    response = TestClient(app).post(
        endpoint,
        json={},
        headers=headers,
    )

    assert response.status_code == expected_status

    assert bool(reached) is (expected_status == 200)
