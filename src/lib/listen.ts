import * as Sentry from "@sentry/react";
import { isSpeaking } from "./speak";

const RATE = 16000;
const CHUNK = 800; // 50 ms

const WORKLET = `
class Tap extends AudioWorkletProcessor {
  constructor() { super(); this.step = sampleRate / ${RATE}; this.pos = 0; this.sum = 0; this.n = 0; this.out = new Int16Array(${CHUNK}); this.k = 0; }
  process(inputs) {
    const ch = inputs[0][0];
    if (!ch) return true;
    for (let i = 0; i < ch.length; i++) {
      this.sum += ch[i]; this.n++; this.pos++;
      if (this.pos >= this.step) {
        this.pos -= this.step;
        const s = Math.max(-1, Math.min(1, this.sum / this.n));
        this.out[this.k++] = s * 32767; this.sum = 0; this.n = 0;
        if (this.k === ${CHUNK}) { const b = this.out.buffer; this.port.postMessage(b, [b]); this.out = new Int16Array(${CHUNK}); this.k = 0; }
      }
    }
    return true;
  }
}
registerProcessor("tap", Tap);`;

export interface Listener {
  stop(): void;
}

interface Options {
  token: string;
  keyterms: string[];
  /** "mic", or the URL of a 16 kHz mono WAV to play and transcribe */
  input: "mic" | string;
  onOpen(): void;
  onPartial(text: string): void;
  onTurn(text: string): void;
  onLevel(level: number): void;
  onEnd(problem: string | null): void;
}

export async function listen(o: Options): Promise<Listener> {
  const ctx = new AudioContext();
  let stream: MediaStream | undefined;
  let ws: WebSocket | undefined;
  let clip: AudioBufferSourceNode | undefined;
  let over = false;

  const finish = (problem: string | null) => {
    if (over) return;
    over = true;
    try {
      clip?.stop();
    } catch {
      /* already stopped */
    }
    stream?.getTracks().forEach((t) => t.stop());
    void ctx.close().catch(() => {});
    if (ws && ws.readyState <= WebSocket.OPEN) ws.close();
    o.onLevel(0);
    o.onEnd(problem);
  };

  try {
    let node: AudioNode;
    if (o.input === "mic") {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 },
      });
      node = ctx.createMediaStreamSource(stream);
    } else {
      const res = await fetch(o.input);
      if (!res.ok) throw new Error(`Sample clip returned ${res.status}`);
      clip = ctx.createBufferSource();
      clip.buffer = await ctx.decodeAudioData(await res.arrayBuffer());
      clip.connect(ctx.destination);
      node = clip;
    }
    const url = URL.createObjectURL(new Blob([WORKLET], { type: "text/javascript" }));
    await ctx.audioWorklet.addModule(url);
    URL.revokeObjectURL(url);
    const tap = new AudioWorkletNode(ctx, "tap", { numberOfOutputs: 1, channelCount: 1, channelCountMode: "explicit" });

    const q = new URLSearchParams({
      token: o.token,
      speech_model: "assemblyai-stt-3-7-realtime-agent",
      mode: "balanced",
      sample_rate: String(RATE),
      encoding: "pcm_s16le",
      prompt: "A technician reading voltage and resistance measurements aloud at an electronics bench.",
      keyterms_prompt: JSON.stringify(o.keyterms.slice(0, 100)),
    });
    ws = new WebSocket(`wss://streaming.assemblyai.com/v3/ws?${q}`);
    const socket = ws;

    tap.port.onmessage = (e: MessageEvent<ArrayBuffer>) => {
      if (socket.readyState !== WebSocket.OPEN) return;
      const pcm = new Int16Array(e.data);
      // Send silence while the app talks, or it would log its own voice.
      if (o.input === "mic" && isSpeaking()) pcm.fill(0);
      let peak = 0;
      for (const s of pcm) peak = Math.max(peak, Math.abs(s));
      o.onLevel(peak / 32767);
      socket.send(pcm);
    };

    let ending = false;
    socket.onmessage = (e) => {
      const m = JSON.parse(e.data as string);
      if (m.type === "Begin") {
        node.connect(tap);
        tap.connect(ctx.destination); // keeps the worklet pulled; it outputs silence
        void ctx.resume();
        if (clip) {
          clip.onended = () => {
            // Trailing silence lets the last turn end by itself.
            setTimeout(() => {
              ending = true;
              if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type: "Terminate" }));
            }, 1500);
          };
          clip.start();
        }
        o.onOpen();
      } else if (m.type === "Turn") {
        if (m.end_of_turn) {
          o.onPartial("");
          if (m.transcript.trim()) o.onTurn(m.transcript);
        } else o.onPartial(m.transcript);
      } else if (m.type === "Termination") {
        finish(ending ? null : "The 5 minute voice session ended. Press the mic to go on.");
      } else if (m.type === "Error") {
        Sentry.captureMessage("Speech session error", { level: "warning", tags: { code: String(m.error_code ?? "none") } });
      }
    };
    socket.onclose = (e) => {
      if (over) return;
      const timeUp = e.code === 1000 || e.code === 3008;
      if (!timeUp) Sentry.captureMessage("Speech socket closed", { level: "warning", tags: { code: String(e.code), input: o.input === "mic" ? "mic" : "sample" } });
      finish(timeUp ? "The 5 minute voice session ended. Press the mic to go on." : "The voice connection dropped. Press the mic to try again.");
    };
  } catch (e) {
    const name = (e as Error).name;
    const problem =
      name === "NotAllowedError" ? "The browser blocked the microphone. Allow it, or type the reading."
      : name === "NotFoundError" ? "No microphone found. Type the reading instead."
      : "Voice could not start. Type the reading instead.";
    if (name !== "NotAllowedError" && name !== "NotFoundError") Sentry.captureException(e);
    finish(problem);
  }

  return {
    stop() {
      if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: "Terminate" }));
      finish(null);
    },
  };
}
