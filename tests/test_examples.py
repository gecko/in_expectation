from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session

from backend.database import Base, User, Workflow
from backend.examples import EXAMPLE_WORKFLOWS, ensure_example_workflows


def test_starter_workflows_are_shared_and_seed_idempotently(tmp_path):
    engine = create_engine(
        f"sqlite:///{(tmp_path / 'examples.db').as_posix()}",
        connect_args={"check_same_thread": False},
    )
    Base.metadata.create_all(engine)
    with Session(engine) as db:
        admin = User(username="admin", password_hash="hash", is_admin=True)
        other = User(username="other", password_hash="hash", is_admin=False)
        db.add_all([admin, other])
        db.flush()

        ensure_example_workflows(db, admin.id)
        ensure_example_workflows(db, admin.id)

        workflows = list(db.scalars(select(Workflow).order_by(Workflow.name)))
        assert len(workflows) == len(EXAMPLE_WORKFLOWS) == 2
        assert all(workflow.shared and workflow.owner_id == admin.id for workflow in workflows)
        assert all(workflow.graph for workflow in workflows)
        assert {workflow.name for workflow in workflows} == {
            "Example: Compound growth",
            "Example: Balance and growing contributions",
        }
    engine.dispose()
