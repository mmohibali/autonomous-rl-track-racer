# Self-Learning Autonomous Track Racer — RL & 3D Telemetry Studio

An end-to-end **Autonomous Racing Simulator, Reinforcement Learning pipeline, and real-time 3D WebGL Telemetry Studio** built from scratch in Python, Gymnasium, Stable-Baselines3 (PPO), PyTorch, FastAPI, and React Three Fiber.

Watch an AI driver evolve from slamming into walls at random (**Gen 1**) to threading tight F1 chicanes at **225 km/h with controlled drifting** (**Gen 500**) and achieving **100% lap completion across 50 unseen procedural circuits** — with live PyTorch neural network activations and 9-ray LIDAR rendered in real time.

## 3D Telemetry Studio Showcase (54s Automated Documentary)

https://github.com/user-attachments/assets/3a64ee1f-321d-41b2-a15b-27a2d3f7da79

<details>
<summary><strong>Watch Original 2D Pygame Physics & Side-by-Side Evolution Demo</strong></summary>

<br />

https://github.com/user-attachments/assets/1cced6e6-2133-4c2c-8315-a1914ae467b1

</details>

---

## Key Engineering Highlights

- **Procedural Catmull-Rom Spline Tracks (`tracks.py`):** Generates smooth, non-intersecting closed circuits with automatic inner/outer wall offsets, centerline checkpoints, and a Fourier-harmonic **Random Track Generator** for testing zero-shot generalization.
- **2D Drift Physics & Vectorized 9-Ray LIDAR (`physics.py`):** Models local velocity decomposition (forward momentum vs. lateral tire slip) with twin rear-tire skid marks. All 9 LIDAR distance sensors intersect 160–280 wall segments in a single vectorized NumPy operation, sustaining **~1,100 FPS** on CPU.
- **Standard Gymnasium Interface & Automated Tests (`env.py`, `tests/`):** Full `gymnasium.Env` compliance validated via `stable_baselines3.common.env_checker.check_env` and a 7-test `pytest` suite covering observation bounds, deterministic seeding, and collision termination.
- **4-Stage Curriculum Learning + Domain Randomization (`train.py`):** Trains a compact `13 → 16 → 16 → 2` actor (paired with a `64 × 64` critic) progressively across **Oval → Circuit → Chicane → Mixed Chicane/Random** tracks.
- **Decoupled 60 FPS 3D Telemetry Studio (`server.py`, `viewer/`):** Streams real-time physics, 9-ray LIDAR endpoints, semantic reward events, and live PyTorch forward-hook activations over FastAPI WebSockets to a React Three Fiber studio featuring GPU-instanced Alpine scenery, unified Golden-Hour Day / Night GP lighting, 6 broadcast cameras (including F1 Halo T-Cam and auto-snapping Trackside Apex Cam), and an automated **54-second Story Director** mode.
- **Standalone 2D Neural Introspection (`showcase.py`):** Attaches PyTorch forward hooks to `mlp_extractor.policy_net` to visualize live neuron excitation/inhibition and weighted pathways at 60 FPS across three generations side-by-side in Pygame.

---

## Benchmarks, Training Progression & RL Lessons

### Zero-Shot Generalization (50 Unseen Procedural Circuits)
Evaluated head-to-head via `benchmark.py` across **50 unseen random Fourier circuits** with zero retraining (featured unseen Story demo: Seed `#2043`):

| Policy Checkpoint | Lap Completion | Crash Rate | Avg Speed | Avg Lap Time |
| :--- | :---: | :---: | :---: | :---: |
| **Gen 100** (100k steps — early curriculum) | `14.0%` | `86.0%` | `166.2 km/h` | `5.50 s` |
| **Gen 500** (966k steps — curriculum + domain randomization) | **`100.0%`** | **`0.0%`** | **`193.1 km/h`** | **`5.52 s`** |

### Curriculum Progression (Technical Chicane)

<p align="center">
  <img src="assets/reward_curve.png" alt="TensorBoard Curriculum Reward Curve" width="700">
</p>

| Generation | Training Stage | Chicane Laps | Chicane Crashes | Driving Behavior |
| :--- | :--- | :---: | :---: | :--- |
| **Gen 1** | 2k steps (Baseline) | 0 | 17 | Random steering/throttle; immediate wall crashes |
| **Gen 100** | 100k steps (Oval) | 0 | 56 | Masters wide ovals; oversteers on tight S-bends |
| **Gen 500** | 966k steps (Curriculum + Random) | **10+** | **1** | Smooth apex entry, 225 km/h controlled drifting, 100% completion on unseen tracks |

### Real-World RL Debugging Highlights
- **Eliminating Reward Hacking (Hairpin Stalling):** Early Chicane runs showed the agent braking to `0 km/h` before tight hairpins because timing out (`-10`) was cheaper than crashing (`-25`). Adding a per-frame `-0.25` anti-stall penalty and matching timeout penalties to crash penalties eliminated parking behavior completely.
- **Preventing Catastrophic Forgetting:** Training exclusively on random tracks after the Chicane degraded tight-corner performance. Switching fine-tuning to a **mixed vectorized environment (2× Chicane + 2× Random)** preserved unseen-track generalization while achieving **`9,161.6`** mean episode reward and **`1,997`-step** survival length.

---

## Quickstart

### 1. Clone & Install Python Environment
```bash
git clone [https://github.com/mmohibali/autonomous-rl-track-racer.git](https://github.com/mmohibali/autonomous-rl-track-racer.git)
cd autonomous-rl-track-racer
python -m venv venv

# Windows (PowerShell):
.\venv\Scripts\Activate.ps1
# macOS / Linux:
source venv/bin/activate

pip install -r requirements.txt
pip install fastapi "uvicorn[standard]" websockets
```

### 2. Launch the 3D WebGL Telemetry Studio (Recommended)
Pretrained checkpoints (`gen_1.zip`, `gen_100.zip`, `gen_500.zip`) are included in `models/`. Open two terminals:

**Terminal 1 — 60 Hz FastAPI Telemetry Server:**
```bash
python server.py
```

**Terminal 2 — React Three Fiber 3D Studio:**
```bash
cd viewer
npm install
npm run dev
```

Open **`http://localhost:5173`** (or **`http://localhost:5173/?autostory=1`** for clean fullscreen playback of the 54-second automated documentary).

| Key | 3D Studio Control |
| :--- | :--- |
| **`S`** | Launch / exit 54-second automated **Story Director** mode |
| **`1` / `2` / `3` / `4`** | Switch circuit: Oval / Circuit / Technical Chicane / Procedural Random |
| **`C`** | Cycle cameras: Chase / Trackside Apex / F1 Halo Cockpit / Heli / Map / Orbit |
| **`D`** | Toggle unified Alpine GP lighting: **Golden-Hour Day** ↔ **Night GP** |
| **`Tab`** | Cycle focused agent (`G500` / `G100` / `G001`) |
| **`G` / `L` / `T` / `B`** | Toggle Ghost cars / 3D LIDAR fan / Speed-heatmap trail / HDR Bloom |
| **`Space` / `R`** | Pause / Reset all agents to start gantry |
| **`H` / `K`** | Clean cinema feed (hide HUD) / Keyboard shortcuts overlay |

### 3. Run the 2D Pygame Showcase, Benchmark & Tests
```bash
# Live 3-panel 2D Pygame evolution replay (1-4 tracks, SPACE pause, R reset)
python showcase.py

# Re-run the 50-unseen-circuit benchmark & TensorBoard curve export -> viewer/public/story_data.json
python benchmark.py

# Drive the 2D drift physics engine manually (WASD / Arrow Keys)
python physics.py

# Run the Gymnasium & physics validation suite
python -m pytest -v
```

### 4. Retrain or Fine-Tune from Scratch
```bash
# Full curriculum training (~12 min on CPU)
python train.py

# Fine-tune existing gen_500 on mixed Chicane + Random tracks
python train.py --resume

# Monitor reward curves in TensorBoard
tensorboard --logdir ./logs/ppo_racer/
```

---

## Project Structure

```text
autonomous-rl-track-racer/
├── assets/                   # TensorBoard reward curve & static visuals
├── models/                   # Pretrained PPO checkpoints (Gen 1, Gen 100, Gen 500)
├── tests/                    # Automated pytest suite (Gymnasium & SB3 check_env)
├── viewer/                   # React Three Fiber 3D Telemetry Studio (Vite + TS)
│   ├── public/story_data.json  # Exported 50-circuit benchmark & TensorBoard curve
│   └── src/components/         # Scene3D, Track3D, Car3D, CameraRig, TelemetryHUD, StoryDirector
├── tracks.py                 # Catmull-Rom spline & random Fourier track generator
├── physics.py                # 2D drift dynamics, skid marks, vectorized 9-ray LIDAR
├── env.py                    # Gymnasium environment wrapper & reward shaping
├── train.py                  # Curriculum PPO trainer with --resume fine-tuning
├── benchmark.py              # 50-unseen-circuit evaluator & TensorBoard exporter
├── server.py                 # 60Hz FastAPI WebSocket telemetry & PyTorch hook server
├── showcase.py               # 3-panel 2D Pygame live evolution replay
└── requirements.txt
```