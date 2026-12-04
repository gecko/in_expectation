"""SQLite persistence operations used by the HTTP and administration layers."""

from datetime import datetime

from sqlalchemy import delete, func, or_, select
from sqlalchemy.orm import Session

from backend.database import LoginSession, User, Workflow


class UserRepository:
    def __init__(self, db: Session):
        self.db = db

    def get(self, user_id: int) -> User | None:
        return self.db.get(User, user_id)

    def by_username(self, username: str) -> User | None:
        return self.db.scalar(select(User).where(User.username == username))

    def list(self) -> list[User]:
        return list(self.db.scalars(select(User).order_by(User.username)))

    def admin_count(self) -> int:
        return self.db.execute(select(func.count()).select_from(User).where(User.is_admin.is_(True))).scalar_one()

    def first_admin(self) -> User | None:
        return self.db.scalar(select(User).where(User.is_admin.is_(True)).order_by(User.id).limit(1))

    def add(self, user: User) -> None:
        self.db.add(user)

    def delete(self, user: User) -> None:
        self.db.delete(user)


class SessionRepository:
    def __init__(self, db: Session):
        self.db = db

    def get(self, token_hash: str) -> LoginSession | None:
        return self.db.get(LoginSession, token_hash)

    def add(self, session: LoginSession) -> None:
        self.db.add(session)

    def remove(self, token_hash: str) -> None:
        self.db.execute(delete(LoginSession).where(LoginSession.token_hash == token_hash))

    def remove_for_user(self, user_id: int) -> None:
        self.db.execute(delete(LoginSession).where(LoginSession.user_id == user_id))

    def remove_expired(self, now: datetime) -> None:
        self.db.execute(delete(LoginSession).where(LoginSession.expires <= now))


class WorkflowRepository:
    def __init__(self, db: Session):
        self.db = db

    def get(self, workflow_id: int) -> Workflow | None:
        return self.db.get(Workflow, workflow_id)

    def by_owner_and_name(self, owner_id: int, name: str) -> Workflow | None:
        return self.db.scalar(select(Workflow).where(
            Workflow.owner_id == owner_id, Workflow.name == name
        ).limit(1))

    def visible_to(self, user_id: int) -> list[Workflow]:
        return list(self.db.scalars(select(Workflow).where(
            or_(Workflow.owner_id == user_id, Workflow.shared.is_(True))
        ).order_by(Workflow.updated_at.desc())))

    def owner_has_workflows(self, user_id: int) -> bool:
        return self.db.scalar(select(Workflow.id).where(Workflow.owner_id == user_id).limit(1)) is not None

    def add(self, workflow: Workflow) -> None:
        self.db.add(workflow)

    def delete(self, workflow: Workflow) -> None:
        self.db.delete(workflow)
