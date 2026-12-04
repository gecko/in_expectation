import hashlib
import json
import logging
import os
import secrets
from threading import BoundedSemaphore
from datetime import datetime, timedelta, timezone
from typing import Annotated, Any
from urllib.parse import urlparse

import numpy as np
from argon2 import PasswordHasher
from argon2.exceptions import VerificationError
from fastapi import Cookie, Depends, FastAPI, HTTPException, Request, Response
from pydantic import BaseModel, Field
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from backend.database import LoginSession, SessionLocal, User, Workflow, init_db
from backend.repositories import SessionRepository, UserRepository, WorkflowRepository
from backend.simulation import SimulationError, simulate_details

app = FastAPI(title="In Expectation")
hasher = PasswordHasher()
simulation_slot = BoundedSemaphore(1)
init_db()


def utcnow() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


def database():
    with SessionLocal() as db:
        yield db


Db = Annotated[Session, Depends(database)]


@app.middleware("http")
async def protect_origin(request: Request, call_next):
    origin = request.headers.get("origin")
    if request.method not in {"GET", "HEAD", "OPTIONS"} and origin:
        if urlparse(origin).netloc.lower() != request.headers.get("host", "").lower():
            logging.getLogger(__name__).warning(
                "Rejected cross-origin request: origin=%s host=%s", origin, request.headers.get("host")
            )
            return Response(status_code=403, content="Cross-origin request rejected")
    return await call_next(request)


def current_user(db: Db, session: Annotated[str | None, Cookie()] = None) -> User:
    if session:
        token_hash = hashlib.sha256(session.encode()).hexdigest()
        login = SessionRepository(db).get(token_hash)
        if login and login.expires > utcnow():
            user = UserRepository(db).get(login.user_id)
            if user:
                return user
    raise HTTPException(401, "Please sign in")


CurrentUser = Annotated[User, Depends(current_user)]


def admin_user(user: CurrentUser) -> User:
    if not user.is_admin:
        raise HTTPException(403, "Administrator access required")
    return user


Admin = Annotated[User, Depends(admin_user)]


class Credentials(BaseModel):
    username: str = Field(min_length=1, max_length=100)
    password: str = Field(min_length=1, max_length=256)


class UserCreate(Credentials):
    password: str = Field(min_length=5, max_length=256)
    is_admin: bool = False


class PasswordChange(BaseModel):
    password: str = Field(min_length=5, max_length=256)


class UserUpdate(BaseModel):
    username: str = Field(min_length=1, max_length=100)
    is_admin: bool


class WorkflowInput(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    shared: bool = False
    graph: dict[str, Any]


class SimulationInput(BaseModel):
    graph: dict[str, Any]
    samples: int = Field(default=1000, ge=1, le=1_000_000)
    bins: int = Field(default=40, ge=2, le=200)
    seed: int | None = Field(default=None, ge=0, le=2**53 - 1)


def user_view(user: User) -> dict[str, Any]:
    return {"id": user.id, "username": user.username, "is_admin": user.is_admin}


def workflow_view(workflow: Workflow, user: User) -> dict[str, Any]:
    return {
        "id": workflow.id, "name": workflow.name, "owner_id": workflow.owner_id,
        "shared": workflow.shared, "editable": workflow.owner_id == user.id,
        "graph": json.loads(workflow.graph), "updated_at": workflow.updated_at.isoformat(),
    }


def visible_workflow(db: Session, user: User, workflow_id: int) -> Workflow:
    workflow = WorkflowRepository(db).get(workflow_id)
    if not workflow or (workflow.owner_id != user.id and not workflow.shared):
        raise HTTPException(404, "Workflow not found")
    return workflow


def node_label(graph: dict[str, Any], node_id: str) -> str:
    nodes = graph.get("nodes")
    if not isinstance(nodes, list):
        return node_id
    for node in nodes:
        if not isinstance(node, dict):
            continue
        data = node.get("data", {})
        if not isinstance(data, dict):
            continue
        if node.get("id") == node_id:
            return str(data.get("_label") or node_id)
        if node.get("type") == "loop" and isinstance(data.get("body"), dict):
            found = node_label(data["body"], node_id)
            if found != node_id:
                return found
    return node_id


@app.get("/health")
def health():
    return {"status": "ok"}


@app.post("/api/login")
def login(credentials: Credentials, response: Response, db: Db):
    user = UserRepository(db).by_username(credentials.username)
    try:
        valid = user is not None and hasher.verify(user.password_hash, credentials.password)
    except VerificationError:
        valid = False
    if not valid or user is None:
        raise HTTPException(401, "Invalid username or password")
    token = secrets.token_urlsafe(32)
    sessions = SessionRepository(db)
    sessions.remove_expired(utcnow())
    sessions.add(LoginSession(
        token_hash=hashlib.sha256(token.encode()).hexdigest(),
        user_id=user.id, expires=utcnow() + timedelta(hours=12),
    ))
    db.commit()
    response.set_cookie(
        "session", token, httponly=True, samesite="strict",
        secure=os.environ.get("COOKIE_SECURE", "false").lower() == "true",
        max_age=12 * 60 * 60, path="/",
    )
    return user_view(user)


@app.post("/api/logout")
def logout(response: Response, db: Db, session: Annotated[str | None, Cookie()] = None):
    if session:
        SessionRepository(db).remove(hashlib.sha256(session.encode()).hexdigest())
        db.commit()
    response.delete_cookie("session", path="/")
    return {"ok": True}


@app.get("/api/me")
def me(user: CurrentUser):
    return user_view(user)


@app.get("/api/users")
def users(db: Db, admin: Admin):
    return [user_view(user) for user in UserRepository(db).list()]


@app.post("/api/users", status_code=201)
def create_user(payload: UserCreate, db: Db, admin: Admin):
    username = payload.username.strip()
    if not username:
        raise HTTPException(422, "Username cannot be blank")
    user = User(username=username, password_hash=hasher.hash(payload.password), is_admin=payload.is_admin)
    UserRepository(db).add(user)
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(409, "Username already exists") from exc
    return user_view(user)


@app.put("/api/users/{user_id}/password")
def change_password(user_id: int, payload: PasswordChange, db: Db, admin: Admin):
    user = UserRepository(db).get(user_id)
    if not user:
        raise HTTPException(404, "User not found")
    user.password_hash = hasher.hash(payload.password)
    SessionRepository(db).remove_for_user(user_id)
    db.commit()
    return {"ok": True}


@app.put("/api/users/{user_id}")
def update_user(user_id: int, payload: UserUpdate, db: Db, admin: Admin):
    users = UserRepository(db)
    user = users.get(user_id)
    if not user:
        raise HTTPException(404, "User not found")
    username = payload.username.strip()
    if not username:
        raise HTTPException(422, "Username cannot be blank")
    if user.is_admin and not payload.is_admin:
        if users.admin_count() == 1:
            raise HTTPException(409, "At least one administrator is required")
    user.username, user.is_admin = username, payload.is_admin
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(409, "Username already exists") from exc
    return user_view(user)


@app.delete("/api/users/{user_id}")
def delete_user(user_id: int, db: Db, admin: Admin):
    users = UserRepository(db)
    user = users.get(user_id)
    if not user:
        raise HTTPException(404, "User not found")
    if user.id == admin.id:
        raise HTTPException(409, "You cannot delete your own account")
    if WorkflowRepository(db).owner_has_workflows(user_id):
        raise HTTPException(409, "The user must delete their workflows before the account can be deleted")
    if user.is_admin:
        if users.admin_count() == 1:
            raise HTTPException(409, "At least one administrator is required")
    SessionRepository(db).remove_for_user(user_id)
    users.delete(user)
    db.commit()
    return {"ok": True}


@app.get("/api/workflows")
def workflows(db: Db, user: CurrentUser):
    rows = WorkflowRepository(db).visible_to(user.id)
    return [workflow_view(row, user) for row in rows]


@app.post("/api/workflows", status_code=201)
def create_workflow(payload: WorkflowInput, db: Db, user: CurrentUser):
    workflow = Workflow(owner_id=user.id, name=payload.name, shared=payload.shared,
                        graph=json.dumps(payload.graph), updated_at=utcnow())
    WorkflowRepository(db).add(workflow)
    db.commit()
    return workflow_view(workflow, user)


@app.put("/api/workflows/{workflow_id}")
def update_workflow(workflow_id: int, payload: WorkflowInput, db: Db, user: CurrentUser):
    workflow = visible_workflow(db, user, workflow_id)
    if workflow.owner_id != user.id:
        raise HTTPException(403, "Only the owner can edit this workflow")
    workflow.name, workflow.shared = payload.name, payload.shared
    workflow.graph, workflow.updated_at = json.dumps(payload.graph), utcnow()
    db.commit()
    return workflow_view(workflow, user)


@app.delete("/api/workflows/{workflow_id}")
def delete_workflow(workflow_id: int, db: Db, user: CurrentUser):
    workflow = visible_workflow(db, user, workflow_id)
    if workflow.owner_id != user.id:
        raise HTTPException(403, "Only the owner can delete this workflow")
    WorkflowRepository(db).delete(workflow)
    db.commit()
    return {"ok": True}


@app.post("/api/simulate")
def run_simulation(payload: SimulationInput, user: CurrentUser):
    if not simulation_slot.acquire(blocking=False):
        raise HTTPException(429, "Another simulation is running; please try again shortly")
    seed = payload.seed if payload.seed is not None else secrets.randbits(53)
    try:
        outputs, timelines = simulate_details(payload.graph, payload.samples, seed)
        results = {}
        for node_id, values in outputs.items():
            with np.errstate(all="ignore"):
                counts, edges = np.histogram(values, bins=payload.bins)
                quantiles = np.percentile(values, [5, 25, 50, 75, 95])
                mean, std = float(values.mean()), float(values.std())
            if not np.isfinite(edges).all() or not np.isfinite(quantiles).all() or not np.isfinite([mean, std]).all():
                raise SimulationError(node_id, "Result statistics exceed the supported numeric range")
            results[node_id] = {
                "histogram": {"counts": counts.tolist(), "edges": edges.tolist()},
                "mean": mean, "std": std,
                "min": float(values.min()), "max": float(values.max()),
                "percentiles": quantiles.tolist(),
                "timeline": timelines.get(node_id),
            }
        return {"seed": seed, "samples": payload.samples, "outputs": results}
    except SimulationError as exc:
        raise HTTPException(422, f"{node_label(payload.graph, exc.node)}: {exc.message}") from exc
    except (ValueError, TypeError, KeyError, RecursionError) as exc:
        raise HTTPException(422, str(exc)) from exc
    finally:
        simulation_slot.release()
