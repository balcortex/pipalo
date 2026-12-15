import { Howl } from "howler";
import { perform } from "./performance";
import type { Clip } from "./lines";
import lines from "./breakfast.json";
import manifest from "./clips/manifest.json";
import timing from "./clips/timing.json";
import type { Food } from "./state";

const files = import.meta.glob<string>("./clips/*.mp3", {
  eager: true,
  query: "?url",
  import: "default",
});
let cancel: (() => void) | undefined;
export const isSpeaking = () => Boolean(cancel);

export function silence() {
  const stop = cancel;
  cancel = undefined;
  stop?.();
  document.body.classList.remove("talk");
}

function speechParts(line: string, wordOnly: boolean) {
  return line
    .split(/(\[[^\]]+\])/)
    .filter((s) => /\p{L}/u.test(s) && (!wordOnly || s.startsWith("[")))
    .map((part) =>
      part.startsWith("[")
        ? { text: part.slice(1, -1), lang: "en-US" }
        : { text: part, lang: "es-MX" },
    );
}

function pickVoice(voices: SpeechSynthesisVoice[], lang: string) {
  const prefix = lang.slice(0, 2).toLowerCase();
  const preferred =
    prefix === "es"
      ? ["dalia", "sabina", "paulina", "mia", "google español de estados unidos", "google español"]
      : ["aria", "jenny", "samantha", "google us english", "zira"];
  const matching = voices.filter((v) =>
    v.lang.toLowerCase().replace("_", "-").startsWith(prefix),
  );
  for (const name of preferred) {
    const found = matching.find((v) => v.name.toLowerCase().includes(name));
    if (found) return found;
  }
  return (
    matching.find(
      (v) => v.lang.toLowerCase().replace("_", "-") === lang.toLowerCase(),
    ) ??
    matching[0] ??
    null
  );
}

function browserVoice(
  line: string,
  done: () => void,
  wordOnly = false,
  failed = done,
) {
  if (!window.speechSynthesis || !window.SpeechSynthesisUtterance)
    return failed();
  const synth = window.speechSynthesis;
  let timer = 0;
  let waitTimer = 0;
  let active = true;
  const stop = () => {
    active = false;
    clearTimeout(timer);
    clearTimeout(waitTimer);
    synth.removeEventListener?.("voiceschanged", run);
    synth.cancel();
  };
  const complete = (callback: () => void) => {
    if (cancel !== stop) return;
    cancel = undefined;
    stop();
    callback();
  };
  const run = () => {
    if (!active || cancel !== stop) return;
    clearTimeout(waitTimer);
    synth.removeEventListener?.("voiceschanged", run);
    const voices = synth.getVoices();
    const parts = speechParts(line, wordOnly);
    for (const [i, part] of parts.entries()) {
      const speech = new SpeechSynthesisUtterance(part.text);
      speech.lang = part.lang;
      speech.voice = pickVoice(voices, part.lang);
      speech.rate = part.lang === "en-US" ? 0.85 : 0.92;
      speech.pitch = 1.22;
      speech.onstart = () => {
        if (cancel === stop) document.body.classList.add("talk");
      };
      if (i === parts.length - 1) speech.onend = () => complete(done);
      speech.onerror = () => complete(failed);
      synth.speak(speech);
    }
  };
  timer = window.setTimeout(() => complete(failed), 15000);
  cancel = stop;
  if (synth.getVoices().length > 0) {
    run();
  } else {
    synth.addEventListener?.("voiceschanged", run);
    waitTimer = window.setTimeout(run, 350);
  }
}

export function sayFood(word: Food, english: boolean, muted: boolean) {
  say([english ? `discover-${word}` : word], muted, english);
}

export function say(
  keys: readonly Clip[],
  muted: boolean,
  wordOnly = false,
  onDone?: () => void,
) {
  playQueue(keys, muted, wordOnly, onDone);
}

export type RoomSpeechSpec = {
  template: "favorite" | "paint" | "count" | "like" | "wonder" | "retry" | "finish";
  item?: string;
  color?: string;
  count?: number;
  style?: "playful" | "curious" | "gentle";
  animal?: boolean;
  excluded?: boolean;
  from_step?: "intro" | "item" | "color" | "count" | "yes" | "no" | "spoken";
  en_word?: string;
};

const pollyBufferCache = new Map<string, AudioBuffer>();

function getAudioCtx(): AudioContext | undefined {
  if (typeof window === "undefined") return undefined;
  const Ctor =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!Ctor) return undefined;
  try {
    victoryCtx ??= new Ctor();
    if (victoryCtx.state === "suspended") void victoryCtx.resume();
    return victoryCtx;
  } catch {
    return undefined;
  }
}

export function unlockAudio() {
  getAudioCtx();
}

function playDecodedBuffer(
  buffer: AudioBuffer,
  onDone?: () => void,
  onFail?: () => void,
) {
  const ctx = getAudioCtx();
  if (!ctx) {
    (onFail ?? onDone)?.();
    return;
  }
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  src.connect(ctx.destination);
  const stop = () => {
    clearTimeout(timer);
    src.onended = null;
    try {
      src.stop();
    } catch {
      // Ignore already-stopped source.
    }
    src.disconnect();
  };
  const finish = (failed: boolean) => {
    if (cancel !== stop) return;
    cancel = undefined;
    stop();
    document.body.classList.remove("talk");
    if (failed && onFail) onFail();
    else onDone?.();
  };
  src.onended = () => finish(false);
  const timer = window.setTimeout(
    () => finish(false),
    Math.ceil(buffer.duration * 1000) + 1200,
  );
  cancel = stop;
  document.body.classList.add("talk");
  const startNow = () => {
    if (cancel !== stop) return;
    try {
      // 50ms cushion prevents desktop/mobile audio hardware wake from clipping the first syllable.
      src.start(ctx.currentTime + 0.05);
    } catch {
      finish(true);
    }
  };
  if (ctx.state === "suspended") {
    void ctx.resume().then(startNow, () => finish(true));
  } else {
    startNow();
  }
}

function playAudioUrl(
  src: string,
  onDone?: () => void,
  onFail?: () => void,
  format?: string[],
) {
  const stop = () => {
    clearTimeout(timer);
    clip.unload();
  };
  const finish = (failed: boolean) => {
    if (cancel !== stop) return;
    cancel = undefined;
    stop();
    document.body.classList.remove("talk");
    if (failed && onFail) onFail();
    else onDone?.();
  };
  const clip = new Howl({
    src: [src],
    format,
    preload: false,
    onplay: () => {
      if (cancel !== stop) return;
      clearTimeout(timer);
      document.body.classList.add("talk");
    },
    onend: () => finish(false),
    onloaderror: () => finish(true),
    onplayerror: () => finish(true),
  });
  const timer = window.setTimeout(() => finish(true), 12000);
  cancel = stop;
  clip.load();
  clip.play();
}

function playRoomClip(id: string, onDone?: () => void, onFail?: () => void) {
  const src = files[`./clips/${id}.mp3`];
  if (!src) {
    (onFail ?? onDone)?.();
    return;
  }
  const cacheKey = `clip:${id}`;
  const cached = pollyBufferCache.get(cacheKey);
  if (cached) {
    playDecodedBuffer(cached, onDone, onFail);
    return;
  }
  const ctx = getAudioCtx();
  if (!ctx) {
    playAudioUrl(src, onDone, onFail);
    return;
  }
  let aborted = false;
  const stop = () => {
    aborted = true;
  };
  cancel = stop;
  void fetch(src)
    .then((r) => {
      if (!r.ok) throw new Error("clip fetch failed");
      return r.arrayBuffer();
    })
    .then((buf) => ctx.decodeAudioData(buf))
    .then((decoded) => {
      if (aborted || cancel !== stop) return;
      pollyBufferCache.set(cacheKey, decoded);
      cancel = undefined;
      playDecodedBuffer(decoded, onDone, onFail);
    })
    .catch(() => {
      if (aborted || cancel !== stop) return;
      cancel = undefined;
      playAudioUrl(src, onDone, onFail);
    });
}

export function speakRoom(
  line: string,
  muted: boolean,
  fallback?: string,
  onDone?: () => void,
  spec?: RoomSpeechSpec,
) {
  silence();
  if (muted || document.hidden) {
    if (onDone) queueMicrotask(onDone);
    return;
  }
  // Unlock iOS Safari AudioContext synchronously inside the user's tap gesture
  // so async Polly responses play immediately without autoplay stalls.
  const ctx = getAudioCtx();

  const fallbackVoice = () => {
    if (fallback && files[`./clips/${fallback}.mp3`]) {
      playRoomClip(fallback, onDone, () => {
        browserVoice(
          line,
          () => {
            document.body.classList.remove("talk");
            onDone?.();
          },
          false,
          () => {
            document.body.classList.remove("talk");
            onDone?.();
          },
        );
      });
      return;
    }
    browserVoice(
      line,
      () => {
        document.body.classList.remove("talk");
        onDone?.();
      },
      false,
      () => {
        document.body.classList.remove("talk");
        onDone?.();
      },
    );
  };

  if (!spec) {
    fallbackVoice();
    return;
  }

  const key = JSON.stringify(spec);
  const cached = pollyBufferCache.get(key);
  if (cached) {
    playDecodedBuffer(cached, onDone, fallbackVoice);
    return;
  }

  const controller = new AbortController();
  const abortTimer = window.setTimeout(() => controller.abort(), 2400);
  const stopFetch = () => {
    clearTimeout(abortTimer);
    controller.abort();
  };
  cancel = stopFetch;

  const apiBase = (import.meta.env.VITE_API_BASE ?? "").replace(/\/$/, "");
  void fetch(`${apiBase}/v1/room/speech`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: key,
    signal: controller.signal,
  })
    .then(async (res) => {
      clearTimeout(abortTimer);
      if (cancel !== stopFetch) return;
      if (!res.ok) {
        cancel = undefined;
        fallbackVoice();
        return;
      }
      if (ctx) {
        const raw = await res.arrayBuffer();
        if (cancel !== stopFetch) return;
        const decoded = await ctx.decodeAudioData(raw);
        if (cancel !== stopFetch) return;
        pollyBufferCache.set(key, decoded);
        cancel = undefined;
        playDecodedBuffer(decoded, onDone, fallbackVoice);
      } else {
        const blob = await res.blob();
        if (cancel !== stopFetch) return;
        const url = URL.createObjectURL(blob);
        cancel = undefined;
        playAudioUrl(url, onDone, fallbackVoice, ["mp3"]);
      }
    })
    .catch(() => {
      clearTimeout(abortTimer);
      if (cancel !== stopFetch) return;
      cancel = undefined;
      fallbackVoice();
    });
}

function playQueue(
  keys: readonly Clip[],
  muted: boolean,
  wordOnly: boolean,
  onDone?: () => void,
) {
  silence();
  if (muted || document.hidden) {
    if (onDone) queueMicrotask(onDone);
    return;
  }
  let position = 0;
  function next() {
    document.body.classList.remove("talk");
    if (position >= keys.length || document.hidden) {
      onDone?.();
      return;
    }
    const key = keys[position++];
    const line = lines[key];
    const voices = window.speechSynthesis?.getVoices() ?? [];
    // Prefer the browser when it has a voice for every language in this line.
    if (
      speechParts(line, wordOnly).every(({ lang }) =>
        voices.some((voice) =>
          voice.lang.toLowerCase().startsWith(lang.slice(0, 2)),
        ),
      )
    ) {
      return browserVoice(line, next, wordOnly, () => recorded(key, true));
    }
    recorded(key, false);
  }
  function recorded(key: Clip, triedBrowser: boolean) {
    const fallback = () =>
      triedBrowser ? next() : browserVoice(lines[key], next, wordOnly);
    const src = files[`./clips/${key}.mp3`];
    const track = timing[key];
    const offset = track.words.at(-1);
    const end = Number(track.visemes.at(-1)?.[0]);
    const sprite =
      wordOnly &&
      track.sha256 === manifest[key]?.sha256 &&
      offset !== undefined &&
      end > offset
        ? {
            word: [Math.max(0, offset - 25), end - offset + 65] as [
              number,
              number,
            ],
          }
        : undefined;
    if (!src || manifest[key]?.line !== lines[key]) return fallback();
    if (wordOnly && !sprite) return fallback();

    let endPerformance: (() => void) | undefined;
    const stop = () => {
      clearTimeout(timer);
      endPerformance?.();
      clip.unload();
    };
    const finish = (useFallback: boolean) => {
      // A late load, error or end from an old scene must not start more speech.
      if (cancel !== stop) return;
      cancel = undefined;
      stop();
      if (useFallback) fallback();
      else next();
    };
    const clip = new Howl({
      src: [src],
      sprite,
      preload: false,
      onplay: () => {
        if (cancel !== stop) return;
        clearTimeout(timer);
        document.body.classList.add("talk");
        endPerformance = perform(key, manifest[key].sha256, () => clip.seek());
      },
      onend: () => finish(false),
      onloaderror: () => finish(true),
      onplayerror: () => finish(true),
    });
    const timer = window.setTimeout(() => finish(true), 3500);
    cancel = stop;
    clip.load();
    clip.play(sprite ? "word" : undefined);
  }
  next();
}

export type VictoryStyle =
  | "confetti"
  | "fireworks"
  | "bubbles"
  | "hearts"
  | "stars";

let victoryCtx: AudioContext | undefined;

// Playful Web Audio victory fanfare reserved for spoken English celebrations.
export function playVictorySound(style: VictoryStyle, muted: boolean) {
  if (muted || typeof window === "undefined") return;
  const Ctor =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!Ctor) return;
  try {
    victoryCtx ??= new Ctor();
    if (victoryCtx.state === "suspended") void victoryCtx.resume();
    const ctx = victoryCtx;
    const now = ctx.currentTime + 0.02;

    const melodies: Record<VictoryStyle, [number, number, number][]> = {
      // [freqHz, startOffsetSec, durationSec]
      confetti: [
        [523.25, 0.0, 0.14], // C5
        [659.25, 0.1, 0.14], // E5
        [783.99, 0.2, 0.16], // G5
        [1046.5, 0.32, 0.45], // C6
        [1318.5, 0.44, 0.55], // E6 sparkle
      ],
      fireworks: [
        [392.0, 0.0, 0.14], // G4
        [523.25, 0.11, 0.14], // C5
        [659.25, 0.22, 0.16], // E5
        [783.99, 0.34, 0.2], // G5
        [1046.5, 0.5, 0.52], // C6
        [1567.98, 0.62, 0.45], // G6 pop
      ],
      bubbles: [
        [523.25, 0.0, 0.11], // C5
        [587.33, 0.08, 0.11], // D5
        [659.25, 0.16, 0.11], // E5
        [783.99, 0.24, 0.13], // G5
        [880.0, 0.33, 0.15], // A5
        [1046.5, 0.44, 0.52], // C6
      ],
      hearts: [
        [587.33, 0.0, 0.16], // D5
        [739.99, 0.12, 0.16], // F#5
        [880.0, 0.24, 0.18], // A5
        [1174.66, 0.38, 0.54], // D6
        [1479.98, 0.52, 0.48], // F#6
      ],
      stars: [
        [783.99, 0.0, 0.13], // G5
        [987.77, 0.09, 0.13], // B5
        [1174.66, 0.18, 0.16], // D6
        [1567.98, 0.3, 0.55], // G6
        [1975.53, 0.44, 0.48], // B6 twinkle
      ],
    };

    const master = ctx.createGain();
    master.gain.setValueAtTime(0.18, now);
    master.connect(ctx.destination);

    const wave: OscillatorType =
      style === "fireworks"
        ? "triangle"
        : style === "stars" || style === "hearts"
          ? "sine"
          : "triangle";

    for (const [freq, offset, dur] of melodies[style]) {
      const osc = ctx.createOscillator();
      const harm = ctx.createOscillator();
      const gain = ctx.createGain();
      const hGain = ctx.createGain();
      osc.type = wave;
      osc.frequency.setValueAtTime(freq, now + offset);
      harm.type = "sine";
      harm.frequency.setValueAtTime(freq * 2, now + offset);

      gain.gain.setValueAtTime(0.0001, now + offset);
      gain.gain.exponentialRampToValueAtTime(0.65, now + offset + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + offset + dur);

      hGain.gain.setValueAtTime(0.0001, now + offset);
      hGain.gain.exponentialRampToValueAtTime(0.22, now + offset + 0.02);
      hGain.gain.exponentialRampToValueAtTime(0.0001, now + offset + dur * 0.8);

      osc.connect(gain);
      harm.connect(hGain);
      gain.connect(master);
      hGain.connect(master);
      osc.start(now + offset);
      harm.start(now + offset);
      osc.stop(now + offset + dur + 0.03);
      harm.stop(now + offset + dur + 0.03);
    }
  } catch {
    // AudioContext may be blocked in headless or restricted environments.
  }
}
