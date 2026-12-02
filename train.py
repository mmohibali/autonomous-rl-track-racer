import argparse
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


def train_curriculum(resume=False):
    os.makedirs("models", exist_ok=True)
    os.makedirs("logs", exist_ok=True)
    start_time = time.time()

    if resume:
        print("=== Resuming from models/gen_500.zip for Chicane Mastery + Domain Randomization ===")
        env_chicane = make_vec_env(make_racer_env("chicane"), n_envs=4)
        model = PPO.load(
            "models/gen_500.zip",
            env=env_chicane,
            device="cpu",
            tensorboard_log="./logs/ppo_racer/",
        )
        # Slightly lower learning rate for fine-tuning tight corners
        model.learning_rate = 1.5e-4

        print("\n--- Fine-Tuning Stage 3: Chicane (+150,000 steps) ---")
        model.learn(total_timesteps=150_000, tb_log_name="curriculum", reset_num_timesteps=False)
        env_chicane.close()

        print("\n=== Stage 4: Domain Randomization on Random Tracks (+150,000 steps) ===")
        env_random = make_vec_env(make_racer_env("random"), n_envs=4)
        model.set_env(env_random)
        model.learn(total_timesteps=150_000, tb_log_name="curriculum", reset_num_timesteps=False)
        model.save("models/gen_500")
        env_random.close()
    else:
        policy_kwargs = dict(
            activation_fn=torch.nn.Tanh,
            net_arch=dict(pi=[16, 16], vf=[64, 64]),
        )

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
            device="cpu",
        )

        # Gen 1 baseline
        model.learn(total_timesteps=2_048, tb_log_name="curriculum", reset_num_timesteps=False)
        model.save("models/gen_1")

        # Stage 1: Oval -> Gen 100
        model.learn(total_timesteps=100_000, tb_log_name="curriculum", reset_num_timesteps=False)
        model.save("models/gen_100")
        env_stage1.close()

        # Stage 2: Circuit
        env_stage2 = make_vec_env(make_racer_env("circuit"), n_envs=4)
        model.set_env(env_stage2)
        model.learn(total_timesteps=150_000, tb_log_name="curriculum", reset_num_timesteps=False)
        env_stage2.close()

        # Stage 3: Chicane
        env_stage3 = make_vec_env(make_racer_env("chicane"), n_envs=4)
        model.set_env(env_stage3)
        model.learn(total_timesteps=400_000, tb_log_name="curriculum", reset_num_timesteps=False)
        env_stage3.close()

        # Stage 4: Random Tracks (Domain Randomization) -> Gen 500
        env_stage4 = make_vec_env(make_racer_env("random"), n_envs=4)
        model.set_env(env_stage4)
        model.learn(total_timesteps=150_000, tb_log_name="curriculum", reset_num_timesteps=False)
        model.save("models/gen_500")
        env_stage4.close()

    elapsed = (time.time() - start_time) / 60.0
    print(f"\nDone in {elapsed:.1f} minutes! Updated models/gen_500.zip.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--resume", action="store_true", help="Fine-tune existing gen_500 on Chicane + Random")
    args = parser.parse_args()
    train_curriculum(resume=args.resume)