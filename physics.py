import numpy as np


class Car:
    """2D top-down vehicle with realistic lateral slip, drifting, and 9-ray LIDAR."""

    # 9 sensor angles relative to the car's nose (in radians): -90° to +90°
    RAY_ANGLES = np.deg2rad([-90, -65, -40, -18, 0, 18, 40, 65, 90]).astype(np.float32)
    MAX_RAY_DIST = 260.0
    CAR_RADIUS = 11.0
    MAX_SPEED = 360.0

    def __init__(self, x, y, angle):
        self.reset(x, y, angle)

    def reset(self, x, y, angle):
        self.x = float(x)
        self.y = float(y)
        self.angle = float(angle)
        self.vx = 0.0
        self.vy = 0.0
        self.v_forward = 0.0
        self.v_lateral = 0.0
        self.angular_vel = 0.0
        self.steer_input = 0.0
        self.throttle_input = 0.0
        self.skid_marks = []  # Stores (x, y) rear-tire rubber points when drifting

    def step(self, steer, throttle, dt=1.0 / 60.0):
        """Advances vehicle physics by one fixed timestep."""
        steer = float(np.clip(steer, -1.0, 1.0))
        throttle = float(np.clip(throttle, -1.0, 1.0))
        self.steer_input = steer
        self.throttle_input = throttle

        # 1. Measure current forward speed to scale steering response
        old_cos = np.cos(self.angle)
        old_sin = np.sin(self.angle)
        curr_fwd = self.vx * old_cos + self.vy * old_sin

        # 2. Rotate the car's heading FIRST so inertia creates real lateral slip
        speed_factor = np.clip(abs(curr_fwd) / 70.0, 0.0, 1.0)
        high_speed_damp = 1.0 - 0.30 * (abs(curr_fwd) / self.MAX_SPEED)
        turn_direction = 1.0 if curr_fwd >= 0 else -1.0
        self.angular_vel = steer * 3.8 * speed_factor * high_speed_damp * turn_direction
        self.angle = (self.angle + self.angular_vel * dt) % (2.0 * np.pi)

        # 3. Project existing momentum onto the NEW heading (generates sideways slip!)
        cos_a = np.cos(self.angle)
        sin_a = np.sin(self.angle)
        v_fwd = self.vx * cos_a + self.vy * sin_a
        v_lat = -self.vx * sin_a + self.vy * cos_a

        # 4. Apply throttle or braking force
        accel = throttle * 310.0 if throttle >= 0 else throttle * 380.0
        v_fwd += accel * dt
        v_fwd *= 0.992  # Aerodynamic drag + rolling resistance
        v_fwd = float(np.clip(v_fwd, -60.0, self.MAX_SPEED))

        # 5. Apply lateral tire grip (lower grip at high speed -> controlled powerslide)
        grip = 0.85 if abs(v_fwd) > 190 else 0.76
        v_lat *= grip

        # Record twin rear-tire skid marks when sideways slip is high
        if abs(v_lat) > 25.0 and abs(v_fwd) > 90.0:
            rear_x = self.x - 10.0 * cos_a
            rear_y = self.y - 10.0 * sin_a
            half_axle = 5.5
            # Left and right rear tires offset perpendicular to heading
            self.skid_marks.append((rear_x - half_axle * sin_a, rear_y + half_axle * cos_a))
            self.skid_marks.append((rear_x + half_axle * sin_a, rear_y - half_axle * cos_a))
            if len(self.skid_marks) > 500:
                self.skid_marks = self.skid_marks[-500:]

        # 6. Reconstruct global velocity from the new heading
        self.vx = v_fwd * cos_a - v_lat * sin_a
        self.vy = v_fwd * sin_a + v_lat * cos_a
        self.v_forward = v_fwd
        self.v_lateral = v_lat

        self.x += self.vx * dt
        self.y += self.vy * dt

    def cast_rays(self, wall_starts, wall_ends):
        """Vectorized 9-ray LIDAR intersection against all track wall segments."""
        angles = self.angle + self.RAY_ANGLES
        dirs = np.stack([np.cos(angles), np.sin(angles)], axis=1)  # (9, 2)

        origin = np.array([self.x, self.y], dtype=np.float32)
        seg_vec = wall_ends - wall_starts  # (M, 2)
        ao = wall_starts - origin          # (M, 2)

        # Broadcast: dirs (9, 1, 2), seg_vec (1, M, 2), ao (1, M, 2)
        d = dirs[:, None, :]
        s = seg_vec[None, :, :]
        a = ao[None, :, :]

        denom = d[:, :, 0] * s[:, :, 1] - d[:, :, 1] * s[:, :, 0]
        valid_denom = np.abs(denom) > 1e-6
        safe_denom = np.where(valid_denom, denom, 1.0)

        t = (a[:, :, 0] * s[:, :, 1] - a[:, :, 1] * s[:, :, 0]) / safe_denom
        u = (a[:, :, 0] * d[:, :, 1] - a[:, :, 1] * d[:, :, 0]) / safe_denom

        hit = valid_denom & (t >= 0.0) & (t <= self.MAX_RAY_DIST) & (u >= 0.0) & (u <= 1.0)
        dists = np.where(hit, t, self.MAX_RAY_DIST)

        min_dists = np.min(dists, axis=1)  # (9,)
        endpoints = origin + dirs * min_dists[:, None]
        return min_dists, endpoints

    def check_collision(self, wall_starts, wall_ends):
        """Returns True if the car's bounding circle touches any wall segment."""
        p = np.array([self.x, self.y], dtype=np.float32)
        ab = wall_ends - wall_starts
        ap = p - wall_starts
        ab_len_sq = np.sum(ab * ab, axis=1) + 1e-8
        proj = np.clip(np.sum(ap * ab, axis=1) / ab_len_sq, 0.0, 1.0)
        closest = wall_starts + proj[:, None] * ab
        min_dist = float(np.min(np.linalg.norm(p - closest, axis=1)))
        return min_dist < self.CAR_RADIUS


if __name__ == "__main__":
    # Manual test-drive mode: WASD / Arrows to drive, 1-4 to switch tracks, R to reset
    import math
    import pygame
    from tracks import Track

    pygame.init()
    screen = pygame.display.set_mode((1000, 700))
    pygame.display.set_caption("Physics & LIDAR Test Drive — WASD/Arrows | 1-4 Tracks | R Reset")
    font = pygame.font.SysFont("consolas", 16, bold=True)
    clock = pygame.time.Clock()

    track = Track("circuit")
    car = Car(track.start_pos[0], track.start_pos[1], track.start_angle)
    crashed = False
    running = True

    while running:
        for event in pygame.event.get():
            if event.type == pygame.QUIT:
                running = False
            elif event.type == pygame.KEYDOWN:
                if event.key == pygame.K_ESCAPE:
                    running = False
                elif event.key == pygame.K_r:
                    car.reset(track.start_pos[0], track.start_pos[1], track.start_angle)
                    crashed = False
                elif event.key in (pygame.K_1, pygame.K_2, pygame.K_3, pygame.K_4):
                    names = {pygame.K_1: "oval", pygame.K_2: "circuit", pygame.K_3: "chicane", pygame.K_4: "random"}
                    track = Track(names[event.key])
                    car.reset(track.start_pos[0], track.start_pos[1], track.start_angle)
                    crashed = False

        keys = pygame.key.get_pressed()
        throttle = (1.0 if (keys[pygame.K_UP] or keys[pygame.K_w]) else 0.0) - (
            1.0 if (keys[pygame.K_DOWN] or keys[pygame.K_s]) else 0.0
        )
        steer = (1.0 if (keys[pygame.K_RIGHT] or keys[pygame.K_d]) else 0.0) - (
            1.0 if (keys[pygame.K_LEFT] or keys[pygame.K_a]) else 0.0
        )

        if not crashed:
            car.step(steer, throttle)
            crashed = car.check_collision(track.wall_starts, track.wall_ends)

        dists, endpoints = car.cast_rays(track.wall_starts, track.wall_ends)

        # Render track
        screen.fill((20, 22, 28))
        inner = track.inner_wall.astype(int).tolist()
        outer = track.outer_wall.astype(int).tolist()
        n = len(inner)
        for i in range(n):
            j = (i + 1) % n
            pygame.draw.polygon(screen, (45, 50, 60), [outer[i], outer[j], inner[j], inner[i]])
            curb = (210, 55, 65) if i % 2 == 0 else (230, 235, 240)
            pygame.draw.line(screen, curb, outer[i], outer[j], 3)
            pygame.draw.line(screen, curb, inner[i], inner[j], 3)
        pygame.draw.line(screen, (255, 220, 60), inner[0], outer[0], 4)

        # Render twin rear-tire drift skid marks
        for pt in car.skid_marks:
            pygame.draw.circle(screen, (18, 20, 24), (int(pt[0]), int(pt[1])), 2)

        # Render 9 LIDAR rays (green = clear, red = wall close)
        for dist, end_pt in zip(dists, endpoints):
            ratio = float(np.clip(dist / Car.MAX_RAY_DIST, 0.0, 1.0))
            col = (int(240 * (1 - ratio)), int(220 * ratio), 70)
            pygame.draw.line(screen, col, (int(car.x), int(car.y)), (int(end_pt[0]), int(end_pt[1])), 1)
            pygame.draw.circle(screen, col, (int(end_pt[0]), int(end_pt[1])), 3)

        # Render car body
        length, width = 16, 9
        cos_a, sin_a = math.cos(car.angle), math.sin(car.angle)
        corners = [
            (car.x + lx * cos_a - ly * sin_a, car.y + lx * sin_a + ly * cos_a)
            for lx, ly in [(length, -width * 0.7), (length, width * 0.7), (-length, width), (-length, -width)]
        ]
        body_col = (240, 70, 70) if crashed else (65, 220, 150)
        pygame.draw.polygon(screen, body_col, corners)
        pygame.draw.polygon(screen, (255, 255, 255), corners, 1)

        # HUD
        status = "CRASHED! Press R to reset" if crashed else ("DRIFTING!" if abs(car.v_lateral) > 25 else "GRIP")
        hud = f"TRACK: {track.name.upper()} | SPEED: {int(car.v_forward * 0.65):3d} km/h | SLIP: {int(abs(car.v_lateral)):3d} | {status}"
        hud_col = (245, 90, 90) if crashed else ((255, 195, 65) if status == "DRIFTING!" else (235, 240, 248))
        screen.blit(font.render(hud, True, hud_col), (20, 16))

        pygame.display.flip()
        clock.tick(60)

    pygame.quit()