import { useEffect, useRef, useState } from 'react';
import { Film, Keyboard, Moon, Pause, Play, RotateCcw, Sun, X } from 'lucide-react';
import type { AgentFrame, CameraMode, LightingTheme, TelemetryRefState } from '../types';
import type { HudSnapshot } from '../hooks/useTelemetry';

interface TelemetryHUDProps {
  connected: boolean;
  trackName: string;
  cameraMode: CameraMode;
  focusAgentId: 'gen_1' | 'gen_100' | 'gen_500';
  theme: LightingTheme;
  ghostMode: boolean;
  showLidar: boolean;
  showTrail: boolean;
  bloomEnabled: boolean;
  hudVisible: boolean;
  shortcutsOpen: boolean;
  telemetryRef: React.MutableRefObject<TelemetryRefState>;
  subscribeHud: (cb: (snap: HudSnapshot) => void) => () => void;
  onSelectTrack: (track: string) => void;
  onSetCamera: (mode: CameraMode) => void;
  onSetSpeed: (speed: number) => void;
  onToggleTheme: () => void;
  onFocusAgent: (id: 'gen_1' | 'gen_100' | 'gen_500') => void;
  onTogglePause: () => void;
  onReset: () => void;
  onToggleGhost: () => void;
  onToggleLidar: () => void;
  onToggleTrail: () => void;
  onToggleBloom: () => void;
  onToggleShortcuts: () => void;
  onStartStory: () => void;
}

const CALLSIGNS: Record<string, { code: string; sub: string }> = {
  gen_500: { code: 'G500', sub: 'PPO FINAL' },
  gen_100: { code: 'G100', sub: '100K STEP' },
  gen_1: { code: 'G001', sub: '2K BASE' },
};

const SHORTCUT_GROUPS = [
  {
    title: 'CIRCUITS',
    items: [
      { key: '1', desc: 'Oval Speedway' },
      { key: '2', desc: 'Grand Prix Circuit' },
      { key: '3', desc: 'Technical Chicane' },
      { key: '4', desc: 'New Procedural Random Track' },
    ],
  },
  {
    title: 'CAMERAS & LIGHTING',
    items: [
      { key: 'C', desc: 'Cycle Camera (Chase / Trackside / Cockpit / Heli / Top / Orbit)' },
      { key: 'TAB', desc: 'Cycle Focused Agent (G500 / G100 / G001)' },
      { key: 'D', desc: 'Toggle Golden-Hour GP / Night GP Theme' },
      { key: 'B', desc: 'Toggle HDR Bloom Post-Processing' },
    ],
  },
  {
    title: 'VISUAL LAYERS & PLAYBACK',
    items: [
      { key: 'S', desc: 'Launch 54s Automated Documentary Story Mode' },
      { key: 'G', desc: 'Toggle Ghost Agents (G1 / G100)' },
      { key: 'L', desc: 'Toggle 3D Volumetric LIDAR Fan' },
      { key: 'T', desc: 'Toggle Speed-Heatmap Racing Line' },
      { key: 'SPACE', desc: 'Pause / Resume Simulation' },
      { key: 'R', desc: 'Reset All Cars to Start Gantry' },
      { key: 'H', desc: 'Clean Cinema Mode (Hide / Show HUD)' },
      { key: 'K / ?', desc: 'Toggle This Shortcuts Panel' },
    ],
  },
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

export function TelemetryHUD({
  connected,
  trackName,
  cameraMode,
  focusAgentId,
  theme,
  ghostMode,
  showLidar,
  showTrail,
  bloomEnabled,
  hudVisible,
  shortcutsOpen,
  telemetryRef,
  subscribeHud,
  onSelectTrack,
  onSetCamera,
  onSetSpeed,
  onToggleTheme,
  onFocusAgent,
  onTogglePause,
  onReset,
  onToggleGhost,
  onToggleLidar,
  onToggleTrail,
  onToggleBloom,
  onToggleShortcuts,
  onStartStory,
}: TelemetryHUDProps) {
  const [hud, setHud] = useState<HudSnapshot>({ agents: [], paused: false, simSpeed: 1 });
  const [fps, setFps] = useState(60);
  const nnCanvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => subscribeHud(setHud), [subscribeHud]);

  useEffect(() => {
    let rafId = 0;
    let lastDraw = 0;
    let frames = 0;
    let lastFpsTime = performance.now();

    const tick = (now: number) => {
      frames++;
      if (now - lastFpsTime >= 500) {
        setFps(Math.round((frames * 1000) / (now - lastFpsTime)));
        frames = 0;
        lastFpsTime = now;
      }

      if (now - lastDraw >= 40) {
        lastDraw = now;
        const canvas = nnCanvasRef.current;
        if (canvas && hudVisible) {
          const ctx = canvas.getContext('2d');
          const agent = telemetryRef.current.agents[focusAgentId];
          const weights = telemetryRef.current.weights[focusAgentId];

          if (ctx && agent?.activations?.length === 4 && weights?.length === 3) {
            const W = canvas.width;
            const H = canvas.height;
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

            const areaH = H - 24;
            const positions: [number, number][][] = agent.activations.map((acts, lIdx) => {
              const spacing = areaH / (acts.length + 1);
              return acts.map((_, i) => [layerX[lIdx], 4 + spacing * (i + 1)]);
            });

            for (let l = 0; l < 3; l++) {
              const wMat = weights[l];
              const inActs = agent.activations[l];
              for (let outI = 0; outI < positions[l + 1].length; outI++) {
                const [x2, y2] = positions[l + 1][outI];
                for (let inI = 0; inI < positions[l].length; inI++) {
                  const sig = inActs[inI] * wMat[outI][inI];
                  const absSig = Math.abs(sig);
                  if (absSig < 0.22) continue;
                  const alpha = Math.min(0.9, absSig * 0.65);
                  ctx.strokeStyle = sig > 0 ? `rgba(16, 185, 129, ${alpha})` : `rgba(244, 63, 94, ${alpha})`;
                  ctx.lineWidth = Math.min(1.8, absSig * 0.95);
                  ctx.beginPath();
                  ctx.moveTo(positions[l][inI][0], positions[l][inI][1]);
                  ctx.lineTo(x2, y2);
                  ctx.stroke();
                }
              }
            }

            for (let l = 0; l < 4; l++) {
              const acts = agent.activations[l];
              for (let i = 0; i < acts.length; i++) {
                const [px, py] = positions[l][i];
                const v = Math.max(-1, Math.min(1, acts[i]));
                const s = l === 3 ? 4.5 : 3.2;
                ctx.fillStyle =
                  v >= 0
                    ? `rgb(${Math.round(20 + 25 * v)}, ${Math.round(110 + 145 * v)}, ${Math.round(95 + 100 * v)})`
                    : `rgb(${Math.round(125 + 130 * -v)}, ${Math.round(32 + 20 * (1 + v))}, ${Math.round(52 + 24 * (1 + v))})`;
                ctx.fillRect(px - s, py - s, s * 2, s * 2);
              }
            }

            const outPos = positions[3];
            ctx.fillStyle = '#a1a1aa';
            ctx.font = '9px "JetBrains Mono", monospace';
            ctx.textAlign = 'left';
            ctx.fillText('STR', outPos[0][0] + 9, outPos[0][1] + 3);
            ctx.fillText('GAS', outPos[1][0] + 9, outPos[1][1] + 3);

            ctx.fillStyle = '#71717a';
            ctx.textAlign = 'center';
            ['IN·13', 'H1·16', 'H2·16', 'OUT'].forEach((lbl, idx) => ctx.fillText(lbl, layerX[idx], H - 4));
          }
        }
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [focusAgentId, hudVisible, telemetryRef]);

  if (!hudVisible) {
    return (
      <div className="pointer-events-none fixed bottom-3 left-3 border border-zinc-800 bg-[#09090b]/85 px-2.5 py-1 font-telemetry text-[10px] tracking-widest text-zinc-300">
        CLEAN FEED // PRESS [H] FOR TELEMETRY
      </div>
    );
  }

  const focused: AgentFrame | undefined =
    hud.agents.find((a) => a.id === focusAgentId) ?? hud.agents[2];
  const sortedBoard = [...hud.agents].reverse();

  const latG = focused ? Math.max(-1, Math.min(1, focused.v_lateral / 90)) : 0;
  const lonG = focused ? Math.max(-1, Math.min(1, focused.throttle)) : 0;
  const throttlePct = focused ? Math.max(0, focused.throttle) * 100 : 0;
  const brakePct = focused ? Math.max(0, -focused.throttle) * 100 : 0;
  const { gear, rpmRatio } = computeGearAndRpm(focused?.speed_kmh ?? 0);
  const litLeds = Math.round(rpmRatio * 15);

  return (
    <div className="pointer-events-none fixed inset-0 z-10 flex flex-col justify-between p-3.5">
      {/* TOP BROADCAST ROW */}
      <div className="flex items-start justify-between gap-4">
        {/* TOP-LEFT: LIVE TIMING TOWER + LIVE RL INTENT */}
        <div className="pointer-events-auto flex flex-col gap-2 w-72">
          <div className="border border-zinc-800 bg-[#09090b]/94">
            <div className="flex items-center justify-between border-b border-zinc-800 bg-zinc-950 px-2.5 py-1.5">
              <div className="flex items-center gap-2">
                <span className={`h-1.5 w-1.5 ${connected ? 'bg-emerald-500' : 'bg-rose-500'}`} />
                <span className="text-xs font-extrabold tracking-[0.14em] text-zinc-100 uppercase">
                  LIVE TIMING
                </span>
              </div>
              <div className="flex items-center gap-2 font-telemetry text-[10px]">
                <span className={fps >= 54 ? 'text-emerald-400' : 'text-amber-400'}>{fps} FPS</span>
                <span className="border-l border-zinc-800 pl-2 font-semibold tracking-wider text-zinc-300 uppercase">
                  {trackName || 'SYNC'}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-[18px_1fr_44px_34px_34px] border-b border-zinc-800/80 px-2.5 py-1 font-telemetry text-[9px] tracking-wider text-zinc-500">
              <span>P</span>
              <span>AGENT</span>
              <span className="text-right">KM/H</span>
              <span className="text-right">LAP</span>
              <span className="text-right">INC</span>
            </div>

            <div className="divide-y divide-zinc-800/70">
              {sortedBoard.map((a, idx) => {
                const selected = a.id === focusAgentId;
                const meta = CALLSIGNS[a.id] ?? { code: a.id, sub: '' };
                return (
                  <button
                    key={a.id}
                    onClick={() => onFocusAgent(a.id)}
                    className={`grid w-full grid-cols-[18px_1fr_44px_34px_34px] items-center px-2.5 py-1.5 text-left transition-colors ${
                      selected ? 'bg-zinc-800/95' : 'hover:bg-zinc-900/90'
                    }`}
                  >
                    <span className="font-telemetry text-[11px] font-bold text-zinc-400">{idx + 1}</span>
                    <div className="flex items-center gap-2">
                      <span className="h-4 w-[3px]" style={{ backgroundColor: a.color }} />
                      <div>
                        <div className="flex items-center gap-1.5 leading-none">
                          <span className="text-sm font-bold tracking-wider text-zinc-100">{meta.code}</span>
                          {selected && (
                            <span className="font-telemetry text-[8px] font-bold text-emerald-400">CAM</span>
                          )}
                          {a.drifting && (
                            <span className="bg-amber-500/20 px-1 font-telemetry text-[8px] font-bold text-amber-400">
                              DRF
                            </span>
                          )}
                        </div>
                        <div className="font-telemetry text-[8px] tracking-wider text-zinc-500">{meta.sub}</div>
                      </div>
                    </div>
                    <span className="font-telemetry text-right text-[11px] font-semibold text-zinc-200">
                      {a.speed_kmh}
                    </span>
                    <span className="font-telemetry text-right text-[11px] font-bold text-emerald-400">
                      {a.laps}
                    </span>
                    <span className="font-telemetry text-right text-[11px] text-rose-400">
                      {a.crashes}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {focused && (
            <div className="border border-zinc-800 bg-[#09090b]/92 px-2.5 py-2">
              <div className="flex items-center justify-between font-telemetry text-[9px] text-zinc-400">
                <span>
                  RETURN {focused.ep_return >= 0 ? `+${focused.ep_return.toFixed(1)}` : focused.ep_return.toFixed(1)}
                </span>
                <span>LAP {focused.lap_time.toFixed(2)}s</span>
              </div>
              <div className="mt-1.5 border-l-2 border-emerald-400 pl-2 font-telemetry text-[10px] leading-snug text-zinc-200">
                {focused.intent}
              </div>
              {focused.reward_events.length > 0 && (
                <div className="mt-2 space-y-0.5 border-t border-zinc-800/80 pt-1.5 font-telemetry text-[9px]">
                  {focused.reward_events.slice(0, 3).map((ev, i) => (
                    <div key={i} className="flex items-center justify-between">
                      <span className={ev.delta >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
                        {ev.delta >= 0 ? `+${ev.delta.toFixed(1)}` : ev.delta.toFixed(1)} {ev.label}
                      </span>
                      <span className="text-zinc-500">{ev.t}s</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* TOP-RIGHT: BROADCAST CONTROL RAIL */}
        <div className="pointer-events-auto flex flex-col items-end gap-1.5">
          <div className="flex flex-wrap items-center border border-zinc-800 bg-[#09090b]/94 divide-x divide-zinc-800">
            {/* STORY Mode Trigger */}
            <button
              onClick={onStartStory}
              className="flex items-center gap-1.5 bg-emerald-500 px-3 py-1.5 font-telemetry text-[10px] font-extrabold tracking-wider text-zinc-950 hover:bg-emerald-400 transition-colors"
              title="Play 54s Automated Documentary Story Mode (S)"
            >
              <Film className="h-3.5 w-3.5" /> STORY
            </button>

            {/* Tracks */}
            <div className="flex items-center">
              {(['oval', 'circuit', 'chicane', 'random'] as const).map((t, i) => (
                <button
                  key={t}
                  onClick={() => onSelectTrack(t)}
                  className={`px-2.5 py-1.5 font-telemetry text-[10px] font-semibold tracking-wider uppercase transition-colors ${
                    trackName === t
                      ? 'bg-zinc-100 text-zinc-950'
                      : 'text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200'
                  }`}
                >
                  <span className="opacity-55 mr-1">{i + 1}</span>
                  {t}
                </button>
              ))}
            </div>

            {/* Cameras */}
            <div className="flex items-center">
              {(
                [
                  ['chase', 'CHASE'],
                  ['trackside', 'TRACKSIDE'],
                  ['cockpit', 'COCKPIT'],
                  ['helicopter', 'HELI'],
                  ['topdown', 'MAP'],
                  ['orbit', 'ORBIT'],
                ] as [CameraMode, string][]
              ).map(([m, label]) => (
                <button
                  key={m}
                  onClick={() => onSetCamera(m)}
                  className={`px-2 py-1.5 font-telemetry text-[10px] font-semibold tracking-wider transition-colors ${
                    cameraMode === m
                      ? 'bg-emerald-500 text-zinc-950'
                      : 'text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center border border-zinc-800 bg-[#09090b]/94 divide-x divide-zinc-800">
            <div className="flex items-center">
              {[1, 2, 4].map((spd) => (
                <button
                  key={spd}
                  onClick={() => onSetSpeed(spd)}
                  className={`px-2 py-1 font-telemetry text-[10px] font-bold transition-colors ${
                    hud.simSpeed === spd
                      ? 'bg-emerald-500/25 text-emerald-300'
                      : 'text-zinc-500 hover:text-zinc-200'
                  }`}
                >
                  {spd}×
                </button>
              ))}
            </div>

            <div className="flex items-center">
              {[
                { label: 'GHOST', active: ghostMode, onClick: onToggleGhost },
                { label: 'LIDAR', active: showLidar, onClick: onToggleLidar },
                { label: 'TRAIL', active: showTrail, onClick: onToggleTrail },
                { label: 'BLOOM', active: bloomEnabled, onClick: onToggleBloom },
              ].map((item) => (
                <button
                  key={item.label}
                  onClick={item.onClick}
                  className={`px-2 py-1 font-telemetry text-[10px] font-semibold tracking-wider transition-colors ${
                    item.active
                      ? 'text-zinc-100 underline decoration-emerald-400 decoration-2 underline-offset-4'
                      : 'text-zinc-500 hover:text-zinc-300'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>

            <div className="flex items-center">
              <button
                onClick={onToggleTheme}
                className="flex items-center gap-1 px-2.5 py-1 font-telemetry text-[10px] font-semibold text-amber-300 hover:bg-zinc-900"
                title="Switch Golden-Hour / Night GP (D)"
              >
                {theme === 'golden' ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5 text-sky-300" />}
                {theme === 'golden' ? 'DAY' : 'NIGHT'}
              </button>
              <button
                onClick={onTogglePause}
                className="px-2 py-1 text-zinc-300 hover:bg-zinc-900 hover:text-white"
                title="Pause / Resume (Space)"
              >
                {hud.paused ? <Play className="h-3.5 w-3.5 text-emerald-400" /> : <Pause className="h-3.5 w-3.5" />}
              </button>
              <button
                onClick={onReset}
                className="px-2 py-1 text-zinc-300 hover:bg-zinc-900 hover:text-white"
                title="Reset (R)"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
              <button
                onClick={onToggleShortcuts}
                className={`flex items-center gap-1 px-2.5 py-1 font-telemetry text-[10px] font-semibold ${
                  shortcutsOpen ? 'bg-zinc-100 text-zinc-950' : 'text-zinc-300 hover:bg-zinc-900'
                }`}
                title="Keyboard Shortcuts (K or ?)"
              >
                <Keyboard className="h-3.5 w-3.5" /> KEYS
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* TOGGLEABLE KEYBOARD SHORTCUTS MAPPING PANEL */}
      {shortcutsOpen && (
        <div className="pointer-events-auto fixed left-1/2 top-1/2 z-30 w-[560px] max-w-[92vw] -translate-x-1/2 -translate-y-1/2 border border-zinc-700 bg-[#09090b]/96 shadow-2xl">
          <div className="flex items-center justify-between border-b border-zinc-800 bg-zinc-950 px-4 py-2.5">
            <div className="flex items-center gap-2">
              <Keyboard className="h-4 w-4 text-emerald-400" />
              <span className="text-sm font-extrabold tracking-[0.16em] text-zinc-100 uppercase">
                KEYBOARD CONTROLS // PIT-WALL KEYMAP
              </span>
            </div>
            <button onClick={onToggleShortcuts} className="p-1 text-zinc-400 hover:bg-zinc-800 hover:text-white">
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="grid grid-cols-1 gap-4 p-4 sm:grid-cols-2">
            {SHORTCUT_GROUPS.map((group) => (
              <div key={group.title} className={group.title === 'VISUAL LAYERS & PLAYBACK' ? 'sm:col-span-2' : ''}>
                <div className="mb-2 border-b border-zinc-800 pb-1 font-telemetry text-[10px] font-bold tracking-widest text-zinc-500">
                  {group.title}
                </div>
                <div
                  className={
                    group.title === 'VISUAL LAYERS & PLAYBACK'
                      ? 'grid grid-cols-1 gap-1.5 sm:grid-cols-2'
                      : 'space-y-1.5'
                  }
                >
                  {group.items.map((item) => (
                    <div
                      key={item.key}
                      className="flex items-center justify-between gap-3 border border-zinc-900 bg-zinc-950/70 px-2.5 py-1.5"
                    >
                      <span className="font-telemetry text-[10px] text-zinc-300">{item.desc}</span>
                      <kbd className="shrink-0 border border-zinc-700 bg-zinc-900 px-1.5 py-0.5 font-telemetry text-[10px] font-bold text-emerald-400">
                        {item.key}
                      </kbd>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* BOTTOM TELEMETRY ROW */}
      <div className="flex items-end justify-between gap-3">
        {focused && (
          <div className="pointer-events-auto flex border border-zinc-800 bg-[#09090b]/94 divide-x divide-zinc-800">
            <div className="w-64 p-3">
              <div className="flex items-center justify-between border-b border-zinc-800/80 pb-1.5">
                <div className="flex items-center gap-1.5">
                  <span className="h-2.5 w-1" style={{ backgroundColor: focused.color }} />
                  <span className="text-xs font-extrabold tracking-[0.14em] text-zinc-200 uppercase">
                    {CALLSIGNS[focused.id]?.code ?? focused.id} TELEMETRY
                  </span>
                </div>
                <span
                  className={`font-telemetry text-[9px] font-bold tracking-wider px-1.5 py-0.5 ${
                    focused.drifting
                      ? 'bg-amber-500 text-zinc-950'
                      : 'bg-zinc-900 text-zinc-400 border border-zinc-800'
                  }`}
                >
                  {focused.drifting ? 'DRIFT' : 'GRIP'}
                </span>
              </div>

              <div className="mt-2 grid grid-cols-15 gap-1">
                {Array.from({ length: 15 }).map((_, idx) => {
                  const on = idx < litLeds;
                  const ledColor =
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
                  return <div key={idx} className={`h-1.5 ${ledColor}`} />;
                })}
              </div>

              <div className="mt-2 flex items-end justify-between">
                <div className="flex items-baseline gap-1.5">
                  <span className="font-telemetry text-4xl font-bold leading-none tracking-tight text-white">
                    {String(focused.speed_kmh).padStart(3, '0')}
                  </span>
                  <span className="font-telemetry text-[10px] tracking-widest text-zinc-500">KM/H</span>
                </div>
                <div className="flex items-baseline gap-1 border border-zinc-800 bg-zinc-950 px-2 py-0.5">
                  <span className="font-telemetry text-[9px] text-zinc-500">G</span>
                  <span className="font-telemetry text-lg font-bold leading-none text-zinc-100">{gear}</span>
                </div>
              </div>

              <div className="mt-2.5 space-y-1.5 font-telemetry text-[9px]">
                <div className="grid grid-cols-[32px_1fr_28px] items-center gap-2">
                  <span className="text-zinc-500">THR</span>
                  <div className="h-1.5 bg-zinc-900">
                    <div className="h-full bg-emerald-500" style={{ width: `${throttlePct}%` }} />
                  </div>
                  <span className="text-right text-zinc-300">{Math.round(throttlePct)}</span>
                </div>
                <div className="grid grid-cols-[32px_1fr_28px] items-center gap-2">
                  <span className="text-zinc-500">BRK</span>
                  <div className="h-1.5 bg-zinc-900">
                    <div className="h-full bg-rose-500" style={{ width: `${brakePct}%` }} />
                  </div>
                  <span className="text-right text-zinc-300">{Math.round(brakePct)}</span>
                </div>
                <div className="grid grid-cols-[32px_1fr_28px] items-center gap-2">
                  <span className="text-zinc-500">STR</span>
                  <div className="relative h-1.5 bg-zinc-900">
                    <div className="absolute left-1/2 top-0 h-full w-px bg-zinc-600" />
                    <div
                      className="absolute top-0 h-full bg-zinc-100"
                      style={{
                        left: focused.steer >= 0 ? '50%' : `${50 - Math.abs(focused.steer) * 50}%`,
                        width: `${Math.abs(focused.steer) * 50}%`,
                      }}
                    />
                  </div>
                  <span className="text-right text-zinc-300">
                    {focused.steer >= 0 ? `+${Math.round(focused.steer * 100)}` : Math.round(focused.steer * 100)}
                  </span>
                </div>
              </div>
            </div>

            <div className="flex w-28 flex-col items-center justify-between p-2.5">
              <span className="font-telemetry text-[9px] tracking-widest text-zinc-400">SLIP / G</span>
              <svg width="82" height="82" viewBox="0 0 80 80" className="my-1">
                <circle cx="40" cy="40" r="35" fill="#05070b" stroke="#3f3f46" strokeWidth="1" />
                <circle cx="40" cy="40" r="18" fill="none" stroke="#27272a" strokeWidth="1" strokeDasharray="2 2" />
                <line x1="5" y1="40" x2="75" y2="40" stroke="#27272a" strokeWidth="1" />
                <line x1="40" y1="5" x2="40" y2="75" stroke="#27272a" strokeWidth="1" />
                <line
                  x1="40"
                  y1="40"
                  x2={40 + latG * 29}
                  y2={40 - lonG * 29}
                  stroke={focused.color}
                  strokeWidth="1.8"
                />
                <circle cx={40 + latG * 29} cy={40 - lonG * 29} r="4" fill={focused.color} />
              </svg>
              <span className="font-telemetry text-[10px] font-semibold text-zinc-300">
                LAT {Math.round(Math.abs(focused.v_lateral))}
              </span>
            </div>
          </div>
        )}

        {/* BOTTOM-CENTER: PERSISTENT KEYBIND HINT STRIP */}
        <div className="pointer-events-auto hidden xl:flex items-center gap-3 border border-zinc-800 bg-[#09090b]/90 px-3 py-1.5 font-telemetry text-[10px] text-zinc-400">
          {[
            ['S', 'STORY'],
            ['1-4', 'TRACK'],
            ['C', 'CAM'],
            ['D', 'DAY/NIGHT'],
            ['TAB', 'AGENT'],
            ['L', 'LIDAR'],
            ['H', 'HUD'],
          ].map(([k, label]) => (
            <span key={k} className="flex items-center gap-1">
              <kbd className="border border-zinc-700 bg-zinc-900 px-1 py-0.5 text-[9px] font-bold text-zinc-200">
                {k}
              </kbd>
              <span className="text-[9px] tracking-wider text-zinc-500">{label}</span>
            </span>
          ))}
          <button
            onClick={onToggleShortcuts}
            className="border-l border-zinc-800 pl-2.5 text-[9px] font-bold tracking-wider text-emerald-400 hover:text-emerald-300"
          >
            [K] KEYS
          </button>
        </div>

        {/* BOTTOM-RIGHT: PYTORCH POLICY OSCILLOSCOPE */}
        <div className="pointer-events-auto border border-zinc-800 bg-[#09090b]/94">
          <div className="flex items-center justify-between border-b border-zinc-800 bg-zinc-950 px-2.5 py-1">
            <span className="font-telemetry text-[10px] font-semibold tracking-wider text-zinc-200">
              POLICY_NET // {CALLSIGNS[focusAgentId]?.code ?? focusAgentId}
            </span>
            <span className="font-telemetry text-[9px] tracking-wider text-zinc-500">13→16→16→2</span>
          </div>
          <div className="p-2">
            <canvas ref={nnCanvasRef} width={272} height={172} className="block" />
          </div>
        </div>
      </div>
    </div>
  );
}