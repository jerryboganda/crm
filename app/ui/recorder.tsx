'use client';

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { refusalOf } from '../../src/channel-files';
import type { ChannelKind } from '../../src/channels';
import { Icon } from './icons';
import { fill, useText } from './preferences';
import { useWorkspace } from './session';

const formats = [
  { type: 'audio/mp4;codecs=mp4a.40.2', ending: 'm4a' },
  { type: 'audio/ogg;codecs=opus', ending: 'ogg' },
  { type: 'audio/webm;codecs=opus', ending: 'weba' },
];
const longest = 5 * 60;

/** WhatsApp refuses WebM, so a browser that records only WebM offers no recorder there. */
const formatFor = (kind: ChannelKind | null) =>
  typeof MediaRecorder === 'undefined'
    ? undefined
    : formats.find(
        ({ type }) =>
          MediaRecorder.isTypeSupported(type) &&
          !refusalOf(kind, { media_type: type.split(';')[0], byte_count: 0 }),
      );
const never = () => () => {};

export function Recorder({
  kind,
  onRunning,
  onDone,
}: {
  kind: ChannelKind | null;
  onRunning: (running: boolean) => void;
  onDone: (sound: Blob, name: string) => void;
}) {
  const t = useText();
  const { busy, notify } = useWorkspace();
  const able = useSyncExternalStore(
    never,
    () => !!formatFor(kind),
    () => false,
  );
  const [seconds, setSeconds] = useState<number>();
  const session = useRef<{ stop: (keep: boolean) => void }>(undefined);
  const level = useRef<HTMLSpanElement>(null);
  const turn = useRef(0);

  useEffect(
    () => () => {
      turn.current++;
      session.current?.stop(false);
    },
    [],
  );
  if (!able) return null;

  async function start() {
    const format = formatFor(kind)!;
    const mine = ++turn.current;
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (error) {
      if (mine !== turn.current) return;
      const missing = error instanceof DOMException && error.name === 'NotFoundError';
      return notify(missing ? 'microphoneMissing' : 'microphoneBlocked');
    }
    // The person pressed again or went elsewhere while the browser was asking. Nobody could stop this one.
    if (mine !== turn.current) return stream.getTracks().forEach((track) => track.stop());
    const recorder = new MediaRecorder(stream, { mimeType: format.type });
    const parts: Blob[] = [];
    let kept = false;
    let frame = 0;
    const began = Date.now();
    const sound = new AudioContext();
    const meter = sound.createAnalyser();
    meter.fftSize = 512;
    sound.createMediaStreamSource(stream).connect(meter);
    const wave = new Uint8Array(meter.fftSize);
    const draw = () => {
      meter.getByteTimeDomainData(wave);
      const loudest = wave.reduce((most, value) => Math.max(most, Math.abs(value - 128)), 0) / 128;
      if (level.current) level.current.style.transform = `scaleX(${Math.min(1, loudest * 1.6)})`;
      frame = requestAnimationFrame(draw);
    };
    const clock = window.setInterval(() => {
      const passed = Math.floor((Date.now() - began) / 1000);
      setSeconds(passed);
      if (passed >= longest) session.current?.stop(true);
    }, 250);
    recorder.ondataavailable = ({ data }) => parts.push(data);
    recorder.onstop = () => {
      window.clearInterval(clock);
      cancelAnimationFrame(frame);
      stream.getTracks().forEach((track) => track.stop());
      void sound.close();
      session.current = undefined;
      setSeconds(undefined);
      onRunning(false);
      if (kept && parts.length)
        onDone(new Blob(parts, { type: format.type.split(';')[0] }), `voice-note.${format.ending}`);
    };
    session.current = {
      stop(keep) {
        kept = keep;
        if (recorder.state !== 'inactive') recorder.stop();
      },
    };
    setSeconds(0);
    onRunning(true);
    recorder.start();
    draw();
  }

  if (seconds === undefined)
    return (
      <button
        type="button"
        className="quiet"
        disabled={busy}
        title={t.recordVoice}
        onClick={() => void start()}
      >
        <Icon name="mic" size={20} />
        <span className="tool-word">{t.recordVoice}</span>
      </button>
    );
  const time = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  return (
    <div className="recorder" role="group" aria-label={t.recordVoice}>
      <span className="small">{fill(t.recording, { time: `\u2066${time}\u2069` })}</span>
      <span className="level" role="img" aria-label={t.recordingLevel}>
        <span ref={level} />
      </span>
      <button type="button" className="primary" onClick={() => session.current?.stop(true)}>
        <Icon name="stop" size={20} />
        {t.stopRecording}
      </button>
      <button type="button" className="text" onClick={() => session.current?.stop(false)}>
        {t.discardRecording}
      </button>
    </div>
  );
}
