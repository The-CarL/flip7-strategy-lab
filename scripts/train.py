"""Fit matching tree and neural policies for the two continuation targets."""

import argparse
from copy import deepcopy
import gzip
import hashlib
import json
from pathlib import Path

import numpy as np
from sklearn.neural_network import MLPRegressor
from sklearn.preprocessing import StandardScaler
from sklearn.tree import DecisionTreeRegressor
from threadpoolctl import threadpool_limits


def read_examples(path):
    reader = gzip.open if path.suffix == ".gz" else open
    with reader(path, "rt", encoding="utf-8") as stream:
        return json.load(stream)


def split_by_match(examples, seed):
    seeds = np.array(sorted({example["seed"] for example in examples}))
    np.random.default_rng(seed).shuffle(seeds)
    train_end, validation_end = int(len(seeds) * 0.8), int(len(seeds) * 0.9)
    groups = [set(group) for group in np.split(seeds, [train_end, validation_end])]
    return [[example for example in examples if example["seed"] in group] for group in groups]


def flatten(examples, objective):
    rows = [row for example in examples for row in example["rows"]]
    x = np.array([row["input"] for row in rows], dtype=np.float64)
    target = []
    for example in examples:
        values = np.array([row[objective] for row in example["rows"]], dtype=np.float64)
        centered = values - values.mean()
        target.extend(centered / 30 if objective == "round" else centered)
    return x, np.array(target)


def fit_mlp(train_x, train_y, validation_x, validation_y, seed):
    model = MLPRegressor(
        hidden_layer_sizes=(32, 16), activation="relu", solver="adam", alpha=0.002,
        learning_rate_init=0.001, batch_size=256, random_state=seed,
    )
    best, best_loss, best_epoch = None, np.inf, 0
    for epoch in range(1, 81):
        model.partial_fit(train_x, train_y)
        loss = np.mean((model.predict(validation_x) - validation_y) ** 2)
        if loss < best_loss - 1e-7:
            best, best_loss, best_epoch = deepcopy(model), loss, epoch
        if epoch - best_epoch >= 10:
            break
    return best, best_epoch


def measure(examples, target, prediction):
    directions = [row["kind"] for row in examples]
    sizes = [len(row["rows"]) for row in examples]
    offset = 0
    counts = {"all": [], "turn": [], "target": []}
    for kind, size in zip(directions, sizes, strict=True):
        group = slice(offset, offset + size)
        offset += size
        values = target[group]
        if np.ptp(values) < 1e-10:
            continue
        choice = np.argmax(prediction[group])
        regret = float(values.max() - values[choice])
        counts["all"].append(regret)
        counts["turn" if kind == "turn" else "target"].append(regret)
    return {
        "mse": float(np.mean((target - prediction) ** 2)),
        **{
            kind: {
                "decisions": len(regrets),
                "best_action_rate": float(np.mean(np.array(regrets) < 1e-10)) if regrets else None,
                "mean_regret": float(np.mean(regrets)) if regrets else None,
            }
            for kind, regrets in counts.items()
        },
    }


def export_tree(model):
    tree = model.tree_
    return {
        "type": "tree", "left": tree.children_left.tolist(), "right": tree.children_right.tolist(),
        "feature": tree.feature.tolist(), "threshold": tree.threshold.tolist(),
        "value": tree.value[:, 0, 0].tolist(),
    }


def export_mlp(model, scaler):
    return {
        "type": "mlp", "mean": scaler.mean_.tolist(), "scale": scaler.scale_.tolist(),
        "weights": [weights.tolist() for weights in model.coefs_],
        "biases": [bias.tolist() for bias in model.intercepts_],
    }


def write_json(path, content):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(content, separators=(",", ":")) + "\n", encoding="utf-8")


def train(source, seed):
    examples = source["examples"]
    if len({example["seed"] for example in examples}) < 10:
        raise ValueError("At least ten source matches are needed for grouped splits.")
    fit, validation, test = split_by_match(examples, seed)
    stats = {
        "fit_seed": seed,
        "data": {key: source[key] for key in ["seed", "matches", "worlds"]},
        "splits": {
            name: {
                "matches": len({example["seed"] for example in subset}),
                "decisions": len(subset),
                "actions": sum(len(example["rows"]) for example in subset),
            }
            for name, subset in zip(["train", "validation", "test"], [fit, validation, test], strict=True)
        },
        "continuations": sum(len(example["rows"]) * source["worlds"] for example in examples),
        "models": {},
    }
    models, fixtures = {}, []
    for objective in ["round", "match"]:
        train_x, train_y = flatten(fit, objective)
        validation_x, validation_y = flatten(validation, objective)
        test_x, test_y = flatten(test, objective)
        scaler = StandardScaler().fit(train_x)
        tree = DecisionTreeRegressor(max_depth=9, min_samples_leaf=45, random_state=seed)
        tree.fit(train_x, train_y)
        mlp, epoch = fit_mlp(scaler.transform(train_x), train_y,
                             scaler.transform(validation_x), validation_y, seed)
        for name, model, prediction, extra in [
            (f"tree-{objective}", export_tree(tree), tree.predict(test_x), {"nodes": tree.tree_.node_count}),
            (f"mlp-{objective}", export_mlp(mlp, scaler), mlp.predict(scaler.transform(test_x)), {"epoch": epoch}),
        ]:
            models[name] = model
            stats["models"][name] = {**extra, **measure(test, test_y, prediction)}
            for i in np.linspace(0, len(test_x) - 1, 8, dtype=int):
                fixtures.append({"name": name, "input": test_x[i].tolist(), "expected": float(prediction[i])})
    return {"features": source["features"], "models": models, "fixtures": fixtures}, stats


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", default="work/examples.json.gz", type=Path)
    parser.add_argument("--models", default="models/trained.json", type=Path)
    parser.add_argument("--report", default="reports/training.json", type=Path)
    parser.add_argument("--protocol", default="reports/protocol.json", type=Path)
    parser.add_argument("--seed", type=int)
    args = parser.parse_args()
    protocol = json.loads(args.protocol.read_text(encoding="utf-8"))
    seed = protocol["training"]["fitSeed"] if args.seed is None else args.seed
    with threadpool_limits(limits=1):
        artifact, stats = train(read_examples(args.input), seed)
    stats["source_sha256"] = hashlib.sha256(args.input.read_bytes()).hexdigest()
    write_json(args.models, artifact)
    args.report.parent.mkdir(parents=True, exist_ok=True)
    args.report.write_text(json.dumps(stats, indent=2) + "\n", encoding="utf-8")
    for name, metrics in stats["models"].items():
        print(f"{name}: {metrics['turn']['best_action_rate']:.1%} top Hit/Stay agreement on held-out positions")


if __name__ == "__main__":
    main()
