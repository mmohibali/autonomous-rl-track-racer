import numpy as np


def catmull_rom_spline(points, samples_per_segment=10):
    """Generates a smooth closed loop of points through control vertices."""
    pts = np.array(points, dtype=np.float64)
    n = len(pts)
    curve = []

    for i in range(n):
        p0 = pts[(i - 1) % n]
        p1 = pts[i]
        p2 = pts[(i + 1) % n]
        p3 = pts[(i + 2) % n]

        for j in range(samples_per_segment):
            t = j / samples_per_segment
            t2 = t * t
            t3 = t2 * t
            point = 0.5 * (
                (2.0 * p1)
                + (-p0 + p2) * t
                + (2.0 * p0 - 5.0 * p1 + 4.0 * p2 - p3) * t2
                + (-p0 + 3.0 * p1 - 3.0 * p2 + p3) * t3
            )
            curve.append(point)

    return np.array(curve, dtype=np.float32)


class Track:
    """Holds centerline, inner/outer walls, checkpoints, and start pose."""

    def __init__(self, name="oval", seed=None):
        self.name = name
        control_points, self.width = self._get_layout(name, seed=seed)
        self.centerline = catmull_rom_spline(control_points, samples_per_segment=10)
        self.num_points = len(self.centerline)

        # Compute tangents and perpendicular normals to offset inner/outer walls
        prev_pts = np.roll(self.centerline, 1, axis=0)
        next_pts = np.roll(self.centerline, -1, axis=0)
        tangents = next_pts - prev_pts
        norms = np.linalg.norm(tangents, axis=1, keepdims=True) + 1e-8
        self.tangents = tangents / norms
        normals = np.stack([-self.tangents[:, 1], self.tangents[:, 0]], axis=1)

        half_w = self.width / 2.0
        self.inner_wall = self.centerline + normals * half_w
        self.outer_wall = self.centerline - normals * half_w

        # Precompute wall segments as (M, 2) arrays for vectorized raycasting
        inner_next = np.roll(self.inner_wall, -1, axis=0)
        outer_next = np.roll(self.outer_wall, -1, axis=0)
        self.wall_starts = np.vstack([self.inner_wall, self.outer_wall]).astype(np.float32)
        self.wall_ends = np.vstack([inner_next, outer_next]).astype(np.float32)

        # Spawn position and heading at checkpoint 0
        self.start_pos = self.centerline[0].copy()
        self.start_angle = float(np.arctan2(self.tangents[0, 1], self.tangents[0, 0]))

    @staticmethod
    def _generate_random_layout(seed=None):
        """Generates a unique, non-intersecting closed circuit using polar harmonics."""
        rng = np.random.default_rng(seed)
        n_ctrl = 14
        angles = np.linspace(-np.pi / 2, 1.5 * np.pi, n_ctrl, endpoint=False)

        # Combine 3 smooth sine waves so corners are varied but never pinch
        a2, p2 = rng.uniform(0.06, 0.16), rng.uniform(0, 2 * np.pi)
        a3, p3 = rng.uniform(0.06, 0.14), rng.uniform(0, 2 * np.pi)
        a4, p4 = rng.uniform(0.02, 0.08), rng.uniform(0, 2 * np.pi)

        r_mod = (
            1.0
            + a2 * np.sin(2 * angles + p2)
            + a3 * np.sin(3 * angles + p3)
            + a4 * np.sin(4 * angles + p4)
        )
        r_mod = np.clip(r_mod, 0.65, 1.25)

        cx, cy = 500.0, 355.0
        rx, ry = 330.0, 210.0
        pts = [(cx + rx * r * np.cos(a), cy + ry * r * np.sin(a)) for a, r in zip(angles, r_mod)]
        return pts, 82.0

    @staticmethod
    def _get_layout(name, seed=None):
        if name == "oval":
            # Stage 1: Wide, forgiving oval for learning basic steering and throttle
            pts = [
                (250, 140), (500, 110), (750, 140),
                (880, 350),
                (750, 560), (500, 590), (250, 560),
                (120, 350),
            ]
            return pts, 115.0

        elif name == "circuit":
            # Stage 2: Sweeping corners + smooth inward bend (no wall pinch)
            pts = [
                (220, 130), (520, 110), (820, 150),
                (890, 310), (800, 430), (640, 410),
                (520, 550), (260, 580), (120, 440),
                (130, 240),
            ]
            return pts, 90.0

        elif name == "chicane":
            # Stage 3: Technical F1-style track with smooth S-bends
            pts = [
                (190, 150), (370, 110), (510, 200),
                (660, 115), (840, 165), (885, 320),
                (765, 415), (785, 555), (595, 595),
                (445, 480), (290, 580), (135, 485),
                (195, 345), (125, 245),
            ]
            return pts, 74.0

        elif name == "random":
            return Track._generate_random_layout(seed=seed)

        else:
            raise ValueError(f"Unknown track: {name}")


if __name__ == "__main__":
    # Visual sanity check: 1=Oval, 2=Circuit, 3=Chicane, 4=New Random Track
    import pygame

    pygame.init()
    screen = pygame.display.set_mode((1000, 700))
    pygame.display.set_caption("Track Preview — 1: Oval | 2: Circuit | 3: Chicane | 4: Random")
    font = pygame.font.SysFont("consolas", 17, bold=True)
    clock = pygame.time.Clock()

    track = Track("oval")
    running = True

    while running:
        for event in pygame.event.get():
            if event.type == pygame.QUIT:
                running = False
            elif event.type == pygame.KEYDOWN:
                if event.key == pygame.K_ESCAPE:
                    running = False
                elif event.key == pygame.K_1:
                    track = Track("oval")
                elif event.key == pygame.K_2:
                    track = Track("circuit")
                elif event.key == pygame.K_3:
                    track = Track("chicane")
                elif event.key == pygame.K_4:
                    track = Track("random")

        screen.fill((20, 22, 28))

        inner = track.inner_wall.astype(int).tolist()
        outer = track.outer_wall.astype(int).tolist()
        center = track.centerline.astype(int).tolist()

        # Draw asphalt ribbon + red/white curbs
        n = len(inner)
        for i in range(n):
            j = (i + 1) % n
            pygame.draw.polygon(screen, (45, 50, 60), [outer[i], outer[j], inner[j], inner[i]])
            curb = (210, 55, 65) if i % 2 == 0 else (230, 235, 240)
            pygame.draw.line(screen, curb, outer[i], outer[j], 3)
            pygame.draw.line(screen, curb, inner[i], inner[j], 3)

        # Draw checkpoints along centerline + yellow start line
        for pt in center[::2]:
            pygame.draw.circle(screen, (90, 180, 255), pt, 2)
        pygame.draw.line(screen, (255, 220, 60), inner[0], outer[0], 4)

        info = f"TRACK: {track.name.upper()} | Width: {int(track.width)}px | Checkpoints: {track.num_points} | Press 1-4"
        screen.blit(font.render(info, True, (235, 240, 248)), (20, 18))

        pygame.display.flip()
        clock.tick(60)

    pygame.quit()