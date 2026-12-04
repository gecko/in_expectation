import numpy as np
import pytest

from backend.simulation import SimulationError, simulate, simulate_details


def node(id, type, data=None, inputs=None):
    return {"id": id, "type": type, "data": data or {}, "inputs": inputs or {}}


@pytest.mark.parametrize(("kind", "expected"), [("add", 10), ("multiply", 24)])
def test_configurable_inputs_evaluate_all_operands(kind, expected):
    graph = {"nodes": [
        *[node(str(i), "constant", {"value": i}) for i in range(1, 5)],
        node("operation", kind, {"inputCount": 4}, dict(zip("abcd", map(str, range(1, 5))))),
        node("out", "output", inputs={"value": "operation"}),
    ]}
    assert np.all(simulate(graph, 5, 42)["out"] == expected)


@pytest.mark.parametrize("count", [1, 11, 2.5, True, "3"])
def test_configurable_inputs_reject_invalid_count(count):
    graph = {"nodes": [
        node("operation", "add", {"inputCount": count}),
        node("out", "output", inputs={"value": "operation"}),
    ]}
    with pytest.raises(SimulationError, match="Input count must be an integer from 2 to 10"):
        simulate(graph, 1)


@pytest.mark.parametrize(("kind", "inputs", "expected"), [
    ("add", {}, 0),
    ("multiply", {}, 1),
    ("add", {"a": "two", "c": "three"}, 5),
    ("multiply", {"a": "two", "c": "three"}, 6),
    ("add", {"b": "three"}, 3),
    ("multiply", {"b": "three"}, 3),
])
def test_unconnected_add_and_multiply_inputs_use_identity(kind, inputs, expected):
    graph = {"nodes": [
        node("two", "constant", {"value": 2}),
        node("three", "constant", {"value": 3}),
        node("operation", kind, {"inputCount": 3}, inputs),
        node("out", "output", inputs={"value": "operation"}),
    ]}
    assert np.all(simulate(graph, 5, 42)["out"] == expected)


def test_other_operators_still_require_their_inputs():
    graph = {"nodes": [
        node("operation", "subtract"),
        node("out", "output", inputs={"value": "operation"}),
    ]}
    with pytest.raises(SimulationError, match="Missing input: a"):
        simulate(graph, 1)


def test_connected_missing_node_is_still_an_error():
    graph = {"nodes": [
        node("operation", "add", inputs={"b": "missing"}),
        node("out", "output", inputs={"value": "operation"}),
    ]}
    with pytest.raises(SimulationError, match="Missing node"):
        simulate(graph, 1)


def test_ten_inputs_preserve_shared_random_draws():
    graph = {"nodes": [
        node("random", "normal", {"mean": 3, "std": 2}),
        node("operation", "add", {"inputCount": 10}, {chr(97 + i): "random" for i in range(10)}),
        node("out", "output", inputs={"value": "operation"}),
        node("random_out", "output", inputs={"value": "random"}),
    ]}
    values = simulate(graph, 1000, 42)
    assert np.allclose(values["out"], 10 * values["random_out"])


def test_shared_draw_is_identical_at_both_inputs_and_seed_is_reproducible():
    graph = {"nodes": [
        node("random", "normal", {"mean": 3, "std": 2}),
        node("difference", "subtract", inputs={"a": "random", "b": "random"}),
        node("out", "output", inputs={"value": "difference"}),
        node("out2", "output", inputs={"value": "random"}),
    ]}
    first = simulate(graph, 1000, 42)
    second = simulate(graph, 1000, 42)
    assert np.all(first["out"] == 0)
    assert np.array_equal(first["out2"], second["out2"])


def test_if_does_not_evaluate_invalid_branch_for_samples_that_do_not_use_it():
    graph = {"nodes": [
        node("one", "constant", {"value": 1}),
        node("zero", "constant", {"value": 0}),
        node("bad", "divide", inputs={"a": "one", "b": "zero"}),
        node("choice", "if", inputs={"condition": "one", "then": "one", "else": "bad"}),
        node("out", "output", inputs={"value": "choice"}),
    ]}
    assert np.all(simulate(graph, 10)["out"] == 1)
    graph["nodes"][3]["inputs"]["condition"] = "zero"
    with pytest.raises(SimulationError, match="bad"):
        simulate(graph, 10)


def test_conditional_decisions_are_per_path():
    graph = {"nodes": [
        node("random", "uniform", {"min": -1, "max": 1}),
        node("zero", "constant", {"value": 0}),
        node("yes", "constant", {"value": 2}),
        node("no", "constant", {"value": -3}),
        node("condition", "gt", inputs={"a": "random", "b": "zero"}),
        node("choice", "if", inputs={"condition": "condition", "then": "yes", "else": "no"}),
        node("random_out", "output", inputs={"value": "random"}),
        node("choice_out", "output", inputs={"value": "choice"}),
    ]}
    result = simulate(graph, 1000, 123)
    assert np.array_equal(result["choice_out"], np.where(result["random_out"] > 0, 2, -3))


def test_histogram_uses_only_weighted_bins():
    graph = {"nodes": [
        node("draw", "histogram", {"min": 0, "max": 10, "weights": [0, 0, 1, 0, 0]}),
        node("out", "output", inputs={"value": "draw"}),
    ]}
    samples = simulate(graph, 2000, 2)["out"]
    assert np.all((samples >= 4) & (samples < 6))


def test_cycles_and_invalid_histograms_are_rejected():
    graph = {"nodes": [
        node("a", "output", inputs={"value": "b"}),
        node("b", "output", inputs={"value": "a"}),
    ]}
    with pytest.raises(SimulationError, match="Cycle detected"):
        simulate(graph, 1)
    graph = {"nodes": [
        node("draw", "histogram", {"min": 0, "max": 10, "weights": [0] * 5}),
        node("out", "output", inputs={"value": "draw"}),
    ]}
    with pytest.raises(SimulationError, match="histogram"):
        simulate(graph, 1)


def test_loop_carries_multiple_states_and_exposes_each_result():
    body = {"nodes": [
        node("balance", "state", {"name": "balance"}),
        node("deposit", "state", {"name": "deposit"}),
        node("next_balance", "add", inputs={"a": "balance", "b": "deposit"}),
        node("two", "constant", {"value": 2}),
        node("next_deposit", "multiply", inputs={"a": "deposit", "b": "two"}),
    ]}
    graph = {"nodes": [
        node("initial_balance", "constant", {"value": 100}),
        node("initial_deposit", "constant", {"value": 10}),
        node("loop", "loop", {
            "steps": 3, "result": "balance", "body": body,
            "states": [
                {"name": "balance", "output": "next_balance"},
                {"name": "deposit", "output": "next_deposit"},
            ],
        }, {"balance": "initial_balance", "deposit": "initial_deposit"}),
        node("deposit_result", "loop_value", {"name": "deposit"}, {"loop": "loop"}),
        node("balance_out", "output", inputs={"value": "loop"}),
        node("deposit_out", "output", inputs={"value": "deposit_result"}),
    ]}
    result, timeline = simulate_details(graph, 4)
    assert np.all(result["balance_out"] == 170)
    assert np.all(result["deposit_out"] == 80)
    assert [step["step"] for step in timeline["balance_out"]] == [0, 1, 2, 3]
    assert all(sum(step["counts"]) == 4 for step in timeline["balance_out"])
    assert all(step["mean"] == step["median"] for step in timeline["balance_out"])
    assert len(timeline["deposit_out"]) == 4


def test_iteration_number_drives_a_maturity_payment_in_the_sixth_year():
    body = {"nodes": [
        node("balance", "state", {"name": "balance"}),
        node("iteration", "iteration"),
        node("rate", "constant", {"value": 1.01}),
        node("interest", "multiply", inputs={"a": "balance", "b": "rate"}),
        node("maturity_year", "constant", {"value": 6}),
        node("maturity", "eq", inputs={"a": "iteration", "b": "maturity_year"}),
        node("payout", "constant", {"value": 80_000}),
        node("no_payout", "constant", {"value": 0}),
        node("bonus", "if", inputs={
            "condition": "maturity", "then": "payout", "else": "no_payout",
        }),
        node("next_balance", "add", inputs={"a": "interest", "b": "bonus"}),
    ]}
    graph = {"nodes": [
        node("start", "constant", {"value": 0}),
        node("loop", "loop", {
            "steps": 10, "result": "balance", "body": body,
            "states": [{"name": "balance", "output": "next_balance"}],
        }, {"balance": "start"}),
        node("out", "output", inputs={"value": "loop"}),
    ]}

    values, timeline = simulate_details(graph, 1, 42)

    assert values["out"][0] == pytest.approx(80_000 * 1.01**4)
    assert timeline["out"][5]["mean"] == 0
    assert timeline["out"][6]["mean"] == 80_000


def test_iteration_number_is_rejected_outside_a_loop_step_graph():
    graph = {"nodes": [
        node("iteration", "iteration"),
        node("out", "output", inputs={"value": "iteration"}),
    ]}

    with pytest.raises(SimulationError, match="only available inside a time-loop step graph"):
        simulate(graph, 1, 42)


def test_timeline_histograms_cover_all_samples_across_chunks():
    body = {"nodes": [
        node("balance", "state", {"name": "balance"}),
        node("interest", "uniform", {"min": 0, "max": 1}),
        node("next", "add", inputs={"a": "balance", "b": "interest"}),
    ]}
    graph = {"nodes": [
        node("start", "constant", {"value": 0}),
        node("loop", "loop", {
            "steps": 3, "result": "balance", "body": body,
            "states": [{"name": "balance", "output": "next"}],
        }, {"balance": "start"}),
        node("out", "output", inputs={"value": "loop"}),
    ]}
    first, timeline = simulate_details(graph, 25_001, 123)
    second, repeated = simulate_details(graph, 25_001, 123)
    assert np.array_equal(first["out"], second["out"])
    assert timeline == repeated
    for step in timeline["out"]:
        assert step["samples"] == 25_001
        assert sum(step["counts"]) == 25_001
        assert step["edges"][0] <= step["mean"] <= step["edges"][-1]
        assert 0 <= step["median"] <= 10


def test_timeline_mean_and_median_for_uniform_distribution():
    body = {"nodes": [
        node("random", "uniform", {"min": 0, "max": 1}),
        node("next", "output", inputs={"value": "random"}),
    ]}
    graph = {"nodes": [
        node("start", "constant", {"value": 0}),
        node("loop", "loop", {
            "steps": 1, "result": "value", "body": body,
            "states": [{"name": "value", "output": "next"}],
        }, {"value": "start"}),
        node("out", "output", inputs={"value": "loop"}),
    ]}
    values, timeline = simulate_details(graph, 100_000, 42)
    assert timeline["out"][1]["mean"] == pytest.approx(values["out"].mean())
    assert timeline["out"][1]["median"] == pytest.approx(0.5, abs=0.015)
