import os
import time
import torch
from stable_baselines3 import PPO
from stable_baselines3.common.env_util import make_vec_env
from env import TrackRacerEnv


def make_racer_env(track_name):
    def _init():
        return TrackRacerEnv(track_name=track_name)
    return _init


def train_curriculum():
    os.makedirs("models", exist_ok=True)
    os.makedirs("logs", exist_ok=True)

    # Compact actor [16, 16] for fast CPU training + crisp live neural visualization
    # Larger critic [64, 64] for accurate long-horizon value estimation
    policy_kwargs = dict(
        activation_fn=torch.nn.Tanh,
        net_arch=dict(pi=[16, 16], vf=[64, 64]),
    )

    start_time = time.time()
    print("=== Initializing Stage 1: Wide Oval (4 Parallel Envs) ===")
    env_stage1 = make_vec_env(make_racer_env("oval"), n_envs=4)

    model = PPO(
        policy="MlpPolicy",
        env=env_stage1,
        learning_rate=3e-4,
        n_steps=1024,
        batch_size=128,
        n_epochs=10,
        gamma=0.99,
        gae_lambda=0.95,
        clip_range=0.2,
        ent_coef=0.005,
        policy_kwargs=policy_kwargs,
        tensorboard_log="./logs/ppo_racer/",
        verbose=1,
        device="cpu",  # Small MLP policies train faster on CPU than GPU
    )

    # Snapshot 1: Generation 1 (Untrained baseline - wall crasher)
    print("\n--- Capturing Generation 1 (2,048 steps) ---")
    model.learn(total_timesteps=2_048, tb_log_name="curriculum", reset_num_timesteps=False)
    model.save("models/gen_1")
    print("Saved models/gen_1.zip")

    # Stage 1: Oval -> Snapshot 2: Generation 100
    print("\n--- Training Stage 1: Oval (100,000 steps) ---")
    model.learn(total_timesteps=100_000, tb_log_name="curriculum", reset_num_timesteps=False)
    model.save("models/gen_100")
    print("Saved models/gen_100.zip")
    env_stage1.close()

    # Stage 2: Circuit
    print("\n=== Graduating to Stage 2: Circuit (150,000 steps) ===")
    env_stage2 = make_vec_env(make_racer_env("circuit"), n_envs=4)
    model.set_env(env_stage2)
    model.learn(total_timesteps=150_000, tb_log_name="curriculum", reset_num_timesteps=False)
    env_stage2.close()

    # Stage 3: Technical Chicane -> Snapshot 3: Generation 500
    print("\n=== Graduating to Stage 3: Technical Chicane (250,000 steps) ===")
    env_stage3 = make_vec_env(make_racer_env("chicane"), n_envs=4)
    model.set_env(env_stage3)
    model.learn(total_timesteps=250_000, tb_log_name="curriculum", reset_num_timesteps=False)
    model.save("models/gen_500")
    print("Saved models/gen_500.zip")
    env_stage3.close()

    elapsed = (time.time() - start_time) / 60.0
    print(f"\nTraining complete in {elapsed:.1f} minutes!")
    print("Checkpoints saved: models/gen_1.zip, models/gen_100.zip, models/gen_500.zip")


if __name__ == "__main__":
    train_curriculum()