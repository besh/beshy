"""What an AI run used, read from the log its own CLI wrote (agent_stream.jsonl)."""
import json, os

LOG, KEPT = "agent_stream.jsonl", "usage.json"
KEYS = ("runs", "input", "cached", "output", "total", "cost", "priced")
_known = {}     # run folder -> usage, or None when the log holds none


def _add(u, ev):
    g = ev.get("usage") or {}
    if ev.get("type") == "result":              # Claude: one per run. modelUsage includes helpers it started.
        ms = list((ev.get("modelUsage") or {}).values())
        if ms:
            new = sum(m.get("inputTokens", 0) + m.get("cacheCreationInputTokens", 0) for m in ms)
            cached = sum(m.get("cacheReadInputTokens", 0) for m in ms)
            out = sum(m.get("outputTokens", 0) for m in ms)
        else:
            new = g.get("input_tokens", 0) + g.get("cache_creation_input_tokens", 0)
            cached, out = g.get("cache_read_input_tokens", 0), g.get("output_tokens", 0)
        if ev.get("total_cost_usd") is not None:
            u["cost"] += ev["total_cost_usd"]
            u["priced"] += 1
    elif ev.get("type") == "turn.completed":    # Codex: input_tokens includes the cached ones, and there is no price
        cached, out = g.get("cached_input_tokens", 0), g.get("output_tokens", 0)
        new = g.get("input_tokens", 0) - cached
    else:
        return
    u["runs"] += 1
    u["input"] += new
    u["cached"] += cached
    u["output"] += out


def count(d):
    """Reads the run's log, which can be megabytes, and keeps the answer in usage.json beside it."""
    log, kept = os.path.join(d, LOG), os.path.join(d, KEPT)
    if not os.path.exists(log):
        return None
    u = None
    if os.path.exists(kept) and os.path.getmtime(kept) >= os.path.getmtime(log):
        try:
            with open(kept, encoding="utf8") as f:
                u = json.load(f)
        except ValueError:
            pass
    if not u:
        u = dict.fromkeys(KEYS, 0)
        with open(log, encoding="utf8", errors="replace") as f:
            for line in f:
                if '"turn.completed"' in line or '"total_cost_usd"' in line:
                    try:
                        _add(u, json.loads(line))
                    except ValueError:
                        pass
        u["total"] = u["input"] + u["cached"] + u["output"]
        u["cost"] = round(u["cost"], 4)
        with open(kept, "w", encoding="utf8") as f:
            json.dump(u, f)
    _known[d] = u if u["runs"] else None
    return _known[d]


def of(d):
    """What count() found for this folder, None when nothing is known (yet). Quick: called on every listing."""
    return _known.get(d) if os.path.exists(os.path.join(d, LOG)) else None


def run_dirs(asset_dir):
    """Every folder an AI run of an asset worked in: versions, failed or stopped runs, and suggested notes."""
    for sub in ("versions", "failed", "critiques"):
        root = os.path.join(asset_dir, sub)
        if os.path.isdir(root):
            for n in os.listdir(root):
                yield os.path.join(root, n)


def of_asset(asset_dir):
    us = [u for u in map(of, run_dirs(asset_dir)) if u]
    return {k: round(sum(u[k] for u in us), 4) for k in KEYS} if us else None


def count_all(assets, log):
    """At start-up: every finished run in the library, including those from before Beshy counted tokens."""
    for aid in os.listdir(assets):
        for d in run_dirs(os.path.join(assets, aid)):
            try:
                if not os.path.exists(os.path.join(d, "job.json")):
                    count(d)
            except Exception as e:
                log("could not count tokens in", d, e)
