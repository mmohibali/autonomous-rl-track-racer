# Self-Learning Autonomous Track Racer (Reinforcement Learning)

An end-to-end **2D Autonomous Racing Simulator & Reinforcement Learning pipeline** built from scratch in Python, Gymnasium, Stable-Baselines3 (PPO), PyTorch, and Pygame.

Watch an AI driver evolve from slamming into walls at random (**Gen 1**) to threading tight F1 chicanes at **220+ km/h with controlled drifting** (**Gen 500**) — with live PyTorch neural network activations rendered in real time.

PASTE_YOUR_GITHUB_MP4_LINK_HERE

*(Prefer an autoplaying GIF instead? Replace the line above with `![Live Evolution Demo](assets/demo.gif)`)*

---

## Key Engineering Highlights

* **Procedural Catmull-Rom Spline Tracks (`tracks.py`):** Generates smooth, non-intersecting closed circuits with automatic inner/outer wall offsets, centerline checkpoints, and a Fourier-harmonic **Random Track Generator** for testing zero-shot generalization.
* **2D Drift Physics & Vectorized 9-Ray LIDAR (`physics.py`):** Models local velocity decomposition (forward momentum vs. lateral tire slip) with twin rear-tire skid marks. All 9 LIDAR distance sensors intersect 160–280 wall segments in a single vectorized NumPy operation, sustaining **~1,100 FPS** on CPU.
* **Standard Gymnasium Interface & Automated Tests (`env.py`, `tests/`):** Full `gymnasium.Env` compliance validated via `stable_baselines3.common.env_checker.check_env` and a 7-test `pytest` suite covering observation bounds, deterministic seeding, and collision termination.
* **4-Stage Curriculum Learning + Domain Randomization (`train.py`):** Trains a compact `13 → 16 → 16 → 2` actor (paired with a `64 × 64` critic) progressively across **Oval → Circuit → Chicane → Mixed Chicane/Random** tracks.
* **Real-Time Neural Introspection (`showcase.py`):** Attaches PyTorch forward hooks to `mlp_extractor.policy_net` to visualize live neuron excitation/inhibition and weighted pathways at 60 FPS across three generations side-by-side.

---

## Training Progression & Engineering Lessons

![TensorBoard Curriculum Reward Curve](assets/reward_curve.png)

| Generation | Training Stage | Chicane Laps | Chicane Crashes | Driving Behavior |
| :--- | :--- | :---: | :---: | :--- |
| **Gen 1** | 2k steps (Baseline) | 0 | 17 | Random steering/throttle; immediate wall crashes |
| **Gen 100** | 100k steps (Oval) | 0 | 56 | Masters wide ovals; oversteers on tight S-bends |
| **Gen 500** | 966k steps (Curriculum + Random) | **10+** | **1** | Smooth apex entry, 220+ km/h controlled drifting, generalizes to unseen random tracks |

### Real-World RL Debugging Highlights
* **Eliminating Reward Hacking (Hairpin Stalling):** Early Chicane runs showed the agent braking to `0 km/h` before tight hairpins because timing out (`-10`) was cheaper than crashing (`-25`). Adding a per-frame anti-stall penalty and matching timeout penalties to crash penalties eliminated parking behavior completely.
* **Preventing Catastrophic Forgetting:** Training exclusively on random tracks after the Chicane degraded tight-corner performance. Switching fine-tuning to a **mixed vectorized environment (2× Chicane + 2× Random)** preserved unseen-track generalization while achieving `9,161` mean episode reward and `1,997`-step survival length.

---

## Quickstart

### 1. Clone & Install
```bash
git clone https://github.com/mmohibali/autonomous-rl-track-racer.git
cd autonomous-rl-track-racer
python -m venv venv

# Windows (PowerShell):
.\venv\Scripts\Activate.ps1
# macOS / Linux:
source venv/bin/activate

pip install -r requirements.txt
```

### 2. Run the Live Side-by-Side Evolution Showcase
Pretrained checkpoints (`gen_1.zip`, `gen_100.zip`, `gen_500.zip`) are included in `models/`:
```bash
python showcase.py
```
* **`1` / `2` / `3`**: Switch between Oval, Circuit, and Technical Chicane
* **`4`**: Generate a brand-new unseen Random Track
* **`SPACE`**: Pause / Resume | **`R`**: Reset all cars

### 3. Manual Test-Drive & Automated Tests
```bash
# Drive the drift physics engine yourself (WASD / Arrow Keys)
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
├── assets/            # Showcase visuals & TensorBoard curves
├── models/            # Pretrained PPO checkpoints (Gen 1, Gen 100, Gen 500)
├── tests/             # Automated pytest suite (Gymnasium & SB3 check_env)
├── tracks.py          # Catmull-Rom spline & random Fourier track generator
├── physics.py         # 2D drift dynamics, skid marks, vectorized 9-ray LIDAR
├── env.py             # Gymnasium environment wrapper & reward shaping
├── train.py           # Curriculum PPO trainer with --resume fine-tuning
├── showcase.py        # 3-panel live evolution replay + PyTorch neural hooks
└── requirements.txt
```