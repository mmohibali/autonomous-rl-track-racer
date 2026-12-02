import gymnasium as gym
from gymnasium import spaces
import numpy as np
from tracks import Track
from physics import Car


class TrackRacerEnv(gym.Env):
    """Standard Gymnasium environment for the 2D Autonomous Track Racer."""

    metadata = {"render_modes": ["human"], "render_fps": 60}

    def __init__(self, track_name="oval", max_steps=2400):
        super().__init__()
        self.track_name = track_name
        self.track = Track(track_name)
        self.max_steps = max_steps

        # Continuous Action Space: [steering (-1 to 1), throttle/brake (-1 to 1)]
        self.action_space = spaces.Box(
            low=np.array([-1.0, -1.0], dtype=np.float32),
            high=np.array([1.0, 1.0], dtype=np.float32),
            dtype=np.float32,
        )

        # Normalized Observation Space (13 floats in [-1, 1]):
        # [0..8]  9 LIDAR wall distances (0 = touching wall, 1 = max range)
        # [9]     Forward speed
        # [10]    Lateral drift slip
        # [11]    Angular velocity
        # [12]    Heading alignment with track direction
        self.observation_space = spaces.Box(
            low=-1.0, high=1.0, shape=(13,), dtype=np.float32
        )

        self.car = Car(
            self.track.start_pos[0],
            self.track.start_pos[1],
            self.track.start_angle,
        )
        self.current_cp = 0
        self.laps = 0
        self.steps = 0
        self.steps_since_cp = 0
        self.prev_steer = 0.0
        self.last_ray_dists = np.ones(9, dtype=np.float32) * Car.MAX_RAY_DIST
        self.last_ray_endpoints = np.zeros((9, 2), dtype=np.float32)

    def set_track(self, track_name, seed=None):
        """Switches tracks dynamically (used for curriculum stages & showcase)."""
        self.track_name = track_name
        self.track = Track(track_name, seed=seed)

    def reset(self, seed=None, options=None):
        super().reset(seed=seed)

        # If running in random mode, generate a fresh layout when seeded/reset
        if self.track_name == "random":
            track_seed = int(self.np_random.integers(0, 1_000_000))
            self.track = Track("random", seed=track_seed)

        # Small random start angle during training prevents memorizing one exact line
        angle_noise = float(self.np_random.uniform(-0.08, 0.08))
        self.car.reset(
            self.track.start_pos[0],
            self.track.start_pos[1],
            self.track.start_angle + angle_noise,
        )
        self.current_cp = 0
        self.laps = 0
        self.steps = 0
        self.steps_since_cp = 0
        self.prev_steer = 0.0

        obs = self._get_obs()
        return obs, {}

    def _get_obs(self):
        dists, endpoints = self.car.cast_rays(
            self.track.wall_starts, self.track.wall_ends
        )
        self.last_ray_dists = dists
        self.last_ray_endpoints = endpoints

        norm_rays = dists / Car.MAX_RAY_DIST
        norm_fwd = np.clip(self.car.v_forward / Car.MAX_SPEED, -1.0, 1.0)
        norm_lat = np.clip(self.car.v_lateral / 120.0, -1.0, 1.0)
        norm_ang = np.clip(self.car.angular_vel / 4.0, -1.0, 1.0)

        # Dot product between car's nose and track tangent (+1 = forward, -1 = backwards)
        tangent = self.track.tangents[self.current_cp]
        car_dir = np.array([np.cos(self.car.angle), np.sin(self.car.angle)])
        alignment = float(np.dot(car_dir, tangent))

        obs = np.concatenate([
            norm_rays,
            np.array([norm_fwd, norm_lat, norm_ang, alignment], dtype=np.float32),
        ]).astype(np.float32)

        return np.clip(obs, -1.0, 1.0)

    def step(self, action):
        steer = float(action[0])
        throttle = float(action[1])

        self.car.step(steer, throttle)
        self.steps += 1
        self.steps_since_cp += 1

        obs = self._get_obs()
        crashed = self.car.check_collision(
            self.track.wall_starts, self.track.wall_ends
        )

        reward = 0.0
        terminated = False
        truncated = False

        # 1. Checkpoint progression reward
        next_cp = (self.current_cp + 1) % self.track.num_points
        dist_to_next = np.linalg.norm(
            np.array([self.car.x, self.car.y]) - self.track.centerline[next_cp]
        )

        if dist_to_next < self.track.width * 0.65:
            self.current_cp = next_cp
            self.steps_since_cp = 0
            reward += 10.0
            if self.current_cp == 0:
                self.laps += 1
                reward += 40.0  # Full lap completion bonus

        # 2. Continuous forward speed & alignment reward
        alignment = float(obs[12])
        speed_norm = max(0.0, self.car.v_forward / Car.MAX_SPEED)
        reward += 0.35 * speed_norm * alignment
        # Anti-stalling / anti-reversing penalty (prevents reward-hacking by parking)
        if self.car.v_forward < 25.0:
            reward -= 0.25

        # 3. Steering smoothness penalty (reduces twitchy zig-zagging)
        reward -= 0.04 * abs(steer - self.prev_steer)
        self.prev_steer = steer

        # 4. Wall proximity penalty (encourages clean apexes over wall scraping)
        min_ray = float(np.min(self.last_ray_dists))
        if min_ray < 24.0:
            reward -= 0.15 * (1.0 - min_ray / 24.0)

        # 5. Termination & truncation conditions
        if crashed:
            reward -= 25.0
            terminated = True
        elif self.steps_since_cp > 150:
            reward -= 25.0
            truncated = True
        elif self.steps >= self.max_steps:
            truncated = True

        info = {
            "laps": self.laps,
            "checkpoint": self.current_cp,
            "crashed": crashed,
            "speed": self.car.v_forward,
        }
        return obs, float(reward), terminated, truncated, info