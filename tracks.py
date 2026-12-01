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

    def __init__(self, name="oval"):
        self.name = name
        control_points, self.width = self._get_layout(name)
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
    def _get_layout(name):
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
            # Stage 2: Sweeping corners + inward bend
            pts = [
                (220, 130), (520, 110), (820, 160),
                (890, 340), (760, 440), (620, 380),
                (560, 560), (260, 580), (120, 430),
                (140, 230),
            ]
            return pts, 92.0

        elif name == "chicane":
            # Stage 3: Technical F1-style track with tight S-bends and hairpin
            pts = [
                (180, 140), (380, 110), (510, 220),
                (650, 110), (850, 160), (890, 360),
                (740, 430), (790, 570), (540, 590),
                (440, 440), (280, 570), (120, 480),
                (190, 320), (110, 220),
            ]
            return pts, 76.0

        else:
            raise ValueError(f"Unknown track: {name}")


if __name__ == "__main__":
    # Visual sanity check: run `python tracks.py` and press 1, 2, 3 to inspect tracks
    import pygame

    pygame.init()
    screen = pygame.display.set_mode((1000, 700))
    pygame.display.set_caption("Track Preview — Press 1 (Oval), 2 (Circuit), 3 (Chicane)")
    font = pygame.font.SysFont("consolas", 18, bold=True)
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

        info = f"TRACK: {track.name.upper()} | Width: {int(track.width)}px | Checkpoints: {track.num_points} | Wall Segments: {len(track.wall_starts)}"
        screen.blit(font.render(info, True, (235, 240, 248)), (20, 18))

        pygame.display.flip()
        clock.tick(60)

    pygame.quit()