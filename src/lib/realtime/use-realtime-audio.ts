"use client";

/**
 * Browser audio hooks shared by the AI assistant's Realtime voice panel and
 * the test page's Realtime voice tab.
 *
 * Microphone capture records raw PCM16 through Web Audio rather than
 * MediaRecorder + decodeAudioData: mobile browsers disagree on the recording
 * codec and can refuse to decode a just-recorded clip. Playback reuses one
 * AudioContext unlocked by the user's gesture, because iOS will not start
 * audio on a context created after an awaited fetch.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import {
  float32ToPcm16Base64,
  playPcm16Base64On,
  type DecodedAudio,
  type PlaybackHandle,
} from "./browser-audio";

export interface MicCaptureError {
  name: string;
  message: string;
}

export type MicStartResult = { ok: true } | { ok: false; error: MicCaptureError };
export type MicStopResult = { ok: true; audio: DecodedAudio } | { ok: false; reason: "empty" };

function audioContextCtor(): typeof AudioContext | undefined {
  return (
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  );
}

function errorOf(err: unknown): MicCaptureError {
  if (err instanceof Error) return { name: err.name, message: err.message };
  return { name: "", message: String(err) };
}

export function useMicrophoneCapture() {
  const [recording, setRecording] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const recordingRef = useRef(false);
  const streamRef = useRef<MediaStream | null>(null);
  const contextRef = useRef<AudioContext | null>(null);
  const sourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const chunksRef = useRef<Float32Array[]>([]);

  const release = useCallback(() => {
    recordingRef.current = false;
    try {
      processorRef.current?.disconnect();
    } catch {
      /* already disconnected */
    }
    processorRef.current = null;
    try {
      sourceRef.current?.disconnect();
    } catch {
      /* already disconnected */
    }
    sourceRef.current = null;
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    const context = contextRef.current;
    contextRef.current = null;
    if (context && context.state !== "closed") {
      try {
        void context.close();
      } catch {
        /* already closed */
      }
    }
  }, []);

  useEffect(() => () => release(), [release]);

  useEffect(() => {
    if (!recording) {
      setElapsed(0);
      return;
    }
    const startedAt = Date.now();
    setElapsed(0);
    const timer = setInterval(() => {
      setElapsed(Math.floor((Date.now() - startedAt) / 1000));
    }, 1000);
    return () => clearInterval(timer);
  }, [recording]);

  const start = useCallback(async (): Promise<MicStartResult> => {
    if (recordingRef.current) return { ok: true };
    const Ctor = audioContextCtor();
    if (!Ctor || !navigator.mediaDevices?.getUserMedia) {
      return {
        ok: false,
        error: { name: "NotSupportedError", message: "Audio capture unavailable" },
      };
    }
    // Create and resume the context synchronously inside the tap: mobile
    // browsers only allow it to start from a user gesture, and waiting for the
    // permission prompt first would lose that gesture.
    let context: AudioContext;
    try {
      context = new Ctor();
      void context.resume?.().catch(() => {});
    } catch (err) {
      return { ok: false, error: errorOf(err) };
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      contextRef.current = context;
      // Do not await resume here: iOS can leave the promise pending when it is
      // called outside the original gesture, and the processor must start now.
      void context.resume?.().catch(() => {});
      const source = context.createMediaStreamSource(stream);
      const processor = context.createScriptProcessor(4096, 1, 1);
      chunksRef.current = [];
      processor.onaudioprocess = (event) => {
        const input = event.inputBuffer.getChannelData(0);
        chunksRef.current.push(new Float32Array(input));
      };
      source.connect(processor);
      processor.connect(context.destination);
      sourceRef.current = source;
      processorRef.current = processor;
      recordingRef.current = true;
      setRecording(true);
      return { ok: true };
    } catch (err) {
      release();
      try {
        void context.close();
      } catch {
        /* already closed */
      }
      return { ok: false, error: errorOf(err) };
    }
  }, [release]);

  const stop = useCallback((): MicStopResult | null => {
    if (!recordingRef.current) return null;
    recordingRef.current = false;
    setRecording(false);
    const chunks = chunksRef.current;
    chunksRef.current = [];
    const sampleRate = contextRef.current?.sampleRate ?? 48000;
    release();
    const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
    if (total < sampleRate * 0.15) return { ok: false, reason: "empty" };
    const samples = new Float32Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      samples.set(chunk, offset);
      offset += chunk.length;
    }
    try {
      const audio = float32ToPcm16Base64(samples, sampleRate);
      if (!audio.base64) return { ok: false, reason: "empty" };
      return { ok: true, audio };
    } catch {
      return { ok: false, reason: "empty" };
    }
  }, [release]);

  const cancel = useCallback(() => {
    recordingRef.current = false;
    setRecording(false);
    chunksRef.current = [];
    release();
  }, [release]);

  return { recording, elapsed, start, stop, cancel };
}

export function useRealtimePlayback() {
  const contextRef = useRef<AudioContext | null>(null);
  const handleRef = useRef<PlaybackHandle | null>(null);

  /** Unlock the playback context from a user gesture and reuse it across turns. */
  const ensure = useCallback((): AudioContext | null => {
    const Ctor = audioContextCtor();
    if (!Ctor) return null;
    if (!contextRef.current) contextRef.current = new Ctor();
    const ctx = contextRef.current;
    void ctx.resume?.().catch(() => {});
    return ctx;
  }, []);

  const stop = useCallback(() => {
    handleRef.current?.stop();
    handleRef.current = null;
  }, []);

  const play = useCallback(
    (base64: string) => {
      const ctx = ensure();
      if (!ctx || !base64) return;
      stop();
      handleRef.current = playPcm16Base64On(ctx, base64);
    },
    [ensure, stop],
  );

  useEffect(
    () => () => {
      stop();
      const ctx = contextRef.current;
      contextRef.current = null;
      if (ctx && ctx.state !== "closed") {
        try {
          void ctx.close();
        } catch {
          /* already closed */
        }
      }
    },
    [stop],
  );

  return { ensure, play, stop };
}
