import math
import pygame
import numpy as np
import torch
from stable_baselines3 import PPO
from env import TrackRacerEnv

PANEL_W = 420
PANEL_H = 720
TRACK_AREA_H = 330
HUD_AREA_H = 100
NN_AREA_H = 290
WIN_W = PANEL_W * 3
WIN_H = PANEL_H

BG_COLOR = (18, 20, 26)
PANEL_BG = (24, 27, 36)
ASPHALT = (42, 46, 56)
GRID_LINE = (35, 39, 50)
TEXT_WHITE = (235, 240, 248)
TEXT_MUTED = (140, 150, 170)


class LiveAgentPanel:
    """Manages one car, its PPO model, and PyTorch hooks for live neural activations."""

    def __init__(self, label, model_path, accent_color, track_name="chicane", track_seed=None, deterministic=True):
        self.deterministic = deterministic
        self.label = label
        self.accent_color = accent_color
        self.env = TrackRacerEnv(track_name=track_name, max_steps=10000)
        if track_seed is not None:
            self.env.set_track(track_name, seed=track_seed)
        self.model = PPO.load(model_path, device="cpu")

        self.activations = []
        self.weights = []
        self._register_hooks()

        self.obs, _ = self.env.reset(seed=42)
        self.action = np.zeros(2, dtype=np.float32)
        self.crashes = 0
        self.total_reward = 0.0

    def _register_hooks(self):
        """Hooks into PyTorch's policy MLP to read live hidden-layer activations."""
        policy_net = self.model.policy.mlp_extractor.policy_net
        self.hook_outputs = []

        for layer in policy_net:
            if isinstance(layer, torch.nn.Linear):
                self.weights.append(layer.weight.detach().cpu().numpy())
            elif isinstance(layer, torch.nn.Tanh):
                def _hook(module, inp, out):
                    self.hook_outputs.append(out.detach().cpu().numpy().flatten())
                layer.register_forward_hook(_hook)

        # Output layer weights (action_net: 16 -> 2)
        self.weights.append(self.model.policy.action_net.weight.detach().cpu().numpy())

    def set_track(self, track_name, seed=None):
        self.env.set_track(track_name, seed=seed)
        self.crashes = 0
        self.reset(keep_track=True)

    def reset(self, keep_track=True):
        # Keep the same shared random track layout across all 3 panels on reset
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
        self.total_reward = 0.0

    def step(self):
        self.hook_outputs.clear()
        action, _ = self.model.predict(self.obs, deterministic=self.deterministic)
        self.action = action
        self.activations = [self.obs.copy()] + list(self.hook_outputs) + [action.copy()]

        obs, reward, terminated, truncated, info = self.env.step(action)
        self.obs = obs
        self.total_reward += reward

        if terminated or truncated:
            if info.get("crashed", False):
                self.crashes += 1
            self.reset(keep_track=True)


def world_to_panel(pt, x_offset):
    """Maps world coords (0..1000, 0..700) into the top area of a 500px panel."""
    scale = 0.38
    px = int(x_offset + 20 + pt[0] * scale)
    py = int(42 + pt[1] * scale)
    return px, py


def draw_track(surface, track, x_offset):
    """Draws asphalt surface, red/white racing curbs, and start/finish line."""
    inner_pts = [world_to_panel(p, x_offset) for p in track.inner_wall]
    outer_pts = [world_to_panel(p, x_offset) for p in track.outer_wall]

    n = len(inner_pts)
    for i in range(n):
        j = (i + 1) % n
        quad = [outer_pts[i], outer_pts[j], inner_pts[j], inner_pts[i]]
        pygame.draw.polygon(surface, ASPHALT, quad)

        curb_color = (210, 55, 65) if i % 2 == 0 else (230, 235, 240)
        pygame.draw.line(surface, curb_color, outer_pts[i], outer_pts[j], 3)
        pygame.draw.line(surface, curb_color, inner_pts[i], inner_pts[j], 3)

    pygame.draw.line(surface, (255, 220, 60), inner_pts[0], outer_pts[0], 3)


def draw_car_and_rays(surface, panel, x_offset):
    car = panel.env.car

    # 1. Draw twin rear-tire drift skid marks
    for pt in car.skid_marks:
        sx, sy = world_to_panel(pt, x_offset)
        pygame.draw.circle(surface, (18, 20, 26), (sx, sy), 1)

    # 2. Draw 9 LIDAR rays (green=clear -> red=close to wall)
    cx, cy = world_to_panel((car.x, car.y), x_offset)
    for dist, end_pt in zip(panel.env.last_ray_dists, panel.env.last_ray_endpoints):
        ex, ey = world_to_panel(end_pt, x_offset)
        ratio = float(np.clip(dist / car.MAX_RAY_DIST, 0.0, 1.0))
        ray_color = (int(240 * (1 - ratio)), int(220 * ratio), 70)
        pygame.draw.line(surface, ray_color, (cx, cy), (ex, ey), 1)
        pygame.draw.circle(surface, ray_color, (ex, ey), 2)

    # 3. Draw rotated race car body
    length, width = 12, 6
    cos_a, sin_a = math.cos(car.angle), math.sin(car.angle)
    local_corners = [
        (length, -width * 0.7),
        (length, width * 0.7),
        (-length, width),
        (-length, -width),
    ]
    world_corners = [
        (cx + lx * cos_a - ly * sin_a, cy + lx * sin_a + ly * cos_a)
        for lx, ly in local_corners
    ]
    pygame.draw.polygon(surface, panel.accent_color, world_corners)
    pygame.draw.polygon(surface, (255, 255, 255), world_corners, 1)


def draw_hud(surface, panel, x_offset, font_sm, font_md):
    y_top = TRACK_AREA_H
    pygame.draw.line(surface, GRID_LINE, (x_offset + 15, y_top), (x_offset + PANEL_W - 15, y_top), 1)

    speed_kmh = int(max(0, panel.env.car.v_forward) * 0.65)
    drift_slip = int(abs(panel.env.car.v_lateral))

    stats = f"SPEED: {speed_kmh:3d} km/h   LAPS: {panel.env.laps}   CRASHES: {panel.crashes}"
    surface.blit(font_sm.render(stats, True, TEXT_WHITE), (x_offset + 20, y_top + 12))

    # Steering bar (-1 left to +1 right)
    steer = float(np.clip(panel.action[0], -1.0, 1.0))
    bar_x, bar_y, bar_w, bar_h = x_offset + 82, y_top + 42, 135, 12
    surface.blit(font_sm.render("STEER", True, TEXT_MUTED), (x_offset + 20, bar_y - 2))
    pygame.draw.rect(surface, (45, 50, 62), (bar_x, bar_y, bar_w, bar_h), border_radius=4)
    mid_x = bar_x + bar_w // 2
    fill_w = int((bar_w // 2) * abs(steer))
    fill_x = mid_x if steer >= 0 else mid_x - fill_w
    pygame.draw.rect(surface, (80, 200, 255), (fill_x, bar_y, fill_w, bar_h), border_radius=3)

    # Throttle / Brake bar
    throt = float(np.clip(panel.action[1], -1.0, 1.0))
    bar_y2 = y_top + 66
    surface.blit(font_sm.render("THROT", True, TEXT_MUTED), (x_offset + 20, bar_y2 - 2))
    pygame.draw.rect(surface, (45, 50, 62), (bar_x, bar_y2, bar_w, bar_h), border_radius=4)
    fill_w2 = int((bar_w // 2) * abs(throt))
    fill_x2 = mid_x if throt >= 0 else mid_x - fill_w2
    t_color = (70, 230, 130) if throt >= 0 else (240, 80, 80)
    pygame.draw.rect(surface, t_color, (fill_x2, bar_y2, fill_w2, bar_h), border_radius=3)

    # Drift / Grip indicator
    drift_txt = "DRIFTING!" if drift_slip > 25 else f"GRIP ({drift_slip})"
    drift_col = (255, 190, 60) if drift_slip > 25 else TEXT_MUTED
    surface.blit(font_md.render(drift_txt, True, drift_col), (x_offset + 235, y_top + 48))


def draw_neural_net(surface, panel, x_offset, font_xs):
    """Renders the live 13 -> 16 -> 16 -> 2 PyTorch policy network."""
    if len(panel.activations) < 4:
        return

    y_start = TRACK_AREA_H + HUD_AREA_H
    area_h = NN_AREA_H - 25
    layer_x = [x_offset + 55, x_offset + 158, x_offset + 262, x_offset + 365]

    node_positions = []
    for l_idx, acts in enumerate(panel.activations):
        n = len(acts)
        spacing = area_h / (n + 1)
        pts = [(layer_x[l_idx], int(y_start + spacing * (i + 1))) for i in range(n)]
        node_positions.append(pts)

    # 1. Weighted connections (filter weak signals so active pathways pop visually)
    for l_idx in range(len(panel.weights)):
        w_mat = panel.weights[l_idx]  # shape: (out_dim, in_dim)
        in_acts = panel.activations[l_idx]
        for out_i, p_out in enumerate(node_positions[l_idx + 1]):
            for in_i, p_in in enumerate(node_positions[l_idx]):
                signal = float(in_acts[in_i] * w_mat[out_i, in_i])
                strength = abs(signal)
                if strength < 0.18:
                    continue
                intensity = int(np.clip(strength * 140, 40, 230))
                color = (30, intensity, intensity) if signal > 0 else (intensity, 55, 65)
                pygame.draw.line(surface, color, p_in, p_out, 1)

    # 2. Live glowing neurons
    for l_idx, (pts, acts) in enumerate(zip(node_positions, panel.activations)):
        for i, (px, py) in enumerate(pts):
            val = float(np.clip(acts[i], -1.0, 1.0))
            if val >= 0:
                col = (int(40 + 40 * val), int(90 + 165 * val), int(120 + 135 * val))
            else:
                v = abs(val)
                col = (int(90 + 165 * v), int(45 + 30 * (1 - v)), int(55 + 30 * (1 - v)))
            radius = 6 if l_idx == 3 else 5
            pygame.draw.circle(surface, col, (px, py), radius)
            pygame.draw.circle(surface, (200, 210, 225), (px, py), radius, 1)

    labels = ["13 Inputs", "Hidden 1", "Hidden 2", "Steer / Gas"]
    for lx, text in zip(layer_x, labels):
        surf = font_xs.render(text, True, TEXT_MUTED)
        surface.blit(surf, (lx - surf.get_width() // 2, WIN_H - 22))


def main():
    pygame.init()
    screen = pygame.display.set_mode((WIN_W, WIN_H))
    pygame.display.set_caption(
        "Autonomous Track Racer — Live Evolution | 1-4: Tracks | SPACE: Pause | R: Reset"
    )
    clock = pygame.time.Clock()

    font_lg = pygame.font.SysFont("consolas", 20, bold=True)
    font_md = pygame.font.SysFont("consolas", 16, bold=True)
    font_sm = pygame.font.SysFont("consolas", 14)
    font_xs = pygame.font.SysFont("consolas", 12)

    current_track = "chicane"
    panels = [
        LiveAgentPanel("GEN 1 (2k steps)", "models/gen_1.zip", (240, 90, 90), current_track, deterministic=False),
        LiveAgentPanel("GEN 100 (100k steps)", "models/gen_100.zip", (255, 195, 65), current_track),
        LiveAgentPanel("GEN 500 (500k steps)", "models/gen_500.zip", (65, 235, 150), current_track),
    ]

    paused = False
    running = True

    while running:
        for event in pygame.event.get():
            if event.type == pygame.QUIT:
                running = False
            elif event.type == pygame.KEYDOWN:
                if event.key == pygame.K_ESCAPE:
                    running = False
                elif event.key == pygame.K_SPACE:
                    paused = not paused
                elif event.key == pygame.K_r:
                    for p in panels:
                        p.reset(keep_track=True)
                elif event.key in (pygame.K_1, pygame.K_2, pygame.K_3, pygame.K_4):
                    track_map = {
                        pygame.K_1: "oval",
                        pygame.K_2: "circuit",
                        pygame.K_3: "chicane",
                        pygame.K_4: "random",
                    }
                    current_track = track_map[event.key]
                    shared_seed = int(np.random.randint(0, 1_000_000)) if current_track == "random" else None
                    for p in panels:
                        p.set_track(current_track, seed=shared_seed)

        if not paused:
            for p in panels:
                p.step()

        screen.fill(BG_COLOR)

        for idx, panel in enumerate(panels):
            x_off = idx * PANEL_W
            pygame.draw.rect(screen, PANEL_BG, (x_off + 6, 6, PANEL_W - 12, WIN_H - 12), border_radius=10)

            title_surf = font_lg.render(panel.label, True, panel.accent_color)
            screen.blit(title_surf, (x_off + 20, 16))
            track_surf = font_xs.render(f"TRACK: {current_track.upper()}", True, TEXT_MUTED)
            screen.blit(track_surf, (x_off + PANEL_W - track_surf.get_width() - 20, 20))

            draw_track(screen, panel.env.track, x_off)
            draw_car_and_rays(screen, panel, x_off)
            draw_hud(screen, panel, x_off, font_sm, font_md)
            draw_neural_net(screen, panel, x_off, font_xs)

        pygame.display.flip()
        clock.tick(60)

    pygame.quit()


if __name__ == "__main__":
    main()