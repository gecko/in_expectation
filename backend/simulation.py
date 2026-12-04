"""Evaluation of vectorised Monte Carlo workflow graphs."""

from __future__ import annotations

from dataclasses import dataclass
import secrets
from typing import Any, Callable

import numpy as np
from numpy.typing import NDArray


class SimulationError(ValueError):
    def __init__(self, node: str, message: str):
        super().__init__(f"{node}: {message}")
        self.node = node
        self.message = message


@dataclass
class Series:
    values: NDArray[np.float64]
    ready: NDArray[np.bool_]


class Graph:
    """Evaluate only the branches used by each sample."""

    def __init__(
        self,
        graph: dict[str, Any],
        count: int,
        rng: np.random.Generator,
        state: dict[str, NDArray[np.float64]] | None = None,
        timeline_sink: Callable[[str, str, int, NDArray[np.float64]], None] | None = None,
        iteration: int | None = None,
    ):
        self.count = count
        self.rng = rng
        self.state = state or {}
        self.timeline_sink = timeline_sink
        self.iteration = iteration
        self.nodes: dict[str, dict[str, Any]] = {}
        self.cache: dict[str, Series] = {}
        self.loops: dict[str, dict[str, Series]] = {}
        for node in graph.get("nodes", []):
            node_id = node["id"]
            if node_id in self.nodes:
                raise SimulationError(node_id, "Duplicate node ID")
            self.nodes[node_id] = node
        self.active: set[str] = set()

    def evaluate(self, node_id: str, mask: NDArray[np.bool_]) -> NDArray[np.float64]:
        if node_id not in self.nodes:
            raise SimulationError(node_id, "Missing node")
        series = self.cache.get(node_id)
        if series is None:
            series = Series(np.empty(self.count), np.zeros(self.count, dtype=bool))
            self.cache[node_id] = series
        needed = mask & ~series.ready
        if not needed.any():
            return series.values
        if node_id in self.active:
            raise SimulationError(node_id, "Cycle detected")
        self.active.add(node_id)
        node = self.nodes[node_id]
        kind = node.get("type")
        data = node.get("data", {})
        inputs = node.get("inputs", {})

        def arg(name: str, selected: NDArray[np.bool_] = needed) -> NDArray[np.float64]:
            if name not in inputs:
                raise SimulationError(node_id, f"Missing input: {name}")
            return self.evaluate(inputs[name], selected)

        try:
            n = int(needed.sum())
            with np.errstate(all="ignore"):
                if kind == "constant":
                    result = np.full(n, float(data["value"]))
                elif kind == "state":
                    key = str(data["name"])
                    if key not in self.state:
                        raise SimulationError(node_id, f"Unknown state: {key}")
                    result = self.state[key][needed]
                elif kind == "iteration":
                    if self.iteration is None:
                        raise SimulationError(
                            node_id, "Iteration number is only available inside a time-loop step graph"
                        )
                    result = np.full(n, self.iteration, dtype=float)
                elif kind in {"uniform", "normal", "exponential", "histogram"}:
                    # Sampling an entire node at once keeps a draw identical at every use.
                    all_values = self._draw(node_id, kind, data)
                    series.values[:] = all_values
                    series.ready[:] = True
                    result = all_values[needed]
                elif kind == "if":
                    condition = arg("condition")[needed] != 0
                    yes_mask = needed.copy()
                    no_mask = needed.copy()
                    yes_mask[needed] = condition
                    no_mask[needed] = ~condition
                    result = np.empty(n)
                    if yes_mask.any():
                        result[condition] = arg("then", yes_mask)[yes_mask]
                    if no_mask.any():
                        result[~condition] = arg("else", no_mask)[no_mask]
                elif kind in {"add", "multiply"}:
                    input_count = data.get("inputCount", 2)
                    if type(input_count) is not int or not 2 <= input_count <= 10:
                        raise SimulationError(node_id, "Input count must be an integer from 2 to 10")
                    operation = np.add if kind == "add" else np.multiply
                    connected = [chr(ord("a") + index) for index in range(input_count)
                                 if chr(ord("a") + index) in inputs]
                    if connected:
                        result = arg(connected[0])[needed]
                        for name in connected[1:]:
                            result = operation(result, arg(name)[needed])
                    else:
                        result = np.full(n, 0.0 if kind == "add" else 1.0)
                elif kind in {"subtract", "divide", "power",
                              "lt", "lte", "gt", "gte", "eq", "and", "or"}:
                    a, b = arg("a")[needed], arg("b")[needed]
                    operations = {
                        "subtract": np.subtract, "divide": np.divide, "power": np.power, "lt": np.less,
                        "lte": np.less_equal, "gt": np.greater, "gte": np.greater_equal,
                        "eq": np.equal, "and": np.logical_and, "or": np.logical_or,
                    }
                    result = operations[kind](a, b).astype(float)
                elif kind == "not":
                    result = np.logical_not(arg("value")[needed]).astype(float)
                elif kind == "loop":
                    result = self._loop(node_id, node, needed)
                elif kind == "loop_value":
                    loop_id = inputs.get("loop")
                    if not loop_id or self.nodes.get(loop_id, {}).get("type") != "loop":
                        raise SimulationError(node_id, "A loop input is required")
                    self.evaluate(loop_id, needed)
                    name = str(data["name"])
                    if name not in self.loops[loop_id]:
                        raise SimulationError(node_id, f"Unknown loop state: {name}")
                    result = self.loops[loop_id][name].values[needed]
                elif kind == "output":
                    result = arg("value")[needed]
                else:
                    raise SimulationError(node_id, f"Unknown node type: {kind}")
            if not np.isfinite(result).all():
                raise SimulationError(node_id, "Calculation produced a non-finite value")
            series.values[needed] = result
            series.ready[needed] = True
            return series.values
        except (KeyError, TypeError, ValueError, OverflowError) as exc:
            if isinstance(exc, SimulationError):
                raise
            raise SimulationError(node_id, str(exc)) from exc
        finally:
            self.active.remove(node_id)

    def _loop(
        self, node_id: str, node: dict[str, Any], needed: NDArray[np.bool_]
    ) -> NDArray[np.float64]:
        data, inputs = node.get("data", {}), node.get("inputs", {})
        steps = data["steps"]
        if not isinstance(steps, int) or isinstance(steps, bool) or not 0 <= steps <= 1000:
            raise SimulationError(node_id, "Steps must be an integer between 0 and 1000")
        definitions = data["states"]
        if not isinstance(definitions, list) or not definitions:
            raise SimulationError(node_id, "At least one state is required")
        names = [entry["name"] for entry in definitions]
        if len(set(names)) != len(names) or data["result"] not in names:
            raise SimulationError(node_id, "Invalid loop state names or result")
        states: dict[str, NDArray[np.float64]] = {}
        for entry in definitions:
            name = entry["name"]
            if name not in inputs:
                raise SimulationError(node_id, f"Missing initial state: {name}")
            states[name] = self.evaluate(inputs[name], needed).copy()
        def capture(step: int) -> None:
            if self.timeline_sink is not None:
                for name in names:
                    self.timeline_sink(node_id, name, step, states[name][needed])

        capture(0)
        for step in range(1, steps + 1):
            body = Graph(data["body"], self.count, self.rng, states, iteration=step)
            states = {
                entry["name"]: body.evaluate(entry["output"], needed).copy()
                for entry in definitions
            }
            capture(step)
        saved = self.loops.setdefault(node_id, {})
        for name, value in states.items():
            series = saved.setdefault(
                name, Series(np.empty(self.count), np.zeros(self.count, dtype=bool))
            )
            series.values[needed] = value[needed]
            series.ready[needed] = True
        return states[data["result"]][needed]

    def _draw(self, node_id: str, kind: str, data: dict[str, Any]) -> NDArray[np.float64]:
        if kind == "uniform":
            low, high = float(data["min"]), float(data["max"])
            if not np.isfinite([low, high]).all() or low >= high:
                raise SimulationError(node_id, "Uniform minimum must be less than maximum")
            return self.rng.uniform(low, high, self.count)
        if kind == "normal":
            mean, std = float(data["mean"]), float(data["std"])
            if not np.isfinite([mean, std]).all() or std <= 0:
                raise SimulationError(node_id, "Standard deviation must be positive")
            return self.rng.normal(mean, std, self.count)
        if kind == "exponential":
            mean = float(data["mean"])
            if not np.isfinite(mean) or mean <= 0:
                raise SimulationError(node_id, "Exponential mean must be positive")
            return self.rng.exponential(mean, self.count)
        low, high = float(data["min"]), float(data["max"])
        weights = np.asarray(data["weights"], dtype=float)
        if (not np.isfinite([low, high]).all() or low >= high or weights.shape != (5,)
                or not np.isfinite(weights).all() or (weights < 0).any()
                or not np.isfinite(weights.sum()) or weights.sum() <= 0):
            raise SimulationError(node_id, "Invalid histogram bounds or weights")
        bins = self.rng.choice(5, size=self.count, p=weights / weights.sum())
        return low + (bins + self.rng.random(self.count)) * ((high - low) / 5)


def simulate_details(
    graph: dict[str, Any], count: int, seed: int | None = None
) -> tuple[dict[str, NDArray[np.float64]], dict[str, Any]]:
    if not 1 <= count <= 1_000_000:
        raise ValueError("Sample count must be between 1 and 1,000,000")
    actual_seed = seed if seed is not None else secrets.randbits(53)
    prototype = Graph(graph, 0, np.random.default_rng(actual_seed))
    outputs = [node for node in prototype.nodes.values() if node.get("type") == "output"]
    if not outputs:
        raise ValueError("At least one output node is required")
    values = {node["id"]: np.empty(count) for node in outputs}
    ranges: dict[tuple[str, str, int], tuple[float, float, int, float]] = {}

    def collect_ranges(loop: str, name: str, step: int, chunk: NDArray[np.float64]) -> None:
        key = (loop, name, step)
        low, high, size, mean = ranges.get(key, (float("inf"), float("-inf"), 0, 0.0))
        chunk_size = len(chunk)
        total_size = size + chunk_size
        combined_mean = mean * (size / total_size) + float(np.mean(chunk)) * (chunk_size / total_size)
        ranges[key] = (
            min(low, float(chunk.min())), max(high, float(chunk.max())),
            total_size, combined_mean,
        )

    def run_pass(sink: Callable[[str, str, int, NDArray[np.float64]], None], save: bool) -> None:
        rng = np.random.default_rng(actual_seed)
        for offset in range(0, count, 25_000):
            size = min(25_000, count - offset)
            engine = Graph(graph, size, rng, timeline_sink=sink)
            mask = np.ones(size, dtype=bool)
            for output in outputs:
                chunk = engine.evaluate(output["id"], mask)
                if save:
                    values[output["id"]][offset:offset + size] = chunk

    run_pass(collect_ranges, True)
    histograms: dict[tuple[str, str, int], tuple[NDArray[np.int64], NDArray[np.float64]]] = {}
    for key, (low, high, _, _) in ranges.items():
        with np.errstate(all="ignore"):
            edges = np.histogram_bin_edges(np.array([low, high]), bins=40)
        if not np.isfinite(edges).all():
            raise SimulationError(key[0], "Cannot plot values with this numeric range")
        histograms[key] = (np.zeros(40, dtype=np.int64), edges)

    def collect_histogram(loop: str, name: str, step: int, chunk: NDArray[np.float64]) -> None:
        counts, edges = histograms[(loop, name, step)]
        counts += np.histogram(chunk, bins=edges)[0]

    if ranges:
        run_pass(collect_histogram, False)

    timelines: dict[str, Any] = {}

    def estimate_median(counts: NDArray[np.int64], edges: NDArray[np.float64], sample_count: int) -> float:
        if sample_count == 0:
            raise ValueError("Cannot estimate a median from an empty sample")
        cumulative = np.cumsum(counts)
        bin_index = min(int(np.searchsorted(cumulative, sample_count / 2, side="left")), len(counts) - 1)
        previous = int(cumulative[bin_index - 1]) if bin_index else 0
        bin_count = int(counts[bin_index])
        if bin_count == 0:
            return float(edges[bin_index])
        fraction = min(1.0, max(0.0, (sample_count / 2 - previous) / bin_count))
        return float(edges[bin_index] + fraction * (edges[bin_index + 1] - edges[bin_index]))

    for output in outputs:
        source_id = output.get("inputs", {}).get("value")
        source = prototype.nodes.get(source_id, {})
        if source.get("type") == "loop":
            loop_id = source_id
            name = source.get("data", {}).get("result")
        elif source.get("type") == "loop_value":
            loop_id = source.get("inputs", {}).get("loop")
            name = source.get("data", {}).get("name")
        else:
            continue
        matching = sorted((key for key in ranges if key[0] == loop_id and key[1] == name), key=lambda key: key[2])
        if matching:
            timelines[output["id"]] = [{
                "step": key[2], "samples": ranges[key][2],
                "counts": histograms[key][0].tolist(), "edges": histograms[key][1].tolist(),
                "mean": ranges[key][3],
                "median": ranges[key][0] if ranges[key][0] == ranges[key][1] else estimate_median(
                    histograms[key][0], histograms[key][1], ranges[key][2]
                ),
            } for key in matching]
    return values, timelines


def simulate(graph: dict[str, Any], count: int, seed: int | None = None) -> dict[str, NDArray[np.float64]]:
    return simulate_details(graph, count, seed)[0]
