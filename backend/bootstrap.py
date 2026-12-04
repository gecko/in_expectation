"""Create the first administrator, without passing a password on the command line."""

import getpass

from argon2 import PasswordHasher
from backend.database import SessionLocal, User, init_db
from backend.examples import ensure_example_workflows
from backend.repositories import UserRepository


def main() -> None:
    init_db()
    with SessionLocal() as db:
        users = UserRepository(db)
        admin = users.first_admin()
        if admin is not None:
            ensure_example_workflows(db, admin.id)
            print("An administrator already exists. Shared example workflows are ready.")
            return
        username = input("Administrator username: ").strip()
        password = getpass.getpass("Administrator password: ")
        if not username or len(username) > 100 or len(password) < 5:
            raise SystemExit("Username is required; password must be at least 5 characters.")
        if password != getpass.getpass("Repeat password: "):
            raise SystemExit("Passwords do not match.")
        admin = User(username=username, password_hash=PasswordHasher().hash(password), is_admin=True)
        users.add(admin)
        db.commit()
        ensure_example_workflows(db, admin.id)
        print("Administrator created.")


if __name__ == "__main__":
    main()
