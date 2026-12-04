"""Small shared workflows that introduce time-loop concepts."""

from datetime import datetime
import json

from sqlalchemy.orm import Session

from backend.database import Workflow
from backend.repositories import WorkflowRepository


EXAMPLE_WORKFLOWS = [
    {
        "name": "Example: Compound growth",
        "graph": {
            "nodes": [
                {
                    "id": "principal",
                    "type": "calc",
                    "position": {"x": 80, "y": 180},
                    "data": {"kind": "constant", "label": "Starting balance", "params": {"value": 1000}},
                },
                {
                    "id": "growth_loop",
                    "type": "calc",
                    "position": {"x": 400, "y": 180},
                    "data": {
                        "kind": "loop",
                        "label": "10 years of growth",
                        "params": {"steps": 10, "result": "balance"},
                        "states": [{"name": "balance", "output": "next_balance"}],
                        "body": {
                            "nodes": [
                                {
                                    "id": "balance_state",
                                    "type": "calc",
                                    "position": {"x": 80, "y": 120},
                                    "data": {"kind": "state", "label": "Balance this year", "params": {"name": "balance"}},
                                },
                                {
                                    "id": "annual_factor",
                                    "type": "calc",
                                    "position": {"x": 80, "y": 280},
                                    "data": {"kind": "uniform", "label": "Annual growth factor", "params": {"min": 1.01, "max": 1.08}},
                                },
                                {
                                    "id": "updated_balance",
                                    "type": "calc",
                                    "position": {"x": 340, "y": 180},
                                    "data": {"kind": "multiply", "label": "Apply annual growth", "params": {}},
                                },
                                {
                                    "id": "next_balance",
                                    "type": "calc",
                                    "position": {"x": 600, "y": 180},
                                    "data": {"kind": "output", "label": "Next balance", "params": {}},
                                },
                            ],
                            "edges": [
                                {"id": "balance-to-growth", "source": "balance_state", "target": "updated_balance", "targetHandle": "a"},
                                {"id": "factor-to-growth", "source": "annual_factor", "target": "updated_balance", "targetHandle": "b"},
                                {"id": "growth-to-next", "source": "updated_balance", "target": "next_balance", "targetHandle": "value"},
                            ],
                        },
                    },
                },
                {
                    "id": "final_balance",
                    "type": "calc",
                    "position": {"x": 740, "y": 180},
                    "data": {"kind": "output", "label": "Balance after 10 years", "params": {}},
                },
            ],
            "edges": [
                {"id": "principal-to-loop", "source": "principal", "target": "growth_loop", "targetHandle": "balance"},
                {"id": "loop-to-result", "source": "growth_loop", "target": "final_balance", "targetHandle": "value"},
            ],
        },
    },
    {
        "name": "Example: Balance and growing contributions",
        "graph": {
            "nodes": [
                {
                    "id": "initial_balance",
                    "type": "calc",
                    "position": {"x": 80, "y": 140},
                    "data": {"kind": "constant", "label": "Starting balance", "params": {"value": 1000}},
                },
                {
                    "id": "initial_contribution",
                    "type": "calc",
                    "position": {"x": 80, "y": 300},
                    "data": {"kind": "constant", "label": "First contribution", "params": {"value": 100}},
                },
                {
                    "id": "contribution_loop",
                    "type": "calc",
                    "position": {"x": 390, "y": 220},
                    "data": {
                        "kind": "loop",
                        "label": "10 yearly contributions",
                        "params": {"steps": 10, "result": "balance"},
                        "states": [
                            {"name": "balance", "output": "next_balance"},
                            {"name": "contribution", "output": "next_contribution"},
                        ],
                        "body": {
                            "nodes": [
                                {
                                    "id": "balance_state",
                                    "type": "calc",
                                    "position": {"x": 80, "y": 100},
                                    "data": {"kind": "state", "label": "Current balance", "params": {"name": "balance"}},
                                },
                                {
                                    "id": "contribution_state",
                                    "type": "calc",
                                    "position": {"x": 80, "y": 250},
                                    "data": {"kind": "state", "label": "Current contribution", "params": {"name": "contribution"}},
                                },
                                {
                                    "id": "increase_factor",
                                    "type": "calc",
                                    "position": {"x": 80, "y": 410},
                                    "data": {"kind": "constant", "label": "Annual increase factor", "params": {"value": 1.03}},
                                },
                                {
                                    "id": "add_contribution",
                                    "type": "calc",
                                    "position": {"x": 350, "y": 110},
                                    "data": {"kind": "add", "label": "Add this year's contribution", "params": {}},
                                },
                                {
                                    "id": "grow_contribution",
                                    "type": "calc",
                                    "position": {"x": 350, "y": 330},
                                    "data": {"kind": "multiply", "label": "Increase next contribution", "params": {}},
                                },
                                {
                                    "id": "next_balance",
                                    "type": "calc",
                                    "position": {"x": 650, "y": 110},
                                    "data": {"kind": "output", "label": "Next balance", "params": {}},
                                },
                                {
                                    "id": "next_contribution",
                                    "type": "calc",
                                    "position": {"x": 650, "y": 330},
                                    "data": {"kind": "output", "label": "Next contribution", "params": {}},
                                },
                            ],
                            "edges": [
                                {"id": "balance-to-add", "source": "balance_state", "target": "add_contribution", "targetHandle": "a"},
                                {"id": "contribution-to-add", "source": "contribution_state", "target": "add_contribution", "targetHandle": "b"},
                                {"id": "add-to-next-balance", "source": "add_contribution", "target": "next_balance", "targetHandle": "value"},
                                {"id": "contribution-to-grow", "source": "contribution_state", "target": "grow_contribution", "targetHandle": "a"},
                                {"id": "factor-to-grow", "source": "increase_factor", "target": "grow_contribution", "targetHandle": "b"},
                                {"id": "grow-to-next-contribution", "source": "grow_contribution", "target": "next_contribution", "targetHandle": "value"},
                            ],
                        },
                    },
                },
                {
                    "id": "contribution_result",
                    "type": "calc",
                    "position": {"x": 710, "y": 340},
                    "data": {"kind": "loop_value", "label": "Final contribution", "params": {"name": "contribution"}},
                },
                {
                    "id": "balance_output",
                    "type": "calc",
                    "position": {"x": 740, "y": 160},
                    "data": {"kind": "output", "label": "Balance after 10 years", "params": {}},
                },
                {
                    "id": "contribution_output",
                    "type": "calc",
                    "position": {"x": 1020, "y": 340},
                    "data": {"kind": "output", "label": "Contribution after 10 years", "params": {}},
                },
            ],
            "edges": [
                {"id": "balance-to-loop", "source": "initial_balance", "target": "contribution_loop", "targetHandle": "balance"},
                {"id": "contribution-to-loop", "source": "initial_contribution", "target": "contribution_loop", "targetHandle": "contribution"},
                {"id": "loop-to-balance-result", "source": "contribution_loop", "target": "balance_output", "targetHandle": "value"},
                {"id": "loop-to-contribution-result", "source": "contribution_loop", "target": "contribution_result", "targetHandle": "loop"},
                {"id": "contribution-result-to-output", "source": "contribution_result", "target": "contribution_output", "targetHandle": "value"},
            ],
        },
    },
]


def ensure_example_workflows(db: Session, owner_id: int) -> None:
    repository = WorkflowRepository(db)
    for example in EXAMPLE_WORKFLOWS:
        if repository.by_owner_and_name(owner_id, example["name"]) is not None:
            continue
        repository.add(Workflow(
            owner_id=owner_id,
            name=example["name"],
            shared=True,
            graph=json.dumps(example["graph"]),
            updated_at=datetime.utcnow(),
        ))
    db.commit()
