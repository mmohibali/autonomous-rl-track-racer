import glob
import json
import os
import numpy as np
from stable_baselines3 import PPO
from env import TrackRacerEnv


def extract_tensorboard_curve(log_root="logs/ppo_racer"):
    """Reads real rollout/ep_rew_mean & ep_len_mean from local TensorBoard event files."""
    event_files = sorted(
        glob.glob(os.path.join(log_root, "**", "events.out.tfevents.*"), recursive=True)
    )
    if not event_files:
        return []

    try:
        from tensorboard.backend.event_processing.event_accumulator import EventAccumulator
    except ImportError:
        print("Warning: tensorboard package not found; skipping curve extraction.")
        return []

    rew_by_step = {}
    len_by_step = {}

    for ef in event_files:
        ea = EventAccumulator(ef, size_guidance={"scalars": 0})
        ea.Reload()
        tags = ea.Tags().get("scalars", [])
        if "rollout/ep_rew_mean" in tags:
            for e in ea.Scalars("rollout/ep_rew_mean"):
                rew_by_step[int(e.step)] = float(e.value)
        if "rollout/ep_len_mean" in tags:
            for e in ea.Scalars("rollout/ep_len_mean"):
                len_by_step[int(e.step)] = float(e.value)

    steps = sorted(rew_by_step.keys())
    if not steps:
        return []

    # Downsample cleanly to ~140 points for smooth SVG animation
    stride = max(1, len(steps) // 140)
    sampled = steps[::stride]
    if sampled[-1] != steps[-1]:
        sampled.append(steps[-1])

    return [
        {
            "step": int(s),
            "reward": round(rew_by_step[s], 1),
            "ep_len": round(len_by_step.get(s, 0.0), 1),
        }
        for s in sampled
    ]


def eval_model_on_seed(model, seed, max_steps=1600):
    env = TrackRacerEnv(track_name="random", max_steps=max_steps)
    env.set_track("random", seed=seed)
    saved_track = env.track

    obs, _ = env.reset(seed=seed)
    env.track = saved_track
    env.car.reset(saved_track.start_pos[0], saved_track.start_pos[1], saved_track.start_angle)
    obs = env._get_obs()

    crashed = False
    speeds = []
    lap_steps = None

    for step in range(1, max_steps + 1):
        action, _ = model.predict(obs, deterministic=True)
        obs, _, terminated, truncated, info = env.step(action)
        speeds.append(max(0.0, float(env.car.v_forward)) * 0.65)

        if env.laps >= 1 and lap_steps is None:
            lap_steps = step
            break

        if terminated or truncated:
            crashed = bool(info.get("crashed", False))
            break

    return {
        "completed_lap": bool(env.laps >= 1),
        "crashed": crashed,
        "avg_speed_kmh": round(float(np.mean(speeds)) if speeds else 0.0, 1),
        "lap_time_s": round(lap_steps / 60.0, 2) if lap_steps else None,
        "steps_survived": step,
    }


def run_benchmark(num_circuits=50):
    print(f"Loading models and evaluating across {num_circuits} unseen random circuits...")
    gen_100 = PPO.load("models/gen_100.zip", device="cpu")
    gen_500 = PPO.load("models/gen_500.zip", device="cpu")

    g100_results = []
    g500_results = []
    featured_seed = None

    for i in range(num_circuits):
        seed = 2026 + i * 17
        r100 = eval_model_on_seed(gen_100, seed)
        r500 = eval_model_on_seed(gen_500, seed)
        g100_results.append(r100)
        g500_results.append(r500)

        # Pick a dramatic, honest demo track where Gen 100 crashes quickly while Gen 500 nails a clean lap
        if (
            featured_seed is None
            and r100["crashed"]
            and not r100["completed_lap"]
            and r100["steps_survived"] < 320
            and r500["completed_lap"]
            and not r500["crashed"]
        ):
            featured_seed = seed

        if (i + 1) % 10 == 0:
            print(f"  Evaluated {i + 1}/{num_circuits} circuits...")

    def summarize(rows):
        laps_pct = round(100.0 * sum(r["completed_lap"] for r in rows) / len(rows), 1)
        crash_pct = round(100.0 * sum(r["crashed"] for r in rows) / len(rows), 1)
        avg_spd = round(float(np.mean([r["avg_speed_kmh"] for r in rows])), 1)
        lap_times = [r["lap_time_s"] for r in rows if r["lap_time_s"] is not None]
        avg_lap = round(float(np.mean(lap_times)), 2) if lap_times else None
        return {
            "completion_pct": laps_pct,
            "crash_pct": crash_pct,
            "avg_speed_kmh": avg_spd,
            "avg_lap_time_s": avg_lap,
        }

    curve = extract_tensorboard_curve()
    output = {
        "num_circuits": num_circuits,
        "featured_unseen_seed": featured_seed or 2026,
        "gen_100": summarize(g100_results),
        "gen_500": summarize(g500_results),
        "training_curve": curve,
    }

    os.makedirs("viewer/public", exist_ok=True)
    out_path = os.path.join("viewer", "public", "story_data.json")
    with open(out_path, "w", encoding="utf-8") as f:
        json.dump(output, f, indent=2)

    print("\n=== 50 Unseen Circuits Benchmark Complete ===")
    print(f"Gen 100 (100k steps): {output['gen_100']}")
    print(f"Gen 500 (Final PPO):  {output['gen_500']}")
    print(f"Featured demo seed:   {output['featured_unseen_seed']}")
    print(f"Curve points saved:   {len(curve)} -> {out_path}")


if __name__ == "__main__":
    run_benchmark(50)