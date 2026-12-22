import { useEffect, useState, useCallback, useRef } from 'react';
import { useTelemetry } from './hooks/useTelemetry';
import { Scene3D } from './components/Scene3D';
import { TelemetryHUD } from './components/TelemetryHUD';
import { StoryDirector } from './components/StoryDirector';
import type { CameraMode, LightingTheme, PinPositions, ViewportBias } from './types';

const CAMERA_ORDER: CameraMode[] = ['chase', 'trackside', 'cockpit', 'helicopter', 'topdown', 'orbit'];
const AGENT_ORDER: ('gen_500' | 'gen_100' | 'gen_1')[] = ['gen_500', 'gen_100', 'gen_1'];

export default function App() {
  const autoRecord =
    typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('autostory') === '1';

  const { connected, track, telemetryRef, sendCommand, subscribeHud } = useTelemetry();
  const [storyMode, setStoryMode] = useState(autoRecord);
  const [cameraMode, setCameraMode] = useState<CameraMode>('chase');
  const [focusAgentId, setFocusAgentId] = useState<'gen_1' | 'gen_100' | 'gen_500'>('gen_500');
  const [theme, setTheme] = useState<LightingTheme>('golden');
  const [viewportBias, setViewportBias] = useState<ViewportBias>('center');
  const [ghostMode, setGhostMode] = useState(true);
  const [showLidar, setShowLidar] = useState(true);
  const [showTrail, setShowTrail] = useState(true);
  const [bloomEnabled, setBloomEnabled] = useState(false);
  const [hudVisible, setHudVisible] = useState(true);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);

  const pinPositionsRef = useRef<PinPositions>({
    agent: { x: 0, y: 0, visible: false },
    impact: { x: 0, y: 0, visible: false },
  });

  const handleToggleTheme = useCallback(() => {
    setTheme((prev) => {
      const next: LightingTheme = prev === 'golden' ? 'night' : 'golden';
      setBloomEnabled(next === 'night');
      return next;
    });
  }, []);

  const handleSetStoryLayers = useCallback(
    (opts: { ghost: boolean; lidar: boolean; trail: boolean; bloom: boolean }) => {
      setGhostMode(opts.ghost);
      setShowLidar(opts.lidar);
      setShowTrail(opts.trail);
      setBloomEnabled(opts.bloom);
    },
    []
  );

  const handleExitStory = useCallback(() => {
    setStoryMode(false);
    setViewportBias('center');
    sendCommand({ cmd: 'set_speed', speed: 1 });
  }, [sendCommand]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (storyMode) handleExitStory();
        setShortcutsOpen(false);
        return;
      }
      if (e.key.toLowerCase() === 's') {
        setStoryMode((v) => !v);
        return;
      }
      if (storyMode) return;

      if (e.key === '1') sendCommand({ cmd: 'set_track', track: 'oval' });
      else if (e.key === '2') sendCommand({ cmd: 'set_track', track: 'circuit' });
      else if (e.key === '3') sendCommand({ cmd: 'set_track', track: 'chicane' });
      else if (e.key === '4') sendCommand({ cmd: 'set_track', track: 'random' });
      else if (e.key === ' ') {
        e.preventDefault();
        sendCommand({ cmd: 'pause' });
      } else if (e.key === 'Tab') {
        e.preventDefault();
        setFocusAgentId((prev) => AGENT_ORDER[(AGENT_ORDER.indexOf(prev) + 1) % AGENT_ORDER.length]);
      } else if (e.key === '?' || e.key.toLowerCase() === 'k') {
        setShortcutsOpen((v) => !v);
      } else if (e.key.toLowerCase() === 'd') {
        handleToggleTheme();
      } else if (e.key.toLowerCase() === 'r') sendCommand({ cmd: 'reset' });
      else if (e.key.toLowerCase() === 'c') {
        setCameraMode((prev) => CAMERA_ORDER[(CAMERA_ORDER.indexOf(prev) + 1) % CAMERA_ORDER.length]);
      } else if (e.key.toLowerCase() === 'g') setGhostMode((v) => !v);
      else if (e.key.toLowerCase() === 'l') setShowLidar((v) => !v);
      else if (e.key.toLowerCase() === 't') setShowTrail((v) => !v);
      else if (e.key.toLowerCase() === 'b') setBloomEnabled((v) => !v);
      else if (e.key.toLowerCase() === 'h') setHudVisible((v) => !v);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [sendCommand, handleToggleTheme, storyMode, handleExitStory]);

  const handleSelectTrack = useCallback((t: string) => sendCommand({ cmd: 'set_track', track: t }), [sendCommand]);
  const handleSetSpeed = useCallback((speed: number) => sendCommand({ cmd: 'set_speed', speed }), [sendCommand]);
  const handleTogglePause = useCallback(() => sendCommand({ cmd: 'pause' }), [sendCommand]);
  const handleReset = useCallback(() => sendCommand({ cmd: 'reset' }), [sendCommand]);
  const handleToggleGhost = useCallback(() => setGhostMode((v) => !v), []);
  const handleToggleLidar = useCallback(() => setShowLidar((v) => !v), []);
  const handleToggleTrail = useCallback(() => setShowTrail((v) => !v), []);
  const handleToggleBloom = useCallback(() => setBloomEnabled((v) => !v), []);
  const handleToggleShortcuts = useCallback(() => setShortcutsOpen((v) => !v), []);
  const handleStartStory = useCallback(() => setStoryMode(true), []);

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-[#050810]">
      <Scene3D
        track={track}
        telemetryRef={telemetryRef}
        pinPositionsRef={pinPositionsRef}
        cameraMode={cameraMode}
        focusAgentId={focusAgentId}
        theme={theme}
        viewportBias={viewportBias}
        ghostMode={ghostMode}
        showLidar={showLidar}
        showTrail={showTrail}
        bloomEnabled={bloomEnabled}
      />

      {storyMode ? (
        <StoryDirector
          autoRecord={autoRecord}
          telemetryRef={telemetryRef}
          pinPositionsRef={pinPositionsRef}
          subscribeHud={subscribeHud}
          sendCommand={sendCommand}
          onSetCamera={setCameraMode}
          onSetTheme={setTheme}
          onSetViewportBias={setViewportBias}
          onSetFocusAgent={setFocusAgentId}
          onSetLayers={handleSetStoryLayers}
          onExit={handleExitStory}
        />
      ) : (
        <TelemetryHUD
          connected={connected}
          trackName={track?.name ?? ''}
          cameraMode={cameraMode}
          focusAgentId={focusAgentId}
          theme={theme}
          ghostMode={ghostMode}
          showLidar={showLidar}
          showTrail={showTrail}
          bloomEnabled={bloomEnabled}
          hudVisible={hudVisible}
          shortcutsOpen={shortcutsOpen}
          telemetryRef={telemetryRef}
          subscribeHud={subscribeHud}
          onSelectTrack={handleSelectTrack}
          onSetCamera={setCameraMode}
          onSetSpeed={handleSetSpeed}
          onToggleTheme={handleToggleTheme}
          onFocusAgent={setFocusAgentId}
          onTogglePause={handleTogglePause}
          onReset={handleReset}
          onToggleGhost={handleToggleGhost}
          onToggleLidar={handleToggleLidar}
          onToggleTrail={handleToggleTrail}
          onToggleBloom={handleToggleBloom}
          onToggleShortcuts={handleToggleShortcuts}
          onStartStory={handleStartStory}
        />
      )}
    </div>
  );
}