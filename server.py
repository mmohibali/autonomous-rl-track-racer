import asyncio
import json
import time
import traceback
from collections import deque
import numpy as np
import torch
from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from stable_baselines3 import PPO
from env import TrackRacerEnv

app = FastAPI(title="Autonomous Track Racer 3D Telemetry Server")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


def _json_default(obj):
    if isinstance(obj, np.bool_):
        return bool(obj)
    if isinstance(obj, np.integer):
        return int(obj)
    if isinstance(obj, np.floating):
        return float(obj)
    if isinstance(obj, np.ndarray):
        return obj.tolist()
    raise TypeError(f"Object of type {type(obj).__name__} is not JSON serializable")


def dumps_safe(payload) -> str:
    return json.dumps(payload, default=_json_default)


class TelemetryAgent:
    """Runs one PPO checkpoint inside TrackRacerEnv with live PyTorch hooks & RL telemetry."""

    def __init__(self, agent_id, label, model_path, color, deterministic=True, track_name="chicane"):
        self.id = agent_id
        self.label = label
        self.color = color
        self.deterministic = deterministic
        self.env = TrackRacerEnv(track_name=track_name, max_steps=20000)
        self.model = PPO.load(model_path, device="cpu")

        self.weights = []
        self.hook_outputs = []
        self._register_hooks()

        self.obs, _ = self.env.reset(seed=42)
        self.action = np.zeros(2, dtype=np.float32)
        self.activations = []
        self.crashes = 0
        self.crashed_this_frame = False
        self.last_crash_pos = None

        self.step_reward = 0.0
        self.ep_return = 0.0
        self.sim_time = 0.0
        self.lap_steps = 0
        self.last_lap_time = None
        self.just_completed_lap_timer = 0
        self.prev_laps = 0
        self.event_cooldown = 0
        self.last_event_label = ""
        self.reward_events = deque(maxlen=6)

    def _register_hooks(self):
        policy_net = self.model.policy.mlp_extractor.policy_net
        for layer in policy_net:
            if isinstance(layer, torch.nn.Linear):
                self.weights.append(layer.weight.detach().cpu().numpy().tolist())
            elif isinstance(layer, torch.nn.Tanh):
                def _hook(module, inp, out):
                    self.hook_outputs.append(out.detach().cpu().numpy().flatten().tolist())
                layer.register_forward_hook(_hook)
        self.weights.append(self.model.policy.action_net.weight.detach().cpu().numpy().tolist())

    def _push_event(self, delta: float, label: str):
        self.last_event_label = label
        self.reward_events.appendleft({
            "delta": round(float(delta), 2),
            "label": label,
            "t": round(float(self.sim_time), 1),
        })

    def set_track(self, track_name, seed=None):
        self.env.set_track(track_name, seed=seed)
        self.crashes = 0
        self.last_crash_pos = None
        self.last_lap_time = None
        self.reward_events.clear()
        self.sim_time = 0.0
        self.reset(keep_track=True)

    def reset(self, keep_track=True):
        saved_track = self.env.track
        self.obs, _ = self.env.reset(seed=42)
        if keep_track:
            self.env.track = saved_track
            self.env.car.reset(
                saved_track.start_pos[0],
                saved_track.start_pos[1],
                saved_track.start_angle,
            )
            self.obs = self.env._get_obs()
        self.crashed_this_frame = False
        self.step_reward = 0.0
        self.ep_return = 0.0
        self.lap_steps = 0
        self.prev_laps = int(self.env.laps)
        self.just_completed_lap_timer = 0
        self.event_cooldown = 0

    def step(self):
        self.hook_outputs.clear()
        action, _ = self.model.predict(self.obs, deterministic=self.deterministic)
        self.action = action
        self.activations = (
            [self.obs.tolist()]
            + list(self.hook_outputs)
            + [action.tolist()]
        )

        obs, reward, terminated, truncated, info = self.env.step(action)
        self.obs = obs
        self.step_reward = float(reward)
        self.ep_return += self.step_reward
        self.sim_time += 1.0 / 60.0
        self.lap_steps += 1
        self.crashed_this_frame = False

        if self.just_completed_lap_timer > 0:
            self.just_completed_lap_timer -= 1
        if self.event_cooldown > 0:
            self.event_cooldown -= 1

        car = self.env.car
        speed_kmh = int(max(0.0, float(car.v_forward)) * 0.65)
        drifting = abs(float(car.v_lateral)) > 25.0 and abs(float(car.v_forward)) > 90.0
        steer_abs = abs(float(self.action[0]))
        cur_laps = int(self.env.laps)

        # Varied, semantic reward event feed (throttled so identical labels never spam)
        if cur_laps > self.prev_laps:
            self.last_lap_time = round(self.lap_steps / 60.0, 2)
            self.lap_steps = 0
            self.prev_laps = cur_laps
            self.just_completed_lap_timer = 150
            self._push_event(self.step_reward, f"Lap {cur_laps} finished ({self.last_lap_time:.2f}s)")
            self.event_cooldown = 28
        elif terminated or truncated:
            if info.get("crashed", False):
                self.crashes += 1
                self.crashed_this_frame = True
                self.last_crash_pos = [round(float(car.x), 2), round(float(car.y), 2)]
                self._push_event(-25.0, "Barrier impact")
            elif truncated:
                self._push_event(-25.0, "Episode timeout")
            self.reset(keep_track=True)
            return
        elif self.event_cooldown == 0:
            if float(car.v_forward) < 25.0:
                self._push_event(-0.25, "Anti-stall penalty")
                self.event_cooldown = 32
            elif self.step_reward >= 1.6:
                if drifting:
                    label = f"Apex drift gate ({speed_kmh} km/h)"
                elif speed_kmh >= 195:
                    label = f"High-speed gate ({speed_kmh} km/h)"
                elif steer_abs > 0.3:
                    label = "Technical chicane gate"
                else:
                    label = "Sector checkpoint cleared"
                if label != self.last_event_label:
                    self._push_event(self.step_reward, label)
                    self.event_cooldown = 26
            elif drifting and self.step_reward > 0.05 and self.last_event_label != "Controlled apex slip":
                self._push_event(self.step_reward, "Controlled apex slip")
                self.event_cooldown = 32
            elif speed_kmh >= 205 and steer_abs < 0.15 and self.last_event_label != "Full-throttle straight":
                self._push_event(self.step_reward, "Full-throttle straight")
                self.event_cooldown = 34

    def _compute_intent(self, car, ray_dists):
        speed_kmh = int(max(0.0, float(car.v_forward)) * 0.65)
        steer = float(self.action[0])
        throt = float(self.action[1])
        drifting = abs(float(car.v_lateral)) > 25.0 and abs(float(car.v_forward)) > 90.0

        if speed_kmh < 8:
            return "Launching from standstill · applying throttle."

        front_m = round(float(ray_dists[4]) * 0.1, 1) if len(ray_dists) == 9 else 20.0
        turn_dir = "right" if steer > 0.14 else "left" if steer < -0.14 else "straight"

        if drifting:
            return f"Apex {turn_dir} · {front_m}m clearance · controlled drift at {speed_kmh} km/h."
        if throt < -0.1:
            return f"Braking zone ({front_m}m wall) · trail-braking {turn_dir}."
        if turn_dir != "straight":
            return f"Cornering {turn_dir} · {front_m}m ahead · holding racing line."
        return f"Straightaway · {front_m}m clear · full throttle ({speed_kmh} km/h)."

    def _compute_progress_pct(self, car):
        cl = self.env.track.centerline
        diffs = cl - np.array([float(car.x), float(car.y)])
        idx = int(np.argmin(diffs[:, 0] ** 2 + diffs[:, 1] ** 2))
        return round((idx / max(1, len(cl))) * 100.0, 1)

    def serialize_state(self):
        car = self.env.car
        ray_dists = getattr(self.env, "last_ray_dists", [])
        ray_endpoints = getattr(self.env, "last_ray_endpoints", [])
        return {
            "id": self.id,
            "label": self.label,
            "color": self.color,
            "x": round(float(car.x), 2),
            "y": round(float(car.y), 2),
            "angle": round(float(car.angle), 4),
            "speed_kmh": int(max(0.0, float(car.v_forward)) * 0.65),
            "v_forward": round(float(car.v_forward), 2),
            "v_lateral": round(float(car.v_lateral), 2),
            "steer": round(float(self.action[0]), 3),
            "throttle": round(float(self.action[1]), 3),
            "laps": int(self.env.laps),
            "crashes": int(self.crashes),
            "crashed_now": bool(self.crashed_this_frame),
            "last_crash_pos": self.last_crash_pos,
            "drifting": bool(abs(float(car.v_lateral)) > 25.0 and abs(float(car.v_forward)) > 90.0),
            "step_reward": round(float(self.step_reward), 3),
            "ep_return": round(float(self.ep_return), 1),
            "lap_time": round(self.lap_steps / 60.0, 2),
            "last_lap_time": self.last_lap_time,
            "just_completed_lap": bool(self.just_completed_lap_timer > 0),
            "progress_pct": self._compute_progress_pct(car),
            "intent": self._compute_intent(car, ray_dists),
            "reward_events": list(self.reward_events),
            "ray_dists": [round(float(d), 1) for d in ray_dists],
            "ray_endpoints": [
                [round(float(pt[0]), 2), round(float(pt[1]), 2)]
                for pt in ray_endpoints
            ],
            "activations": self.activations,
        }


def serialize_track(track):
    return {
        "name": track.name,
        "width": float(track.width),
        "centerline": [[round(float(p[0]), 2), round(float(p[1]), 2)] for p in track.centerline],
        "inner_wall": [[round(float(p[0]), 2), round(float(p[1]), 2)] for p in track.inner_wall],
        "outer_wall": [[round(float(p[0]), 2), round(float(p[1]), 2)] for p in track.outer_wall],
        "tangents": [[round(float(p[0]), 4), round(float(p[1]), 4)] for p in track.tangents],
    }


@app.websocket("/ws")
async def telemetry_stream(websocket: WebSocket):
    await websocket.accept()
    current_track = "chicane"
    paused = False
    sim_speed = 1

    agents = [
        TelemetryAgent("gen_1", "GEN 1 (2k)", "models/gen_1.zip", "#f43f5e", deterministic=False, track_name=current_track),
        TelemetryAgent("gen_100", "GEN 100 (100k)", "models/gen_100.zip", "#f59e0b", deterministic=True, track_name=current_track),
        TelemetryAgent("gen_500", "GEN 500 (Final)", "models/gen_500.zip", "#10b981", deterministic=True, track_name=current_track),
    ]

    await websocket.send_text(dumps_safe({
        "type": "init",
        "track": serialize_track(agents[2].env.track),
        "weights": {a.id: a.weights for a in agents},
    }))

    async def listen_commands():
        nonlocal current_track, paused, sim_speed
        try:
            while True:
                raw = await websocket.receive_text()
                msg = json.loads(raw)
                cmd = msg.get("cmd")

                if cmd == "pause":
                    paused = not paused if msg.get("value") is None else bool(msg["value"])
                elif cmd == "set_speed":
                    spd = int(msg.get("speed", 1))
                    if spd in (1, 2, 4):
                        sim_speed = spd
                elif cmd == "reset":
                    for a in agents:
                        a.crashes = 0
                        a.last_crash_pos = None
                        a.last_lap_time = None
                        a.reward_events.clear()
                        a.sim_time = 0.0
                        a.reset(keep_track=True)
                elif cmd == "set_track":
                    track_name = msg.get("track", "chicane")
                    if track_name in ("oval", "circuit", "chicane", "random"):
                        current_track = track_name
                        req_seed = msg.get("seed")
                        if track_name == "random":
                            seed = int(req_seed) if req_seed is not None else int(np.random.randint(0, 1_000_000))
                        else:
                            seed = None
                        for a in agents:
                            a.set_track(track_name, seed=seed)
                        await websocket.send_text(dumps_safe({
                            "type": "track",
                            "track": serialize_track(agents[2].env.track),
                        }))
        except WebSocketDisconnect:
            pass
        except asyncio.CancelledError:
            pass
        except Exception:
            traceback.print_exc()

    listener = asyncio.create_task(listen_commands())

    try:
        dt = 1.0 / 60.0
        while True:
            t0 = time.perf_counter()
            if not paused:
                for _ in range(sim_speed):
                    for a in agents:
                        a.step()

            payload = {
                "type": "frame",
                "paused": paused,
                "sim_speed": sim_speed,
                "track_name": current_track,
                "agents": [a.serialize_state() for a in agents],
            }
            await websocket.send_text(dumps_safe(payload))

            elapsed = time.perf_counter() - t0
            await asyncio.sleep(max(0.001, dt - elapsed))
    except WebSocketDisconnect:
        pass
    except Exception:
        traceback.print_exc()
    finally:
        listener.cancel()


if __name__ == "__main__":
    import uvicorn
    uvicorn.run("server:app", host="127.0.0.1", port=8000, reload=False)