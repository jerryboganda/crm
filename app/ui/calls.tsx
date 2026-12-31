'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { LiveCall } from '../../src/calls';
import type { ConversationRecord } from '../../src/records';
import { Icon } from './icons';
import { callsChanged } from './live';
import { fill, useText } from './preferences';
import { useWorkspace } from './session';

const callThis = 'crm:call';

export const startCall = (conversation: string) =>
  window.dispatchEvent(new CustomEvent(callThis, { detail: conversation }));

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

/** The line of a call that is over, in its chat. */
export function CallFacts({ call }: { call: NonNullable<ConversationRecord['messages'][number]['call']> }) {
  const t = useText();
  const incoming = call.direction === 'incoming';
  return (
    <>
      <strong className="meta">{incoming ? t.callFromCustomer : t.callToCustomer}</strong>
      <p>
        {call.state === 'ended'
          ? fill(t.callLasted, { time: clock(call.seconds ?? 0) })
          : call.state === 'declined'
            ? t.callDeclined
            : incoming
              ? t.callMissed
              : t.callNoAnswer}
        {call.by && ` · ${call.by}`}
      </p>
    </>
  );
}

type Held = { id: string; peer: RTCPeerConnection; microphone: MediaStream; since: number };
type Loaded = { on: boolean; calls: LiveCall[]; ringIn: number | null };

/** The microphone, and a connection that plays the other side once there is one. */
async function connect(speaker: HTMLAudioElement) {
  const microphone = await navigator.mediaDevices.getUserMedia({ audio: true });
  // Meta's side is reachable from anywhere and learns this browser's address from the first packet.
  const peer = new RTCPeerConnection();
  for (const track of microphone.getTracks()) peer.addTrack(track, microphone);
  peer.addEventListener('track', ({ streams }) => {
    speaker.srcObject = streams[0];
    void speaker.play().catch(() => {});
  });
  return { peer, microphone };
}

/** The complete description of this side, once the browser has listed where it can be reached. */
async function described(peer: RTCPeerConnection, description: RTCSessionDescriptionInit) {
  await peer.setLocalDescription(description);
  if (peer.iceGatheringState !== 'complete')
    await new Promise<void>((done) => {
      peer.addEventListener('icegatheringstatechange', () => peer.iceGatheringState === 'complete' && done());
      setTimeout(done, 2000);
    });
  return peer.localDescription!.sdp;
}

const drop = (held: Held | null) => {
  held?.peer.close();
  held?.microphone.getTracks().forEach((track) => track.stop());
};

/** Rings, answers and places WhatsApp calls, on whatever screen the person is. */
export function Calls() {
  const t = useText();
  const { active, snapshot, post, run, notify } = useWorkspace();
  const [state, setState] = useState<Loaded>({ on: false, calls: [], ringIn: null });
  const [passed, setPassed] = useState<string[]>([]);
  const [muted, setMuted] = useState(false);
  /** On hold neither side hears the other. */
  const [onHold, setOnHold] = useState(false);
  /** The chat whose customer has to allow calls first. */
  const [ask, setAsk] = useState<string>();
  const [now, setNow] = useState(() => Date.now());
  const held = useRef<Held | null>(null);
  const speaker = useRef<HTMLAudioElement>(null);

  const hangUp = () => {
    drop(held.current);
    held.current = null;
    setMuted(false);
    setOnHold(false);
  };

  const load = useCallback(async () => {
    const started = Date.now();
    const response = await fetch('/api/calls', {
      headers: { 'x-workspace': active.id },
      cache: 'no-store',
    }).catch(() => null);
    if (!response?.ok) return;
    const loaded: Loaded = await response.json();
    setState(loaded);
    const line = held.current;
    if (!line) return;
    const call = loaded.calls.find(({ id }) => id === line.id);
    // A look that began before the call was written down says nothing about it.
    if (!call && line.id && started > line.since) hangUp();
    else if (call?.direction === 'outgoing' && call.answer && !line.peer.remoteDescription)
      await line.peer.setRemoteDescription({ type: 'answer', sdp: call.answer }).catch(() => {});
  }, [active.id]);

  useEffect(() => {
    void load();
    const changed = () => void load();
    window.addEventListener(callsChanged, changed);
    return () => window.removeEventListener(callsChanged, changed);
  }, [load]);

  // The live line says when something changed. This covers a line that is down, and a ring that starts later.
  useEffect(() => {
    if (!state.on) return;
    const again = window.setTimeout(
      () => void load(),
      state.ringIn === null ? 10_000 : state.ringIn * 1000 + 250,
    );
    return () => window.clearTimeout(again);
  }, [state, load]);

  // Leaving the page ends the sound, so the microphone does not stay open.
  useEffect(() => () => drop(held.current), []);

  useEffect(() => {
    const call = (event: Event) => {
      const conversation = (event as CustomEvent<string>).detail;
      if (held.current) return;
      void run(async () => {
        const line = await connect(speaker.current!).catch(() => {
          throw new Error('callMicrophone');
        });
        held.current = { id: '', ...line, since: Date.now() };
        try {
          const sdp = await described(line.peer, await line.peer.createOffer());
          const placed = await post('/api/calls', { action: 'call', conversation, sdp });
          if (placed.permission === false) {
            hangUp();
            return setAsk(conversation);
          }
          held.current = { id: placed.id, ...line, since: Date.now() };
          await load();
        } catch (error) {
          hangUp();
          throw error;
        }
      });
    };
    window.addEventListener(callThis, call);
    return () => window.removeEventListener(callThis, call);
  }, [run, post, load]);

  const answer = (call: LiveCall) =>
    void run(async () => {
      hangUp();
      const line = await connect(speaker.current!).catch(() => {
        throw new Error('callMicrophone');
      });
      held.current = { id: call.id, ...line, since: Date.now() };
      try {
        await line.peer.setRemoteDescription({ type: 'offer', sdp: call.offer! });
        const sdp = await described(line.peer, await line.peer.createAnswer());
        await post('/api/calls', { action: 'answer', id: call.id, sdp });
      } catch (error) {
        hangUp();
        throw error;
      } finally {
        await load();
      }
    });
  const end = (call: LiveCall) =>
    void run(async () => {
      hangUp();
      await post('/api/calls', { action: 'end', id: call.id });
      await load();
    });
  const later = (call: LiveCall) => {
    setPassed((ids) => [...ids, call.id]);
    if (call.first) void run(() => post('/api/calls', { action: 'pass', id: call.id }));
  };

  const shown = state.calls.filter(({ id, mine }) => mine || !passed.includes(id));
  const ringing = shown.some(({ direction, state }) => direction === 'incoming' && state === 'ringing');
  const talking = shown.some(({ state }) => state === 'answered');

  // Two short tones every two seconds while somebody is calling. A browser may refuse sound before the first tap.
  useEffect(() => {
    if (!ringing) return;
    const sound = new AudioContext();
    const tone = () => {
      for (const at of [0, 0.35]) {
        const note = sound.createOscillator();
        const level = sound.createGain();
        note.frequency.value = 660;
        level.gain.value = 0.08;
        note.connect(level).connect(sound.destination);
        note.start(sound.currentTime + at);
        note.stop(sound.currentTime + at + 0.25);
      }
    };
    tone();
    const repeat = window.setInterval(tone, 2000);
    return () => {
      window.clearInterval(repeat);
      void sound.close();
    };
  }, [ringing]);

  useEffect(() => {
    if (!talking) return;
    const tick = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(tick);
  }, [talking]);

  const sound = (silent: boolean, holding: boolean) => {
    held.current?.microphone.getAudioTracks().forEach((track) => (track.enabled = !silent && !holding));
    if (speaker.current) speaker.current.muted = holding;
    setMuted(silent);
    setOnHold(holding);
  };
  const handOver = (call: LiveCall, member: string) =>
    void run(async () => {
      await post('/api/calls', { action: 'handover', id: call.id, member });
      hangUp();
      notify('handedOver');
      await load();
    });

  return (
    <>
      <audio ref={speaker} autoPlay />
      {(shown.length > 0 || ask) && (
        <section className="call-panel" aria-label={t.calls} aria-live="assertive">
          {shown.map((call) => {
            const here = held.current?.id === call.id;
            const rings = call.direction === 'incoming' && call.state === 'ringing';
            return (
              <div key={call.id} className="call">
                <p>
                  <strong>
                    <bdi>{call.name}</bdi>
                  </strong>
                  {call.number && <bdi className="muted small">{call.number}</bdi>}
                  <span className="small">
                    {rings
                      ? t.callRinging
                      : call.state === 'answered'
                        ? `${t.callOn} · ${clock(Math.max(0, Math.round((now - Date.parse(call.answeredAt!)) / 1000)))}`
                        : t.callPlacing}
                  </span>
                  {!rings && !here && <span className="small">{t.callElsewhere}</span>}
                </p>
                <div className="row">
                  {rings ? (
                    <>
                      <button type="button" className="primary" onClick={() => answer(call)}>
                        <Icon name="phone" size={20} />
                        {t.callAnswer}
                      </button>
                      <button type="button" className="quiet" onClick={() => later(call)}>
                        {t.callLater}
                      </button>
                    </>
                  ) : (
                    <>
                      {here && (
                        <>
                          <button type="button" aria-pressed={muted} onClick={() => sound(!muted, onHold)}>
                            <Icon name="mic" size={20} />
                            {muted ? t.callUnmute : t.callMute}
                          </button>
                          <button type="button" aria-pressed={onHold} onClick={() => sound(muted, !onHold)}>
                            {onHold ? t.callResume : t.callHold}
                          </button>
                        </>
                      )}
                      <button type="button" className="danger" onClick={() => end(call)}>
                        {t.callEnd}
                      </button>
                      {here && call.state === 'answered' && (
                        <label>
                          {t.callPassTo}
                          <select value="" onChange={(event) => handOver(call, event.target.value)}>
                            <option value="" disabled>
                              {t.callPassChoose}
                            </option>
                            {snapshot?.colleagues
                              .filter(({ user_id }) => user_id !== snapshot.viewer)
                              .map(({ user_id, name }) => (
                                <option key={user_id} value={user_id}>
                                  {name}
                                </option>
                              ))}
                          </select>
                        </label>
                      )}
                    </>
                  )}
                </div>
              </div>
            );
          })}
          {ask && (
            <div className="call">
              <p>{t.callAllowFirst}</p>
              <div className="row">
                <button
                  type="button"
                  className="primary"
                  onClick={() =>
                    void run(async () => {
                      await post('/api/calls', { action: 'ask', conversation: ask });
                      setAsk(undefined);
                      notify('callAsked');
                    })
                  }
                >
                  {t.callAsk}
                </button>
                <button type="button" className="quiet" onClick={() => setAsk(undefined)}>
                  {t.cancel}
                </button>
              </div>
            </div>
          )}
        </section>
      )}
    </>
  );
}
