import { useEffect, useRef, useState, useCallback } from 'react';
import type { AgentFrame, TelemetryRefState, TrackData } from '../types';

export interface HudSnapshot {
  agents: AgentFrame[];
  paused: boolean;
  simSpeed: number;
}

type HudListener = (snapshot: HudSnapshot) => void;

export function useTelemetry(url = 'ws://127.0.0.1:8000/ws') {
  const [connected, setConnected] = useState(false);
  const [track, setTrack] = useState<TrackData | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const hudListenersRef = useRef<Set<HudListener>>(new Set());
  const telemetryRef = useRef<TelemetryRefState>({
    agents: {},
    weights: {},
    paused: false,
    simSpeed: 1,
  });

  useEffect(() => {
    let active = true;
    let reconnectTimer: number | null = null;
    let lastHudEmit = 0;

    const connect = () => {
      const ws = new WebSocket(url);
      wsRef.current = ws;

      ws.onopen = () => {
        if (active) setConnected(true);
      };

      ws.onmessage = (event) => {
        const msg = JSON.parse(event.data);

        if (msg.type === 'init') {
          telemetryRef.current.weights = msg.weights;
          setTrack(msg.track);
        } else if (msg.type === 'track') {
          setTrack(msg.track);
        } else if (msg.type === 'frame') {
          const map: Record<string, AgentFrame> = {};
          for (const a of msg.agents as AgentFrame[]) {
            map[a.id] = a;
          }
          telemetryRef.current.agents = map;
          telemetryRef.current.paused = msg.paused;
          telemetryRef.current.simSpeed = msg.sim_speed ?? 1;

          const now = performance.now();
          if (now - lastHudEmit >= 66) {
            lastHudEmit = now;
            const snapshot: HudSnapshot = {
              agents: msg.agents,
              paused: msg.paused,
              simSpeed: msg.sim_speed ?? 1,
            };
            hudListenersRef.current.forEach((fn) => fn(snapshot));
          }
        }
      };

      ws.onclose = () => {
        if (!active) return;
        setConnected(false);
        reconnectTimer = window.setTimeout(connect, 1500);
      };

      ws.onerror = () => ws.close();
    };

    connect();

    return () => {
      active = false;
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      wsRef.current?.close();
    };
  }, [url]);

  const subscribeHud = useCallback((listener: HudListener) => {
    hudListenersRef.current.add(listener);
    return () => {
      hudListenersRef.current.delete(listener);
    };
  }, []);

  const sendCommand = useCallback((payload: Record<string, unknown>) => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(payload));
    }
  }, []);

  return { connected, track, telemetryRef, sendCommand, subscribeHud };
}