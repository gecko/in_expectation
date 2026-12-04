import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from backend.database import Base, User
from backend.main import app, database, hasher, simulation_slot


@pytest.fixture
def client(tmp_path):
    engine = create_engine(
        f"sqlite:///{(tmp_path / 'test.db').as_posix()}",
        connect_args={"check_same_thread": False},
    )
    Base.metadata.create_all(engine)
    factory = sessionmaker(bind=engine, expire_on_commit=False)
    with factory() as db:
        db.add_all([
            User(username="alice", password_hash=hasher.hash("alice-password-123"), is_admin=True),
            User(username="bob", password_hash=hasher.hash("bob-password-123"), is_admin=False),
        ])
        db.commit()

    def override_database():
        with factory() as db:
            yield db

    app.dependency_overrides[database] = override_database
    with TestClient(app) as client:
        yield client
    app.dependency_overrides.clear()
    engine.dispose()


def login(client, username):
    response = client.post("/api/login", json={
        "username": username, "password": f"{username}-password-123",
    })
    assert response.status_code == 200


def test_private_and_shared_workflow_permissions(client):
    assert client.get("/api/workflows").status_code == 401
    login(client, "alice")
    private = client.post("/api/workflows", json={
        "name": "Private", "shared": False, "graph": {"nodes": []},
    }).json()
    shared = client.post("/api/workflows", json={
        "name": "Shared", "shared": True, "graph": {"nodes": []},
    }).json()
    assert client.post("/api/logout").status_code == 200
    login(client, "bob")
    visible = client.get("/api/workflows").json()
    assert [item["id"] for item in visible] == [shared["id"]]
    assert client.delete(f"/api/workflows/{private['id']}").status_code == 404
    assert client.put(f"/api/workflows/{shared['id']}", json={
        "name": "Modified", "shared": False, "graph": {"nodes": []},
    }).status_code == 403
    copy = client.post("/api/workflows", json={
        "name": "Copy", "shared": False, "graph": shared["graph"],
    }).json()
    assert copy["editable"] is True
    assert client.get("/api/users").status_code == 403


def test_admin_passwords_require_five_characters(client):
    login(client, "alice")
    too_short = client.post("/api/users", json={
        "username": "short-password", "password": "1234", "is_admin": False,
    })
    assert too_short.status_code == 422
    created = client.post("/api/users", json={
        "username": "five-character-password", "password": "12345", "is_admin": False,
    })
    assert created.status_code == 201
    user_id = created.json()["id"]
    assert client.put(f"/api/users/{user_id}/password", json={"password": "1234"}).status_code == 422
    assert client.put(f"/api/users/{user_id}/password", json={"password": "12345"}).status_code == 200


def test_simulation_errors_and_cross_origin_rejected(client):
    login(client, "alice")
    response = client.post("/api/simulate", json={
        "samples": 5, "graph": {"nodes": []},
    })
    assert response.status_code == 422
    assert "output" in response.json()["detail"]
    response = client.post("/api/workflows", headers={"Origin": "https://evil.example"}, json={
        "name": "Injected", "graph": {"nodes": []},
    })
    assert response.status_code == 403


def test_simulation_reports_labeled_node_and_busy_status(client):
    login(client, "alice")
    graph = {"nodes": [
        {"id": "zero", "type": "constant", "data": {"value": 0}},
        {"id": "bad", "type": "divide", "data": {"_label": "Risky division"},
         "inputs": {"a": "zero", "b": "zero"}},
        {"id": "out", "type": "output", "inputs": {"value": "bad"}},
    ]}
    response = client.post("/api/simulate", json={"samples": 5, "graph": graph})
    assert response.status_code == 422
    assert "Risky division" in response.json()["detail"]
    assert simulation_slot.acquire(blocking=False)
    try:
        response = client.post("/api/simulate", json={"samples": 5, "graph": graph})
        assert response.status_code == 429
        assert "running" in response.json()["detail"]
    finally:
        simulation_slot.release()


def test_simulation_defaults_to_one_thousand_samples(client):
    login(client, "alice")
    response = client.post("/api/simulate", json={"graph": {"nodes": [
        {"id": "value", "type": "constant", "data": {"value": 2}},
        {"id": "out", "type": "output", "inputs": {"value": "value"}},
    ]}})
    assert response.status_code == 200
    assert response.json()["samples"] == 1000


def test_admin_cannot_remove_last_admin_or_delete_user_with_workflows(client):
    login(client, "alice")
    alice = client.get("/api/me").json()
    assert client.put(f"/api/users/{alice['id']}", json={
        "username": "alice", "is_admin": False,
    }).status_code == 409
    bob = next(user for user in client.get("/api/users").json() if user["username"] == "bob")
    client.post("/api/logout")
    login(client, "bob")
    client.post("/api/workflows", json={"name": "Bob's work", "graph": {"nodes": []}})
    client.post("/api/logout")
    login(client, "alice")
    response = client.delete(f"/api/users/{bob['id']}")
    assert response.status_code == 409
    assert "workflows" in response.json()["detail"]
