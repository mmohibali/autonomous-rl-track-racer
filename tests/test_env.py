import numpy as np
import pytest
from stable_baselines3.common.env_checker import check_env
from env import TrackRacerEnv


@pytest.mark.parametrize("track_name", ["oval", "circuit", "chicane", "random"])
def test_sb3_env_compliance(track_name):
    """Validates Gymnasium & Stable-Baselines3 API compliance on every track."""
    env = TrackRacerEnv(track_name=track_name)
    check_env(env, warn=True)


def test_observation_bounds_and_dtype():
    """Ensures observations never contain NaNs and stay inside [-1, 1]."""
    env = TrackRacerEnv(track_name="chicane")
    obs, _ = env.reset(seed=42)

    assert obs.shape == (13,)
    assert obs.dtype == np.float32
    assert np.all(np.isfinite(obs))
    assert np.all(obs >= -1.0) and np.all(obs <= 1.0)

    for _ in range(100):
        obs, reward, terminated, truncated, _ = env.step(env.action_space.sample())
        assert np.all(np.isfinite(obs))
        assert np.all(obs >= -1.0) and np.all(obs <= 1.0)
        assert isinstance(reward, float)
        if terminated or truncated:
            obs, _ = env.reset()


def test_deterministic_seeding():
    """Resetting with the same seed must produce identical starting observations."""
    env = TrackRacerEnv(track_name="circuit")
    obs1, _ = env.reset(seed=123)
    obs2, _ = env.reset(seed=123)
    np.testing.assert_array_equal(obs1, obs2)


def test_wall_crash_triggers_termination_and_penalty():
    """Steering hard into the wall at full throttle must crash and penalize."""
    env = TrackRacerEnv(track_name="oval")
    env.reset(seed=42)

    crashed = False
    last_reward = 0.0
    for _ in range(200):
        # Full right steer + full throttle -> drives straight into inner wall
        _, reward, terminated, truncated, info = env.step(np.array([1.0, 1.0], dtype=np.float32))
        if terminated:
            crashed = info["crashed"]
            last_reward = reward
            break

    assert crashed is True
    assert last_reward < -20.0