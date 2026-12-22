export interface TrackData {
  name: string;
  width: number;
  centerline: [number, number][];
  inner_wall: [number, number][];
  outer_wall: [number, number][];
  tangents: [number, number][];
}

export interface RewardEvent {
  delta: number;
  label: string;
  t: number;
}

export interface AgentFrame {
  id: 'gen_1' | 'gen_100' | 'gen_500';
  label: string;
  color: string;
  x: number;
  y: number;
  angle: number;
  speed_kmh: number;
  v_forward: number;
  v_lateral: number;
  steer: number;
  throttle: number;
  laps: number;
  crashes: number;
  crashed_now: boolean;
  last_crash_pos: [number, number] | null;
  drifting: boolean;
  step_reward: number;
  ep_return: number;
  lap_time: number;
  last_lap_time: number | null;
  just_completed_lap: boolean;
  progress_pct: number;
  intent: string;
  reward_events: RewardEvent[];
  ray_dists: number[];
  ray_endpoints: [number, number][];
  activations: number[][];
}

export interface BenchmarkSummary {
  completion_pct: number;
  crash_pct: number;
  avg_speed_kmh: number;
  avg_lap_time_s: number | null;
}

export interface CurvePoint {
  step: number;
  reward: number;
  ep_len: number;
}

export interface StoryData {
  num_circuits: number;
  featured_unseen_seed: number;
  gen_100: BenchmarkSummary;
  gen_500: BenchmarkSummary;
  training_curve: CurvePoint[];
}

export interface ScreenPin {
  x: number;
  y: number;
  visible: boolean;
}

export interface PinPositions {
  agent: ScreenPin;
  impact: ScreenPin;
}

export type CameraMode =
  | 'chase'
  | 'trackside'
  | 'cockpit'
  | 'helicopter'
  | 'aerial_orbit'
  | 'topdown'
  | 'orbit';
export type LightingTheme = 'golden' | 'night';
export type ViewportBias = 'center' | 'left' | 'right';

export interface TelemetryRefState {
  agents: Record<string, AgentFrame>;
  weights: Record<string, number[][][]>;
  paused: boolean;
  simSpeed: number;
}

export const WORLD_SCALE = 0.1;
export const WORLD_CENTER_X = 500;
export const WORLD_CENTER_Y = 350;

export function simToWorld(x: number, y: number): [number, number] {
  return [(x - WORLD_CENTER_X) * WORLD_SCALE, (y - WORLD_CENTER_Y) * WORLD_SCALE];
}