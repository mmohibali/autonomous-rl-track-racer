import { useEffect, useRef, useState } from 'react';
import { RotateCcw, X } from 'lucide-react';
import type {
  AgentFrame,
  CameraMode,
  LightingTheme,
  PinPositions,
  StoryData,
  TelemetryRefState,
  ViewportBias,
} from '../types';
import type { HudSnapshot } from '../hooks/useTelemetry';

const STORY_DURATION = 54.0;

interface StoryDirectorProps {
  autoRecord?: boolean;
  telemetryRef: React.MutableRefObject<TelemetryRefState>;
  pinPositionsRef: React.MutableRefObject<PinPositions>;
  subscribeHud: (cb: (snap: HudSnapshot) => void) => () => void;
  sendCommand: (payload: Record<string, unknown>) => void;
  onSetCamera: (mode: CameraMode) => void;
  onSetTheme: (theme: LightingTheme) => void;
  onSetViewportBias: (bias: ViewportBias) => void;
  onSetFocusAgent: (id: 'gen_1' | 'gen_100' | 'gen_500') => void;
  onSetLayers: (opts: { ghost: boolean; lidar: boolean; trail: boolean; bloom: boolean }) => void;
  onExit: () => void;
}

type ChapterId = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7;

function getChapter(t: number): ChapterId {
  if (t < 6.0) return 0; // Cold open: Golden-Hour Trackside Drift Pass + Kinetic Title
  if (t < 13.0) return 1; // Setup: Cinema Drone Aerial Orbit + Floating AGENT Pin + Spec Chips
  if (t < 23.0) return 2; // How PPO Works: Full Architectural RL Flow Diagram + Live Chase Inset
  if (t < 33.5) return 3; // Curriculum: Real 966k TensorBoard Curve + Stage Insights + 4x Split
  if (t < 38.5) return 4; // Action Cut 1: High-Speed Chase + Minimal F1 Telemetry + Shift LEDs
  if (t < 43.0) return 5; // Action Cut 2: Onboard F1 Halo T-Cam POV + Peak Speed Banner
  if (t < 49.5) return 6; // Generalization Twist: Unseen Seed #2043 + IMPACT Pin + 14% vs 100%
  return 7; // Mic-Drop Closer: Night GP Trackside Finale (Headlights + Neon + Bloom)
}

const CHAPTER_LABELS = [
  '01 // INTRO',
  '02 // SIMULATION',
  '03 // PPO LOOP',
  '04 // CURRICULUM',
  '05 // TELEMETRY',
  '06 // ONBOARD',
  '07 // GENERALIZATION',
  '08 // NIGHT FINALE',
];

function computeGearAndRpm(speedKmh: number) {
  if (speedKmh < 5) return { gear: 'N', rpmRatio: 0.12 };
  const bands = [0, 48, 86, 124, 162, 198, 226, 260];
  let gear = 1;
  for (let i = 1; i < bands.length; i++) {
    if (speedKmh >= bands[i - 1]) gear = i;
  }
  const low = bands[gear - 1];
  const high = bands[gear];
  const frac = Math.max(0, Math.min(1, (speedKmh - low) / (high - low)));
  return { gear: String(gear), rpmRatio: 0.38 + frac * 0.62 };
}

function getCurriculumInsight(step: number) {
  if (step < 120000) {
    return {
      stage: 'STAGE 1 · OVAL SPEEDWAY',
      color: 'text-sky-400',
      text: 'Learns continuous steering stability and full-throttle acceleration off the line.',
    };
  }
  if (step < 265000) {
    return {
      stage: 'STAGE 2 · GRAND PRIX CIRCUIT',
      color: 'text-sky-300',
      text: 'Discovers apex braking zones and counter-steering through sweeping bends.',
    };
  }
  if (step < 512000) {
    return {
      stage: 'STAGE 3 · CHICANE + REWARD HACKING FIX',
      color: 'text-amber-400',
      text: 'Agent learned to park at 0 km/h before tight hairpins (-10 timeout < -25 crash) — fixed with -0.25/step anti-stall.',
    };
  }
  return {
    stage: 'STAGE 4 · MIXED CHICANE + PROCEDURAL RANDOM',
    color: 'text-emerald-400',
    text: 'Vectorized 2× Chicane + 2× Random tracks prevents forgetting and surges mean reward to 9,161.',
  };
}

export function StoryDirector({
  autoRecord = false,
  telemetryRef,
  pinPositionsRef,
  subscribeHud,
  sendCommand,
  onSetCamera,
  onSetTheme,
  onSetViewportBias,
  onSetFocusAgent,
  onSetLayers,
  onExit,
}: StoryDirectorProps) {
  const [elapsed, setElapsed] = useState(0);
  const [storyData, setStoryData] = useState<StoryData | null>(null);
  const [hud, setHud] = useState<HudSnapshot>({ agents: [], paused: false, simSpeed: 1 });

  const startRef = useRef<number>(performance.now());
  const appliedChapterRef = useRef<number>(-1);
  const agentPinRef = useRef<HTMLDivElement>(null);
  const impactPinRef = useRef<HTMLDivElement>(null);
  const nnCanvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => subscribeHud(setHud), [subscribeHud]);

  useEffect(() => {
    fetch('/story_data.json')
      .then((r) => r.json())
      .then((d: StoryData) => setStoryData(d))
      .catch(() => {
        setStoryData({
          num_circuits: 50,
          featured_unseen_seed: 2043,
          gen_100: { completion_pct: 14.0, crash_pct: 86.0, avg_speed_kmh: 166.2, avg_lap_time_s: 5.5 },
          gen_500: { completion_pct: 100.0, crash_pct: 0.0, avg_speed_kmh: 193.1, avg_lap_time_s: 5.52 },
          training_curve: [],
        });
      });
  }, []);

  // Master 54s Story Clock + 60Hz 3D Pin DOM positioning + Chapter 2 Live Policy Canvas
  useEffect(() => {
    startRef.current = performance.now();
    appliedChapterRef.current = -1;
    let rafId = 0;
    let lastUiTick = 0;
    let lastNnDraw = 0;

    const loop = (now: number) => {
      const sec = Math.min(STORY_DURATION, (now - startRef.current) / 1000);

      if (now - lastUiTick >= 45) {
        lastUiTick = now;
        setElapsed(sec);
      }

      const pins = pinPositionsRef.current;
      if (agentPinRef.current) {
        if (pins.agent.visible) {
          agentPinRef.current.style.opacity = '1';
          agentPinRef.current.style.transform = `translate3d(${pins.agent.x}px, ${pins.agent.y}px, 0)`;
        } else {
          agentPinRef.current.style.opacity = '0';
        }
      }
      if (impactPinRef.current) {
        if (pins.impact.visible) {
          impactPinRef.current.style.opacity = '1';
          impactPinRef.current.style.transform = `translate3d(${pins.impact.x}px, ${pins.impact.y}px, 0)`;
        } else {
          impactPinRef.current.style.opacity = '0';
        }
      }

      // Live PyTorch Policy Network inside Chapter 2
      if (nnCanvasRef.current && now - lastNnDraw >= 45) {
        lastNnDraw = now;
        const ctx = nnCanvasRef.current.getContext('2d');
        const agent = telemetryRef.current.agents['gen_500'];
        const weights = telemetryRef.current.weights['gen_500'];
        if (ctx && agent?.activations?.length === 4 && weights?.length === 3) {
          const W = nnCanvasRef.current.width;
          const H = nnCanvasRef.current.height;
          ctx.clearRect(0, 0, W, H);
          const layerX = [24, 96, 168, 232];

          ctx.strokeStyle = 'rgba(255,255,255,0.05)';
          ctx.lineWidth = 1;
          layerX.forEach((lx) => {
            ctx.beginPath();
            ctx.moveTo(lx, 4);
            ctx.lineTo(lx, H - 18);
            ctx.stroke();
          });

          const areaH = H - 22;
          const pos: [number, number][][] = agent.activations.map((acts, lIdx) => {
            const sp = areaH / (acts.length + 1);
            return acts.map((_, i) => [layerX[lIdx], 4 + sp * (i + 1)]);
          });

          for (let l = 0; l < 3; l++) {
            const wMat = weights[l];
            const inActs = agent.activations[l];
            for (let o = 0; o < pos[l + 1].length; o++) {
              const [x2, y2] = pos[l + 1][o];
              for (let i = 0; i < pos[l].length; i++) {
                const sig = inActs[i] * wMat[o][i];
                const aSig = Math.abs(sig);
                if (aSig < 0.2) continue;
                ctx.strokeStyle =
                  sig > 0
                    ? `rgba(16,185,129,${Math.min(0.88, aSig * 0.65)})`
                    : `rgba(244,63,94,${Math.min(0.88, aSig * 0.65)})`;
                ctx.lineWidth = Math.min(1.6, aSig * 0.9);
                ctx.beginPath();
                ctx.moveTo(pos[l][i][0], pos[l][i][1]);
                ctx.lineTo(x2, y2);
                ctx.stroke();
              }
            }
          }

          for (let l = 0; l < 4; l++) {
            const acts = agent.activations[l];
            for (let i = 0; i < acts.length; i++) {
              const [px, py] = pos[l][i];
              const v = Math.max(-1, Math.min(1, acts[i]));
              const s = l === 3 ? 4.4 : 3.0;
              ctx.fillStyle =
                v >= 0
                  ? `rgb(${Math.round(20 + 25 * v)}, ${Math.round(115 + 140 * v)}, ${Math.round(95 + 100 * v)})`
                  : `rgb(${Math.round(125 + 130 * -v)}, ${Math.round(32 + 20 * (1 + v))}, ${Math.round(52 + 24 * (1 + v))})`;
              ctx.fillRect(px - s, py - s, s * 2, s * 2);
            }
          }

          const outPos = pos[3];
          ctx.fillStyle = '#a1a1aa';
          ctx.font = '8.5px "JetBrains Mono", monospace';
          ctx.textAlign = 'left';
          ctx.fillText('STR', outPos[0][0] + 8, outPos[0][1] + 3);
          ctx.fillText('GAS', outPos[1][0] + 8, outPos[1][1] + 3);

          ctx.fillStyle = '#71717a';
          ctx.textAlign = 'center';
          ['IN·13', 'H1·16', 'H2·16', 'OUT'].forEach((lbl, idx) => ctx.fillText(lbl, layerX[idx], H - 3));
        }
      }

      if (sec < STORY_DURATION) {
        rafId = requestAnimationFrame(loop);
      } else {
        (window as unknown as Record<string, unknown>).__STORY_DONE__ = true;
      }
    };

    (window as unknown as Record<string, unknown>).__STORY_DONE__ = false;
    rafId = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(rafId);
      onSetViewportBias('center');
      sendCommand({ cmd: 'set_speed', speed: 1 });
    };
  }, [onSetViewportBias, pinPositionsRef, sendCommand, telemetryRef]);

  const chapter = getChapter(elapsed);

  // Director Choreography across all 8 chapters
  useEffect(() => {
    if (appliedChapterRef.current === chapter) return;
    appliedChapterRef.current = chapter;

    const seed = storyData?.featured_unseen_seed ?? 2043;

    if (chapter === 0) {
      onSetTheme('golden');
      onSetFocusAgent('gen_500');
      onSetViewportBias('center');
      onSetLayers({ ghost: false, lidar: false, trail: true, bloom: false });
      sendCommand({ cmd: 'set_speed', speed: 1 });
      sendCommand({ cmd: 'set_track', track: 'chicane' });
      onSetCamera('trackside');
    } else if (chapter === 1) {
      onSetTheme('golden');
      onSetViewportBias('center');
      onSetLayers({ ghost: true, lidar: true, trail: true, bloom: false });
      onSetCamera('aerial_orbit');
    } else if (chapter === 2) {
      onSetTheme('golden');
      onSetViewportBias('left');
      onSetLayers({ ghost: false, lidar: true, trail: true, bloom: false });
      sendCommand({ cmd: 'set_speed', speed: 1 });
      onSetCamera('chase');
    } else if (chapter === 3) {
      onSetTheme('golden');
      onSetViewportBias('right');
      onSetLayers({ ghost: true, lidar: false, trail: true, bloom: false });
      sendCommand({ cmd: 'reset' });
      sendCommand({ cmd: 'set_speed', speed: 4 });
      onSetCamera('topdown');
    } else if (chapter === 4) {
      onSetTheme('golden');
      onSetViewportBias('center');
      onSetLayers({ ghost: true, lidar: true, trail: true, bloom: false });
      sendCommand({ cmd: 'set_speed', speed: 1 });
      onSetCamera('chase');
    } else if (chapter === 5) {
      onSetTheme('golden');
      onSetViewportBias('center');
      onSetLayers({ ghost: true, lidar: true, trail: true, bloom: false });
      sendCommand({ cmd: 'set_speed', speed: 1 });
      onSetCamera('cockpit');
    } else if (chapter === 6) {
      onSetTheme('golden');
      onSetViewportBias('center');
      onSetLayers({ ghost: true, lidar: false, trail: true, bloom: false });
      sendCommand({ cmd: 'set_speed', speed: 2 });
      sendCommand({ cmd: 'set_track', track: 'random', seed });
      onSetCamera('topdown');
    } else if (chapter === 7) {
      // Mic-drop Night GP Finale: Stadium floodlights + Twin Headlights + Neon Barriers + Bloom
      onSetTheme('night');
      onSetViewportBias('center');
      onSetLayers({ ghost: false, lidar: true, trail: true, bloom: true });
      sendCommand({ cmd: 'set_speed', speed: 1 });
      onSetCamera('trackside');
    }
  }, [
    chapter,
    storyData,
    onSetCamera,
    onSetFocusAgent,
    onSetLayers,
    onSetTheme,
    onSetViewportBias,
    sendCommand,
  ]);

  const handleRestart = () => {
    appliedChapterRef.current = -1;
    startRef.current = performance.now();
    setElapsed(0);
  };

  const hero: AgentFrame | undefined = hud.agents.find((a) => a.id === 'gen_500');
  const g100: AgentFrame | undefined = hud.agents.find((a) => a.id === 'gen_100');

  // Animated TensorBoard curve progress during Chapter 3 (23.2s -> 32.2s)
  const curveProgress = Math.max(0, Math.min(1, (elapsed - 23.2) / 9.0));
  const curvePts = storyData?.training_curve ?? [];
  const visibleCurveCount = Math.max(2, Math.floor(curvePts.length * curveProgress));
  const slicedCurve = curvePts.slice(0, visibleCurveCount);
  const currentCurvePt = slicedCurve[slicedCurve.length - 1];
  const insight = getCurriculumInsight(currentCurvePt?.step ?? 0);

  const buildCurveSvgPath = () => {
    if (slicedCurve.length < 2) return { line: '', area: '', lastX: 46, lastY: 224 };
    const x0 = 46;
    const x1 = 552;
    const y0 = 224;
    const y1 = 22;
    const maxStep = 970000;
    const maxRew = 9600;
    const coords = slicedCurve.map((p) => [
      x0 + (p.step / maxStep) * (x1 - x0),
      y0 - (Math.max(0, p.reward) / maxRew) * (y0 - y1),
    ]);
    const line = coords.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
    const last = coords[coords.length - 1];
    const area = `${line} L${last[0].toFixed(1)},${y0} L${coords[0][0].toFixed(1)},${y0} Z`;
    return { line, area, lastX: last[0], lastY: last[1] };
  };
  const curveSvg = buildCurveSvgPath();

  const showAgentPin = chapter === 1 || chapter === 4 || chapter === 6;
  const showImpactPin = chapter === 6 && Boolean(g100?.last_crash_pos);
  const showBenchmarkReveal = chapter === 6 && elapsed >= 45.6;
  const benchmarkAnimProgress = Math.max(0, Math.min(1, (elapsed - 45.7) / 1.1));
  const outroFadeOpacity = elapsed > 53.1 ? Math.min(1, (elapsed - 53.1) / 0.85) : 0;

  const { gear, rpmRatio } = computeGearAndRpm(hero?.speed_kmh ?? 0);
  const litLeds = Math.round(rpmRatio * 15);

  return (
    <div className="pointer-events-none fixed inset-0 z-20 overflow-hidden select-none">
      {/* SMOOTH CINEMATIC SCENE-CUT DIP TRANSITION */}
      <div
        key={`cut-${chapter}`}
        className="pointer-events-none fixed inset-0 z-40 bg-[#05080f] animate-cut-flash"
      />

      {/* SUBTLE DOCUMENTARY VIEWFINDER CORNER BRACKETS */}
      <div className="pointer-events-none fixed inset-4 z-30">
        <div className="absolute left-0 top-0 h-4 w-4 border-l-2 border-t-2 border-white/40" />
        <div className="absolute right-0 top-0 h-4 w-4 border-r-2 border-t-2 border-white/40" />
        <div className="absolute bottom-0 left-0 h-4 w-4 border-b-2 border-l-2 border-white/40" />
        <div className="absolute bottom-0 right-0 h-4 w-4 border-b-2 border-r-2 border-white/40" />
      </div>

      {/* TOP EDITORIAL HEADER BAR */}
      <div className="fixed left-7 right-7 top-5 z-30 flex items-center justify-between">
        <div className="flex items-center gap-2.5 bg-[#06090f]/70 px-2.5 py-1 border border-white/10">
          <span className="h-2 w-2 bg-emerald-400 animate-pulse" />
          <span className="font-telemetry text-[10px] font-semibold tracking-[0.2em] text-white/90">
            SIMULATION FOOTAGE · {CHAPTER_LABELS[chapter]}
          </span>
        </div>

        {!autoRecord && (
          <div className="pointer-events-auto flex items-center gap-1.5 opacity-60 hover:opacity-100 transition-opacity">
            <button
              onClick={handleRestart}
              className="flex items-center gap-1 border border-zinc-700 bg-[#09090b]/85 px-2.5 py-1 font-telemetry text-[10px] text-zinc-200 hover:bg-zinc-800"
            >
              <RotateCcw className="h-3 w-3" /> REPLAY
            </button>
            <button
              onClick={onExit}
              className="flex items-center gap-1 border border-zinc-700 bg-[#09090b]/85 px-2.5 py-1 font-telemetry text-[10px] text-zinc-200 hover:bg-zinc-800"
            >
              <X className="h-3 w-3" /> EXIT STORY
            </button>
          </div>
        )}
      </div>

      {/* 3D-TRACKED FLOATING AGENT PIN */}
      <div
        ref={agentPinRef}
        className={`fixed left-0 top-0 z-25 will-change-transform transition-opacity duration-200 ${
          showAgentPin ? '' : 'hidden'
        }`}
        style={{ opacity: 0 }}
      >
        <div className="-translate-x-1/2 -translate-y-full pb-3 flex flex-col items-center">
          <div className="border border-emerald-400/75 bg-[#070a0f]/94 px-2.5 py-1 shadow-xl">
            <div className="flex items-center gap-1.5 font-telemetry text-[10px] font-bold tracking-wider text-emerald-400">
              <span className="h-1.5 w-1.5 bg-emerald-400" />
              AGENT · PPO FINAL
            </div>
            {hero && (
              <div className="font-telemetry text-[9px] text-zinc-300">
                {hero.speed_kmh} KM/H {hero.drifting ? '· DRIFTING' : '· OPTIMAL LINE'}
              </div>
            )}
          </div>
          <div className="h-5 w-px bg-emerald-400/80" />
          <div className="h-2 w-2 rounded-full border border-emerald-300 bg-emerald-400" />
        </div>
      </div>

      {/* 3D-TRACKED FLOATING RED IMPACT PIN (CHAPTER 6: GEN 100 CRASH SITE) */}
      <div
        ref={impactPinRef}
        className={`fixed left-0 top-0 z-25 will-change-transform transition-opacity duration-200 ${
          showImpactPin ? '' : 'hidden'
        }`}
        style={{ opacity: 0 }}
      >
        <div className="-translate-x-1/2 -translate-y-full pb-3 flex flex-col items-center">
          <div className="border border-rose-500 bg-[#18070b]/96 px-2.5 py-1 shadow-xl">
            <div className="flex items-center gap-1.5 font-telemetry text-[10px] font-bold tracking-wider text-rose-400">
              <span className="h-1.5 w-1.5 bg-rose-500 animate-ping" />
              IMPACT · GEN 100
            </div>
            <div className="font-telemetry text-[9px] text-rose-200/90">
              OVERSTEERED UNSEEN APEX
            </div>
          </div>
          <div className="h-6 w-px bg-rose-500" />
          <div className="h-2.5 w-2.5 rounded-full border-2 border-rose-200 bg-rose-500" />
        </div>
      </div>

      {/* ================= CHAPTER 0: COLD OPEN TITLE ================= */}
      {chapter === 0 && (
        <div key="ch0" className="fixed inset-x-10 bottom-12 flex flex-col items-start animate-story-up">
          <div className="bg-emerald-500 px-2.5 py-0.5 font-telemetry text-[11px] font-bold tracking-[0.22em] text-zinc-950 uppercase">
            REINFORCEMENT LEARNING · FROM SCRATCH
          </div>
          <h1 className="mt-2 text-6xl font-extrabold tracking-tight text-white uppercase drop-shadow-[0_4px_24px_rgba(0,0,0,0.85)]">
            TEACHING AN AI TO RACE
          </h1>
          <p className="mt-2 max-w-xl bg-[#070a0f]/86 border-l-2 border-emerald-400 px-3.5 py-2 font-telemetry text-xs leading-relaxed text-zinc-200">
            Zero hardcoded racing lines. One compact PyTorch policy network learning 225 km/h drift physics through 966,000 steps of trial and error.
          </p>
        </div>
      )}

      {/* ================= CHAPTER 1: SIMULATION SETUP (CINEMA DRONE ORBIT) ================= */}
      {chapter === 1 && (
        <div key="ch1" className="fixed inset-x-10 bottom-10 flex flex-wrap items-end justify-between gap-4 animate-story-up">
          <div className="max-w-lg border border-zinc-700/80 bg-[#070a0f]/92 p-4">
            <div className="font-telemetry text-[10px] font-bold tracking-[0.18em] text-emerald-400 uppercase">
              01 // THE ENVIRONMENT
            </div>
            <div className="mt-1 text-2xl font-bold tracking-wide text-white uppercase">
              CUSTOM 2D DRIFT PHYSICS + 3D WEBGL STUDIO
            </div>
            <p className="mt-1 font-telemetry text-[11px] text-zinc-300">
              Decoupled NumPy simulation streams live lateral tire-slip physics, 9-ray vectorized LIDAR, and real-time PyTorch activations at 60 Hz.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {[
              ['9-RAY LIDAR', 'VECTORIZED NUMPY'],
              ['1,100 FPS', 'CPU TRAINING'],
              ['PPO ACTOR', '13 → 16 → 16 → 2'],
              ['50+ TRACKS', 'FOURIER PROCEDURAL'],
            ].map(([top, sub]) => (
              <div key={top} className="border border-zinc-700/80 bg-[#070a0f]/92 px-3.5 py-2">
                <div className="font-telemetry text-xs font-bold text-white">{top}</div>
                <div className="font-telemetry text-[9px] tracking-wider text-zinc-400">{sub}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ================= CHAPTER 2: ARCHITECTURAL RL LOOP DIAGRAM (ZERO CLIPPING) ================= */}
      {chapter === 2 && (
        <div key="ch2" className="fixed inset-0 animate-story-in">
          {/* Exact 4-band matte studio frame around the transparent 3D Chase cutout (left:3.5%..43.5%, top:16%..88%) */}
          <div className="fixed left-0 right-0 top-0 h-[16%] bg-[#06090f] flex flex-col justify-end px-[3.5%] pb-2.5 border-b border-zinc-800/80">
            <div className="flex items-end justify-between gap-4">
              <div>
                <div className="font-telemetry text-[10px] font-bold tracking-[0.2em] text-emerald-400 uppercase">
                  02 // HOW PROXIMAL POLICY OPTIMIZATION WORKS
                </div>
                <h2 className="text-3xl font-extrabold leading-tight tracking-wide text-white uppercase">
                  CLOSED-LOOP CONTROL · 60 DECISIONS / SEC
                </h2>
              </div>
              <div className="hidden md:flex items-center gap-2 font-telemetry text-[10px] text-zinc-400">
                <span className="border border-sky-500/40 bg-sky-500/10 px-2 py-0.5 text-sky-300">S_t OBSERVE</span>
                <span>→</span>
                <span className="border border-violet-500/40 bg-violet-500/10 px-2 py-0.5 text-violet-300">π_θ POLICY</span>
                <span>→</span>
                <span className="border border-emerald-500/40 bg-emerald-500/10 px-2 py-0.5 text-emerald-300">A_t ACT</span>
                <span>→</span>
                <span className="border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-amber-300">R_t REWARD</span>
              </div>
            </div>
          </div>

          {/* Left safe margin */}
          <div className="fixed left-0 top-[16%] bottom-[11%] w-[3.5%] bg-[#06090f]" />

          {/* Bottom matte studio footer */}
          <div className="fixed left-0 right-0 bottom-0 h-[11%] bg-[#06090f] border-t border-zinc-800/80 flex items-center justify-between px-[3.5%]">
            <div className="font-telemetry text-[10px] text-zinc-400">
              <span className="text-emerald-400 font-bold">LOOP:</span> 9 LIDAR RAYS + 4 VELOCITY STATES → TANH MLP FORWARD PASS → CONTINUOUS STEER & THROTTLE → SCALAR REWARD
            </div>
            <div className="font-telemetry text-[10px] text-zinc-500">
              NO HARDCODED WAYPOINTS · END-TO-END PPO
            </div>
          </div>

          {/* Transparent Live 3D Chase Window Frame */}
          <div className="fixed left-[3.5%] top-[16%] bottom-[11%] w-[40%] border border-emerald-400/50">
            <div className="absolute left-3 top-2.5 flex items-center gap-2 bg-[#06090f]/88 border border-emerald-500/35 px-2.5 py-1">
              <span className="h-1.5 w-1.5 bg-emerald-400 animate-pulse" />
              <span className="font-telemetry text-[9.5px] font-bold tracking-wider text-emerald-300">
                ENVIRONMENT · LIVE 3D CHASE
              </span>
            </div>
            {hero && (
              <div className="absolute bottom-3 left-3 right-3 bg-[#06090f]/90 border-l-2 border-emerald-400 px-3 py-1.5 font-telemetry text-[10.5px] text-zinc-100">
                {hero.intent}
              </div>
            )}
          </div>

          {/* Right 56.5%: Full Architectural RL Flow Diagram with Animated SVG Signal Connectors */}
          <div className="fixed left-[43.5%] right-0 top-[16%] bottom-[11%] bg-[#06090f] flex items-center justify-center pl-8 pr-[3.5%] py-4">
            {/* Animated Bridge Arrows from Live 3D Environment into Diagram */}
            <svg
              className="pointer-events-none absolute left-0 top-0 h-full w-8"
              viewBox="0 0 32 400"
              preserveAspectRatio="none"
            >
              {/* ENV -> 01 OBSERVATION (Top arrow going right) */}
              <line
                x1="0"
                y1="100"
                x2="26"
                y2="100"
                stroke="#38bdf8"
                strokeWidth="2"
                strokeDasharray="6 4"
                className="animate-dash-flow"
              />
              <polygon points="24,94 32,100 24,106" fill="#38bdf8" />

              {/* 03 ACTION / 04 REWARD -> ENV (Bottom feedback arrow going left) */}
              <line
                x1="32"
                y1="300"
                x2="6"
                y2="300"
                stroke="#10b981"
                strokeWidth="2"
                strokeDasharray="6 4"
                className="animate-dash-flow"
              />
              <polygon points="8,294 0,300 8,306" fill="#10b981" />
            </svg>

            {/* 2x2 Flow Grid with Dedicated Connector Lanes */}
            <div className="relative grid h-full w-full grid-cols-[1fr_28px_1fr] grid-rows-[1fr_28px_1fr]">
              {/* NODE 1 (TOP-LEFT): OBSERVATION + LARGER 9-RAY LIDAR RADAR */}
              <div className="flex flex-col justify-between border border-sky-500/35 bg-[#0b1019] p-3.5">
                <div className="flex items-center justify-between border-b border-zinc-800 pb-1.5">
                  <span className="font-telemetry text-[10.5px] font-bold tracking-widest text-sky-400">
                    01 · OBSERVATION (13-DIM)
                  </span>
                  <span className="font-telemetry text-[9px] text-zinc-500">STATE S_t</span>
                </div>
                <div className="flex flex-1 items-center justify-between gap-3 pt-2">
                  <svg
                    width="136"
                    height="92"
                    viewBox="0 0 130 88"
                    className="shrink-0 border border-zinc-800 bg-[#06090f]"
                  >
                    <path d="M13,78 A52,52 0 0,1 117,78" fill="none" stroke="#1e293b" strokeWidth="1" />
                    <path d="M33,78 A32,32 0 0,1 97,78" fill="none" stroke="#1e293b" strokeWidth="1" strokeDasharray="2 2" />
                    {(hero?.ray_dists ?? []).map((dist, idx) => {
                      const ang = -Math.PI + (idx / 8) * Math.PI;
                      const r = Math.min(52, (dist / 260) * 52);
                      const x2 = 65 + Math.cos(ang) * r;
                      const y2 = 78 + Math.sin(ang) * r;
                      const col = dist < 85 ? '#f43f5e' : dist < 150 ? '#f59e0b' : '#10b981';
                      return (
                        <g key={idx}>
                          <line x1="65" y1="78" x2={x2} y2={y2} stroke={col} strokeWidth="1.7" />
                          <circle cx={x2} cy={y2} r="2.4" fill={col} />
                        </g>
                      );
                    })}
                    <circle cx="65" cy="78" r="3.5" fill="#f8fafc" />
                  </svg>
                  <div className="flex-1 space-y-2 font-telemetry text-[10.5px]">
                    <div className="flex justify-between border-b border-zinc-800/70 pb-1">
                      <span className="text-zinc-500">SPEED</span>
                      <span className="font-bold text-white">{hero?.speed_kmh ?? 0} KM/H</span>
                    </div>
                    <div className="flex justify-between border-b border-zinc-800/70 pb-1">
                      <span className="text-zinc-500">LAT SLIP</span>
                      <span className="font-bold text-amber-300">{Math.round(Math.abs(hero?.v_lateral ?? 0))}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-zinc-500">FRONT RAY</span>
                      <span className="font-bold text-emerald-400">
                        {((hero?.ray_dists?.[4] ?? 0) * 0.1).toFixed(1)} M
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              {/* CONNECTOR: 01 OBS -> 02 POLICY (Horizontal Right Arrow) */}
              <div className="flex items-center justify-center">
                <svg width="28" height="24" viewBox="0 0 28 24">
                  <line
                    x1="0"
                    y1="12"
                    x2="20"
                    y2="12"
                    stroke="#a78bfa"
                    strokeWidth="2"
                    strokeDasharray="5 3"
                    className="animate-dash-flow"
                  />
                  <polygon points="18,7 27,12 18,17" fill="#a78bfa" />
                </svg>
              </div>

              {/* NODE 2 (TOP-RIGHT): LIVE PYTORCH POLICY NETWORK */}
              <div className="flex flex-col justify-between border border-violet-500/35 bg-[#0b1019] p-3.5">
                <div className="flex items-center justify-between border-b border-zinc-800 pb-1.5">
                  <span className="font-telemetry text-[10.5px] font-bold tracking-widest text-violet-400">
                    02 · POLICY NETWORK π_θ
                  </span>
                  <span className="font-telemetry text-[9px] text-zinc-500">PYTORCH MLP</span>
                </div>
                <div className="flex flex-1 items-center justify-center pt-1">
                  <canvas ref={nnCanvasRef} width={268} height={152} className="block max-w-full" />
                </div>
              </div>

              {/* CONNECTOR ROW: LEFT (REWARD -> POLICY UP-RIGHT) | CENTER | RIGHT (POLICY -> ACTION DOWN) */}
              <div className="flex items-center justify-center">
                <span className="font-telemetry text-[8.5px] tracking-widest text-amber-400/90">
                  ▲ PPO ADVANTAGE UPDATE
                </span>
              </div>
              <div className="flex items-center justify-center">
                <svg width="28" height="28" viewBox="0 0 28 28">
                  <line
                    x1="2"
                    y1="26"
                    x2="22"
                    y2="6"
                    stroke="#f59e0b"
                    strokeWidth="1.8"
                    strokeDasharray="4 3"
                    className="animate-dash-flow"
                  />
                  <polygon points="17,4 26,2 24,11" fill="#f59e0b" />
                </svg>
              </div>
              <div className="flex items-center justify-center">
                <svg width="24" height="28" viewBox="0 0 24 28">
                  <line
                    x1="12"
                    y1="0"
                    x2="12"
                    y2="20"
                    stroke="#10b981"
                    strokeWidth="2"
                    strokeDasharray="5 3"
                    className="animate-dash-flow"
                  />
                  <polygon points="7,18 12,27 17,18" fill="#10b981" />
                </svg>
              </div>

              {/* NODE 4 (BOTTOM-LEFT): LIVE REWARD SIGNAL */}
              <div className="flex flex-col justify-between border border-amber-500/35 bg-[#0b1019] p-3.5">
                <div className="flex items-center justify-between border-b border-zinc-800 pb-1.5">
                  <span className="font-telemetry text-[10.5px] font-bold tracking-widest text-amber-400">
                    04 · REWARD SIGNAL
                  </span>
                  <span className="font-telemetry text-[10px] font-bold text-emerald-400">
                    RET +{(hero?.ep_return ?? 0).toFixed(0)}
                  </span>
                </div>
                <div className="mt-2 flex items-baseline justify-between border border-zinc-800 bg-[#06090f] px-3 py-1.5 font-telemetry">
                  <span className="text-[9.5px] text-zinc-400">STEP REWARD R_t</span>
                  <span className={`text-lg font-bold ${(hero?.step_reward ?? 0) >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                    {(hero?.step_reward ?? 0) >= 0 ? '+' : ''}
                    {(hero?.step_reward ?? 0).toFixed(3)}
                  </span>
                </div>
                <div className="mt-2 flex-1 space-y-1 font-telemetry text-[9.5px]">
                  {(hero?.reward_events ?? []).slice(0, 3).map((ev, idx) => (
                    <div key={idx} className="flex items-center justify-between">
                      <span className={ev.delta >= 0 ? 'text-emerald-300' : 'text-rose-400'}>
                        {ev.delta >= 0 ? `+${ev.delta.toFixed(1)}` : ev.delta.toFixed(1)} · {ev.label}
                      </span>
                      <span className="text-zinc-500">{ev.t}s</span>
                    </div>
                  ))}
                </div>
                <div className="mt-1.5 border-t border-zinc-800 pt-1.5 font-telemetry text-[8.5px] text-zinc-500">
                  +SPEED·ALIGN · +10 GATE · -0.25 STALL · -25 CRASH
                </div>
              </div>

              {/* CONNECTOR: 03 ACTION -> 04 REWARD / ENV (Horizontal Left Arrow) */}
              <div className="flex items-center justify-center">
                <svg width="28" height="24" viewBox="0 0 28 24">
                  <line
                    x1="28"
                    y1="12"
                    x2="8"
                    y2="12"
                    stroke="#10b981"
                    strokeWidth="2"
                    strokeDasharray="5 3"
                    className="animate-dash-flow"
                  />
                  <polygon points="10,7 1,12 10,17" fill="#10b981" />
                </svg>
              </div>

              {/* NODE 3 (BOTTOM-RIGHT): CONTINUOUS ACTION OUTPUTS */}
              <div className="flex flex-col justify-between border border-emerald-500/35 bg-[#0b1019] p-3.5">
                <div className="flex items-center justify-between border-b border-zinc-800 pb-1.5">
                  <span className="font-telemetry text-[10.5px] font-bold tracking-widest text-emerald-400">
                    03 · CONTINUOUS ACTION
                  </span>
                  <span className="font-telemetry text-[9px] text-zinc-500">A_t ∈ [-1, +1]²</span>
                </div>
                <div className="flex flex-1 flex-col justify-center space-y-4 font-telemetry text-[10.5px]">
                  <div>
                    <div className="mb-1.5 flex justify-between">
                      <span className="text-zinc-400">STEERING ANGLE</span>
                      <span className="font-bold text-white">
                        {(hero?.steer ?? 0) >= 0 ? `+${(hero?.steer ?? 0).toFixed(2)}` : (hero?.steer ?? 0).toFixed(2)}
                      </span>
                    </div>
                    <div className="relative h-2.5 bg-zinc-900 border border-zinc-800">
                      <div className="absolute left-1/2 top-0 h-full w-px bg-zinc-500" />
                      <div
                        className="absolute top-0 h-full bg-sky-400"
                        style={{
                          left: (hero?.steer ?? 0) >= 0 ? '50%' : `${50 - Math.abs(hero?.steer ?? 0) * 50}%`,
                          width: `${Math.abs(hero?.steer ?? 0) * 50}%`,
                        }}
                      />
                    </div>
                  </div>

                  <div>
                    <div className="mb-1.5 flex justify-between">
                      <span className="text-zinc-400">THROTTLE / BRAKE</span>
                      <span className="font-bold text-white">
                        {(hero?.throttle ?? 0) >= 0
                          ? `+${(hero?.throttle ?? 0).toFixed(2)}`
                          : (hero?.throttle ?? 0).toFixed(2)}
                      </span>
                    </div>
                    <div className="relative h-2.5 bg-zinc-900 border border-zinc-800">
                      <div className="absolute left-1/2 top-0 h-full w-px bg-zinc-500" />
                      <div
                        className={`absolute top-0 h-full ${(hero?.throttle ?? 0) >= 0 ? 'bg-emerald-400' : 'bg-rose-500'}`}
                        style={{
                          left: (hero?.throttle ?? 0) >= 0 ? '50%' : `${50 - Math.abs(hero?.throttle ?? 0) * 50}%`,
                          width: `${Math.abs(hero?.throttle ?? 0) * 50}%`,
                        }}
                      />
                    </div>
                  </div>
                </div>
                <div className="border-t border-zinc-800 pt-1.5 font-telemetry text-[8.5px] text-zinc-500">
                  APPLIED DIRECTLY TO 2D LATERAL-SLIP TIRE PHYSICS
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ================= CHAPTER 3: REAL ANIMATED TENSORBOARD CURVE + 4x CHICANE SPLIT ================= */}
      {chapter === 3 && (
        <div key="ch3" className="fixed inset-0 flex animate-story-in">
          {/* Left 54%: Real 966k-Step Curriculum Learning Curve */}
          <div className="flex w-[54%] flex-col justify-center border-r border-zinc-800 bg-[#06090f]/97 px-9 pt-14 pb-8">
            <span className="font-telemetry text-[10px] font-bold tracking-[0.2em] text-emerald-400">
              03 // 4-STAGE CURRICULUM + REWARD DEBUGGING
            </span>
            <h2 className="mt-0.5 text-4xl font-extrabold tracking-wide text-white uppercase">
              FROM 15 TO 9,161 MEAN REWARD
            </h2>

            <div className="mt-3 grid grid-cols-3 gap-2.5 font-telemetry">
              <div className="border border-zinc-800 bg-[#0b1019] px-3 py-2">
                <div className="text-[9px] text-zinc-500">TRAINING STEPS</div>
                <div className="text-lg font-bold text-white">
                  {Math.round((currentCurvePt?.step ?? 0) / 1000)}k
                  <span className="text-xs text-zinc-500"> / 966k</span>
                </div>
              </div>
              <div className="border border-zinc-800 bg-[#0b1019] px-3 py-2">
                <div className="text-[9px] text-zinc-500">MEAN EPISODE REWARD</div>
                <div className="text-lg font-bold text-emerald-400">
                  {(currentCurvePt?.reward ?? 0).toFixed(0)}
                </div>
              </div>
              <div className="border border-zinc-800 bg-[#0b1019] px-3 py-2">
                <div className="text-[9px] text-zinc-500">EPISODE SURVIVAL</div>
                <div className="text-lg font-bold text-sky-400">
                  {Math.round(currentCurvePt?.ep_len ?? 0)}
                  <span className="text-xs text-zinc-500"> / 2000</span>
                </div>
              </div>
            </div>

            <div className="mt-3 border border-zinc-800 bg-[#0b1019] p-3">
              <svg viewBox="0 0 580 254" className="w-full h-auto">
                {[0, 3000, 6000, 9000].map((val) => {
                  const y = 224 - (val / 9600) * 202;
                  return (
                    <g key={val}>
                      <line x1="46" y1={y} x2="552" y2={y} stroke="#1e293b" strokeWidth="1" />
                      <text x="40" y={y + 3} textAnchor="end" fill="#71717a" fontSize="9" fontFamily="JetBrains Mono">
                        {val}
                      </text>
                    </g>
                  );
                })}

                {[
                  { step: 120000, label: 'S2 CIRCUIT' },
                  { step: 265000, label: 'S3 CHICANE' },
                  { step: 512000, label: 'S4 MIXED + ANTI-STALL' },
                ].map((m) => {
                  const x = 46 + (m.step / 970000) * 506;
                  return (
                    <g key={m.label}>
                      <line x1={x} y1="22" x2={x} y2="224" stroke="#334155" strokeWidth="1" strokeDasharray="3 3" />
                      <text x={x + 4} y="32" fill="#94a3b8" fontSize="8.5" fontFamily="JetBrains Mono">
                        {m.label}
                      </text>
                    </g>
                  );
                })}

                <defs>
                  <linearGradient id="rewGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#10b981" stopOpacity="0.4" />
                    <stop offset="100%" stopColor="#10b981" stopOpacity="0.02" />
                  </linearGradient>
                </defs>
                {curveSvg.area && <path d={curveSvg.area} fill="url(#rewGrad)" />}
                {curveSvg.line && <path d={curveSvg.line} fill="none" stroke="#10b981" strokeWidth="2.6" />}
                <circle cx={curveSvg.lastX} cy={curveSvg.lastY} r="4.8" fill="#34d399" stroke="#ffffff" strokeWidth="1.5" />

                {[0, 250, 500, 750, 966].map((k) => {
                  const x = 46 + ((k * 1000) / 970000) * 506;
                  return (
                    <text key={k} x={x} y="244" textAnchor="middle" fill="#71717a" fontSize="9" fontFamily="JetBrains Mono">
                      {k}k
                    </text>
                  );
                })}
              </svg>
            </div>

            {/* Dynamic Stage Insight Callout */}
            <div className="mt-3 border-l-2 border-emerald-400 bg-[#0b1019] px-3.5 py-2.5 font-telemetry">
              <div className={`text-[9.5px] font-bold tracking-widest ${insight.color}`}>{insight.stage}</div>
              <div className="mt-0.5 text-[10.5px] leading-snug text-zinc-200">{insight.text}</div>
            </div>
          </div>

          {/* Right 46%: Framed Live 4x Chicane Evolution Replay */}
          <div className="relative flex w-[46%] flex-col justify-between p-7 pt-16">
            <div className="self-end border border-zinc-700 bg-[#06090f]/92 px-3 py-1.5 font-telemetry text-[10px] font-bold tracking-wider text-emerald-400">
              LIVE 4× REPLAY · CHICANE EVOLUTION
            </div>

            <div className="grid grid-cols-2 gap-2.5 font-telemetry">
              <div className="border border-amber-500/50 bg-[#06090f]/94 px-3.5 py-2.5">
                <div className="text-[9px] font-bold text-amber-400">GEN 100 (100K STEPS)</div>
                <div className="mt-0.5 text-sm font-bold text-white">
                  {g100?.laps ?? 0} LAPS · <span className="text-rose-400">{g100?.crashes ?? 0} CRASHES</span>
                </div>
              </div>
              <div className="border border-emerald-500/60 bg-[#06090f]/94 px-3.5 py-2.5">
                <div className="text-[9px] font-bold text-emerald-400">GEN 500 (FINAL PPO)</div>
                <div className="mt-0.5 text-sm font-bold text-white">
                  {hero?.laps ?? 0} LAPS · <span className="text-emerald-400">{hero?.crashes ?? 0} CRASHES</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ================= CHAPTER 4 & 5: HIGH-SPEED CHASE + ONBOARD HALO T-CAM ================= */}
      {(chapter === 4 || chapter === 5) && hero && (
        <>
          <div
            key={`hud-${chapter}`}
            className="fixed bottom-10 left-9 flex items-center gap-4 border border-zinc-700/80 bg-[#070a0f]/94 px-4 py-3 animate-story-up"
          >
            <div className="w-40">
              <div className="font-telemetry text-[9px] font-bold tracking-widest text-emerald-400">
                {chapter === 4 ? 'CHASE CAM · LIVE LIDAR' : 'ONBOARD T-CAM · HALO POV'}
              </div>
              <div className="mt-1.5 grid grid-cols-15 gap-0.5">
                {Array.from({ length: 15 }).map((_, idx) => {
                  const on = idx < litLeds;
                  const col =
                    idx < 5
                      ? on
                        ? 'bg-emerald-400'
                        : 'bg-zinc-900'
                      : idx < 10
                        ? on
                          ? 'bg-rose-500'
                          : 'bg-zinc-900'
                        : on
                          ? 'bg-sky-400'
                          : 'bg-zinc-900';
                  return <div key={idx} className={`h-1.5 ${col}`} />;
                })}
              </div>
              <div className="mt-1.5 flex items-end justify-between">
                <div className="flex items-baseline gap-1">
                  <span className="font-telemetry text-4xl font-bold leading-none text-white">
                    {String(hero.speed_kmh).padStart(3, '0')}
                  </span>
                  <span className="font-telemetry text-[9px] text-zinc-400">KM/H</span>
                </div>
                <span className="border border-zinc-700 bg-zinc-950 px-1.5 py-0.5 font-telemetry text-xs font-bold text-zinc-100">
                  G{gear}
                </span>
              </div>
            </div>
            <div className="h-12 w-px bg-zinc-800" />
            <div className="font-telemetry text-[10px] space-y-1.5">
              <div className="text-zinc-400">
                TIRE STATE{' '}
                <span className={hero.drifting ? 'font-bold text-amber-400' : 'font-bold text-emerald-400'}>
                  {hero.drifting ? 'CONTROLLED DRIFT' : 'APEX GRIP'}
                </span>
              </div>
              <div className="text-zinc-400">
                CHICANE LAPS <span className="font-bold text-white">{hero.laps}</span> · CRASHES{' '}
                <span className="font-bold text-emerald-400">{hero.crashes}</span>
              </div>
            </div>
          </div>

          {chapter === 5 && elapsed >= 40.3 && (
            <div className="fixed left-1/2 top-16 -translate-x-1/2 border border-emerald-400/75 bg-[#06090f]/95 px-6 py-2.5 text-center shadow-2xl animate-story-up">
              <div className="font-telemetry text-[10px] font-bold tracking-[0.25em] text-emerald-400">
                TECHNICAL CHICANE · ZERO CRASHES
              </div>
              <div className="mt-0.5 text-2xl font-extrabold tracking-wider text-white uppercase">
                225 KM/H PEAK · CONTROLLED APEX DRIFTING
              </div>
            </div>
          )}
        </>
      )}

      {/* ================= CHAPTER 6: GENERALIZATION TWIST (SEED #2043 + 14% vs 100%) ================= */}
      {chapter === 6 && (
        <>
          <div key="ch6-top" className="fixed left-9 right-9 top-14 flex items-start justify-between gap-4 animate-story-up">
            <div className="border border-zinc-700/80 bg-[#070a0f]/94 px-4 py-3">
              <div className="font-telemetry text-[10px] font-bold tracking-[0.2em] text-amber-400">
                04 // ZERO-SHOT GENERALIZATION TEST
              </div>
              <div className="mt-0.5 text-2xl font-extrabold tracking-wide text-white uppercase">
                UNSEEN PROCEDURAL CIRCUIT (SEED #{storyData?.featured_unseen_seed ?? 2043})
              </div>
              <div className="mt-0.5 font-telemetry text-[10px] text-zinc-400">
                Neither model has ever seen this circuit. Gen 100 memorized corners — Gen 500 learned to drive.
              </div>
            </div>

            {/* Live Head-to-Head Status Pill */}
            <div className="border border-zinc-700/80 bg-[#070a0f]/94 px-3.5 py-2.5 font-telemetry text-[10px] space-y-1.5 min-w-[210px]">
              <div className="flex items-center justify-between gap-4">
                <span className="font-bold text-amber-400">GEN 100</span>
                <span className={g100?.crashes ? 'font-bold text-rose-400' : 'text-zinc-300'}>
                  {g100?.crashes ? `CRASHED (${g100.crashes}×)` : 'RACING'}
                </span>
              </div>
              <div className="flex items-center justify-between gap-4 border-t border-zinc-800 pt-1.5">
                <span className="font-bold text-emerald-400">GEN 500</span>
                <span className="font-bold text-emerald-400">
                  {hero?.laps ? `${hero.laps} CLEAN LAP` : `${hero?.speed_kmh ?? 0} KM/H CLEAN`}
                </span>
              </div>
            </div>
          </div>

          {showBenchmarkReveal && storyData && (
            <div className="fixed bottom-10 right-9 w-[420px] border border-emerald-500/65 bg-[#06090f]/97 p-4 shadow-2xl animate-story-up">
              <div className="flex items-center justify-between border-b border-zinc-800 pb-2">
                <span className="font-telemetry text-[10px] font-bold tracking-[0.18em] text-emerald-400">
                  HEADLESS BENCHMARK · {storyData.num_circuits} UNSEEN CIRCUITS
                </span>
                <span className="font-telemetry text-[9px] text-zinc-500">ZERO RETRAINING</span>
              </div>

              <div className="mt-3 space-y-3 font-telemetry">
                <div>
                  <div className="mb-1 flex justify-between text-xs">
                    <span className="font-bold text-amber-400">GEN 100 (100K STEPS)</span>
                    <span className="font-bold text-white">
                      {storyData.gen_100.completion_pct.toFixed(0)}%{' '}
                      <span className="text-[10px] text-rose-400">
                        ({storyData.gen_100.crash_pct.toFixed(0)}% CRASH)
                      </span>
                    </span>
                  </div>
                  <div className="h-2.5 w-full bg-zinc-900">
                    <div
                      className="h-full bg-amber-500"
                      style={{ width: `${storyData.gen_100.completion_pct * benchmarkAnimProgress}%` }}
                    />
                  </div>
                </div>

                <div>
                  <div className="mb-1 flex justify-between text-xs">
                    <span className="font-bold text-emerald-400">GEN 500 (DOMAIN RANDOMIZED)</span>
                    <span className="font-bold text-white">
                      {storyData.gen_500.completion_pct.toFixed(0)}%{' '}
                      <span className="text-[10px] text-emerald-400">
                        ({storyData.gen_500.crash_pct.toFixed(0)}% CRASH)
                      </span>
                    </span>
                  </div>
                  <div className="h-2.5 w-full bg-zinc-900">
                    <div
                      className="h-full bg-emerald-400"
                      style={{ width: `${storyData.gen_500.completion_pct * benchmarkAnimProgress}%` }}
                    />
                  </div>
                </div>
              </div>

              <div className="mt-3 flex justify-between border-t border-zinc-800 pt-2 font-telemetry text-[10px] text-zinc-400">
                <span>
                  AVG SPEED <strong className="text-white">{storyData.gen_500.avg_speed_kmh} KM/H</strong>
                </span>
                <span>
                  AVG LAP <strong className="text-white">{storyData.gen_500.avg_lap_time_s}s</strong>
                </span>
              </div>
            </div>
          )}
        </>
      )}

      {/* ================= CHAPTER 7: NIGHT GP FINALE + CLOSING CARD ================= */}
      {chapter === 7 && (
        <div key="ch7" className="fixed inset-x-10 bottom-12 flex flex-col items-center text-center animate-story-up">
          <div className="border border-emerald-400/55 bg-[#06090f]/92 px-7 py-4 shadow-2xl">
            <div className="font-telemetry text-[11px] font-bold tracking-[0.26em] text-emerald-400 uppercase">
              REINFORCEMENT LEARNING IN ACTION
            </div>
            <div className="mt-1 text-4xl font-extrabold tracking-wide text-white uppercase">
              AUTONOMOUS RL TRACK RACER
            </div>
            <div className="mt-1.5 font-telemetry text-xs text-zinc-300">
              Python · Gymnasium · PyTorch PPO · FastAPI · React Three Fiber
            </div>
            <div className="mt-1 font-telemetry text-[11px] font-semibold text-emerald-300">
              github.com/mmohibali/autonomous-rl-track-racer
            </div>
          </div>
        </div>
      )}

      {/* SMOOTH FADE-TO-BLACK ENDING (53.1s -> 54.0s) */}
      {outroFadeOpacity > 0 && (
        <div
          className="pointer-events-none fixed inset-0 z-40 bg-[#05070b]"
          style={{ opacity: outroFadeOpacity }}
        />
      )}

      {/* SUBTLE DOCUMENTARY PROGRESS BAR AT BOTTOM */}
      <div className="fixed inset-x-0 bottom-0 z-30 h-[3px] bg-white/10">
        <div
          className="h-full bg-emerald-400 transition-[width] duration-100"
          style={{ width: `${(elapsed / STORY_DURATION) * 100}%` }}
        />
      </div>
    </div>
  );
}