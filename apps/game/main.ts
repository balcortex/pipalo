import {voiceSupported,voiceEnabled,prepareVoice,listen,isListening,stopListening} from "./voice";
import "@fontsource/fredoka/latin-700.css";
import "@fontsource/nunito/latin-800.css";
import "./style.css";
import { enterScene, playToy, reactToChoice, stopMotion } from "./motion";
import { room, matchingCards } from "./home";
import { pipo } from "./pipo";
import { picture, icon } from "./items";
import { say, silence, isSpeaking, speakRoom, unlockAudio } from "./audio";
import { startPainting } from "./painting";
import { type Clip, names, promptFor } from "./lines";
import { showCaption } from "./performance";
import { drawCue } from "./cues";
import { prepareFeed, prepareFind } from "./planner";
import { family } from "./family";
import { mountMemory } from "./memory";
import {
  type Food,
  type Profile,
  type Result,
  attempt,
  award,
  empty,
  food,
  gifts,
  load,
  options,
  refreshDay,
  resolveTrial,
  save,
  serve,
  stopped,
  target,
  today,
} from "./state";

const app = document.querySelector<HTMLElement>("#app")!;
const dialog = document.querySelector("dialog")!;
let p: Profile,
  busy = false,
  failure = false,
  paused = false,
  broken = false;
let idle: number[] = [];
const stopHints = () => {
  idle.forEach(clearTimeout);
  idle = [];
};
let current: Clip[] = [];
let findPlan: ReturnType<typeof prepareFind> | undefined;
let feedPlan: ReturnType<typeof prepareFeed> | undefined;
let closeMemory: (() => void) | undefined;
let painting: ReturnType<typeof startPainting> | undefined;
let exploringUntil = 0;
let voiceLoading = false;
let handsFree = false;
let resumeTimer = 0;
const button = (
  action: string,
  title: string,
  body: string,
  style = "circle",
) =>
  `<button type="button" class="${style}" data-action="${action}" aria-label="${title}">${body}</button>`;
const object = (id: keyof typeof names, style = "object") =>
  button(id, names[id], picture(id), style);
const primary = (
  action: string,
  text: string,
  symbol: "play" | "next" | "home" | "again",
) => button(action, text, icon(symbol), "primary");
const isTrial = () => p.scene === "find" || p.scene === "feed";
const isHome = () => p.scene === "home";
const clockBlocked = () => stopped(p);
const card = (id: Food) =>
  object(id, "object plate" + (p.hint >= 3 && target(p) === id ? " glow" : ""));
const resume = () => p.scene !== "home" && p.scene !== "finish";
let shelved = false;
function controls(home: boolean) {
  return `<header>
   ${button("sound", p.muted ? "Activar sonido" : "Silenciar", icon(p.muted ? "mute" : "sound"))}
   ${home ? button("family", "Familia", icon("family") + "Familia", "circle family") : button("home", "Inicio", icon("home"))}
  </header>`;
}

function home() {
  return `<h1 class="sr-only">Pipalo</h1>
  <div class="hero">${button("talk", "Hablar con Pipo", pipo, "pet")}</div>
  <div class="conversation" hidden>
    <span class="room-caption" aria-live="polite" hidden></span>
    <button type="button" class="painting" hidden data-action="replay-picture"></button>
    <div class="room-conversation"></div>
  </div>
  ${voiceSupported()?button("listen","Activar micrófono",icon("mic")+icon("micOff")+icon("stop"),"circle voice-button"):""}`;
}

function stopHandsFree() {
  handsFree = false;
  voiceLoading = false;
  clearTimeout(resumeTimer);
  stopListening();
  const mic = app.querySelector<HTMLButtonElement>(".voice-button");
  if (mic) {
    mic.removeAttribute("data-voice");
    mic.setAttribute("aria-label", "Activar micrófono");
  }
}

function pauseMicForSpeech() {
  clearTimeout(resumeTimer);
  stopListening();
  const mic = app.querySelector<HTMLButtonElement>(".voice-button");
  if (handsFree && mic) {
    mic.dataset.voice = "waiting";
    mic.setAttribute("aria-label", "Micrófono en pausa mientras Pipo habla");
  }
}

function scheduleVoiceTurn(delay = 350) {
  if (!handsFree || !voiceEnabled() || document.hidden || clockBlocked() || dialog.open)
    return;
  clearTimeout(resumeTimer);
  const mic = app.querySelector<HTMLButtonElement>(".voice-button");
  if (mic && isSpeaking()) {
    mic.dataset.voice = "waiting";
    mic.setAttribute("aria-label", "Micrófono en pausa mientras Pipo habla");
  }
  resumeTimer = window.setTimeout(() => {
    if (!handsFree || isSpeaking() || document.hidden || clockBlocked() || dialog.open)
      return;
    openVoiceTurn();
  }, delay);
}

function openVoiceTurn() {
  const mic = app.querySelector<HTMLButtonElement>(".voice-button");
  if (!mic || !mic.isConnected || !voiceEnabled() || !handsFree) return;
  exploringUntil = Date.now() + 20000;
  const labels = Array.from(
    app.querySelectorAll<HTMLElement>(".room-answer"),
    (el) => el.getAttribute("aria-label")!,
  );
  listen(
    mic,
    labels,
    (intent, denied) => {
      if (denied) {
        stopHandsFree();
        speakRoom(
          "No pude activar el micrófono. Puedes tocar los dibujos.",
          p.muted,
        );
        return;
      }
      if (!handsFree || clockBlocked() || !mic.isConnected || dialog.open) return;
      if (intent && "id" in intent) {
        stopConversation(true);
        enterScene("greet");
        painting = startPainting(
          app,
          () => p.muted,
          !!p.captions,
          intent.id,
          speechHooks,
          intent.lang === "en" ? intent.word : undefined,
        );
      } else if (intent && "index" in intent) {
        painting?.answer(
          intent.index,
          intent.lang === "en" ? intent.word : undefined,
        );
      } else {
        // Silence or unrecognized audio: keep hands-free open and quietly re-arm.
        scheduleVoiceTurn(180);
      }
    },
    10000,
  );
}

const speechHooks = {
  onSpeakStart: pauseMicForSpeech,
  onSpeakEnd: scheduleVoiceTurn,
};

function stopConversation(keepHandsFree = false) {
  if (!keepHandsFree) stopHandsFree();
  else {
    clearTimeout(resumeTimer);
    stopListening();
  }
  painting?.stop();
  painting = undefined;
}

function openMemory() {
  stopConversation();
  stopHints();
  silence();
  stopMotion();
  app.className = "memory";
  app.innerHTML =
    room +
    controls(false) +
    `
    <section class="memory-stage" aria-label="Memorama">
      <div class="memory-pet">${pipo}</div>
      <div class="memory-example" aria-hidden="true">${picture("apple")}${icon("check")}${picture("apple")}</div>
      <div class="memory-board"></div>
      <span class="memory-status sr-only" role="status"></span>
      <button type="button" class="circle memory-again" aria-label="Jugar otra vez" hidden>${icon("again")}</button>
    </section>`;
  closeMemory = mountMemory(app, p);
}
function bottom() {
  if (failure) return primary("retry", "Reintentar", "again");
  if (paused) return primary("play", "Continuar", "play");
  switch (p.scene) {
    case "wake":
      return object("tray", "object plate glow");
    case "discover":
      return object(target(p), "object plate glow");
    case "find":
    case "feed":
      return p.options.map(card).join("");
    case "branch":
      return object("banana", "object plate") + object("milk", "object plate");
    case "repeat":
      return object("milk", "object") + primary("next", "Seguir", "next");
    case "gift":
      return gifts.map((id) => object(id, "object plate")).join("");
    case "finish":
      return object(p.gifts[0]) + primary("home", "A casa", "home");
  }
}

function render(message: Clip[] = [], voice = true) {
  stopConversation();
  closeMemory?.();
  closeMemory = undefined;
  stopHints();
  silence();
  stopMotion();
  const blocked = clockBlocked();
  const welcome = (isHome() || shelved) && !blocked;
  const asking = !welcome && !blocked && !paused && !failure && isTrial();
  // A pictured match is assisted, even if sound is restored before the tap.
  if (asking && p.muted && !p.hint) {
    p.hint = 1;
    void persist();
  }
  current = blocked
    ? ["rest"]
    : failure
      ? ["retry"]
      : paused
        ? ["pause"]
        : message.length
          ? message
          : [promptFor(p)];
  const arriving = welcome && !app.classList.contains("welcome");
  const awarded = p.scene === "finish" && app.classList.contains("gift");
  app.className = welcome ? "welcome" : "story " + p.scene;
  const actions = blocked
    ? button("family", "Familia", icon("family") + "Familia", "circle family")
    : bottom();
  app.innerHTML =
    room +
    (welcome
      ? home()
      : `${controls(blocked)}
    <div class="story-top">
    <div class="bubble ${p.captions ? "captioned" : "illustrated"}">
      <div class="cue" aria-hidden="true"></div>
      <span class="${p.captions ? "" : "sr-only"}" aria-live="polite"></span>
      ${button("replay", p.muted ? "Repetir la imagen" : "Volver a escuchar", icon(p.muted ? "again" : "sound"))}</div>
    </div>
    <div class="companion">${button("replay", p.muted ? "Repetir la imagen con Pipo" : "Escuchar a Pipo", pipo, "pet")}</div>
    <div class="table"><div class="choices">${actions}</div></div>`);
  if (!welcome) {
    showCaption(current);
    drawCue(p, current[current.length - 1]);
  }
  if (arriving) enterScene("greet");
  else if (!welcome && !blocked && !paused && !failure && voice) {
    enterScene(
      awarded ? "finish" : current[0] === "success" ? "praise" : "prompt",
    );
  }
  if (voice && !welcome && !document.hidden) say(current, p.muted);
  if (asking && !document.hidden) hints();
}
function hints() {
  const start = () => {
    if (isSpeaking()) {
      idle.push(window.setTimeout(start, 300));
      return;
    }
    for (const [level, seconds] of [
      [1, 5],
      [2, 10],
      [3, 20],
      [4, 35],
    ]) {
      idle.push(
        window.setTimeout(() => {
          if (busy || dialog.open || document.hidden) return;
          if (level === 4) {
            paused = true;
            render([], false);
            return;
          }
          p.hint = Math.max(p.hint, level);
          drawCue(p, promptFor(p));
          const index = p.options.indexOf(target(p));
          if (level !== 2)
            document.querySelectorAll(".plate")[index]?.classList.add("glow");
          if (level >= 2) {
            current = [promptFor(p)];
            showCaption(current);
            say(current, p.muted);
          }
          persist();
        }, seconds * 1000),
      );
    }
  };
  idle.push(window.setTimeout(start, 500));
}

let writes = Promise.resolve();
function persist() {
  writes = writes
    .then(() => save(p))
    .catch(() => {
      broken = true;
      stopMotion();
      stopHints();
      silence();
      app.innerHTML = `<div class="recovery">No se pudo guardar la partida. Cierra otras pestañas de Pipalo y recarga la página.${primary("reload", "Recargar", "again")}</div>`;
    });
  return writes;
}
async function submit(): Promise<Clip[] | undefined> {
  const request = p.pending!;
  silence();
  const correct = request.choice === request.target;
  await Promise.all([
    persist(),
    reactToChoice(request.choice, correct, p.scene === "feed"),
  ]);
  if (correct && p.scene === "feed")
    app.querySelector(".selected svg")?.classList.add("consumed");
  if (broken) return;
  try {
    const response = await fetch("/v1/attempts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(request),
      signal: AbortSignal.timeout(4500),
    });
    if (!response.ok) throw Error("attempt failed");
    const result: Result = await response.json();
    resolveTrial(p, request, result);
    if (p.scene === "branch") feedPlan = prepareFeed(p);
    failure = false;
    if (request.choice === request.target) return ["success", promptFor(p)];
    if (p.errors >= 4) return ["help", promptFor(p)];
    return [request.choice, promptFor(p)];
  } catch {
    failure = true;
    return [];
  }
}

async function act(action: string) {
  if (action === "reload") {
    location.reload();
    return;
  }
  if (broken || busy || dialog.open) return;
  if (action !== "listen") {
    clearTimeout(resumeTimer);
    stopListening();
  }
  if (
    (closeMemory || app.classList.contains("welcome")) &&
    action === "sound"
  ) {
    p.muted = !p.muted;
    silence();
    const sound = app.querySelector('[data-action="sound"]')!;
    sound.setAttribute("aria-label", p.muted ? "Activar sonido" : "Silenciar");
    sound.innerHTML = icon(p.muted ? "mute" : "sound");
    await persist();
    return;
  }
  if (action === "sound") {
    p.muted = !p.muted;
    render([], !p.muted);
    if (!p.muted && (shelved || isHome())) say(["hello"], false);
    await persist();
    return;
  }
  if (action === "family") {
    stopConversation();
    stopHints();
    silence();
    stopMotion();
    family(
      p,
      async () => {
        await persist();
        if (!broken) render([], false);
      },
      persist,
    );
    return;
  }
  if (action === "replay") {
    stopMotion();
    drawCue(p, current[current.length - 1]);
    say(current, p.muted);
    if (!clockBlocked() && isTrial() && !paused && !failure) {
      stopHints();
      hints();
    }
    return;
  }
  if (clockBlocked()) return;
  if (app.classList.contains("welcome")) {
    if (action === "listen" && voiceSupported()) {
      const mic = app.querySelector<HTMLButtonElement>(".voice-button")!;
      if (voiceLoading || handsFree || isListening()) {
        stopHandsFree();
        return;
      }
      silence();
      handsFree = true;
      exploringUntil = Date.now() + 20000;
      if (app.classList.contains("thinking")) stopConversation(true);
      if (!voiceEnabled()) {
        voiceLoading = true;
        mic.dataset.voice = "loading";
        mic.setAttribute("aria-label", "Cancelar micrófono");
        try {
          await prepareVoice();
        } catch {
          stopHandsFree();
          speakRoom(
            "No pude activar el micrófono. Puedes tocar los dibujos.",
            p.muted,
          );
          return;
        }
        if (!voiceLoading || !handsFree || !mic.isConnected || clockBlocked() || dialog.open) {
          stopHandsFree();
          return;
        }
        voiceLoading = false;
      }
      if (isSpeaking()) pauseMicForSpeech();
      else openVoiceTurn();
      return;
    }
    if (action === "talk") {
      stopConversation(true);
      silence();
      exploringUntil = Date.now() + 20000;
      enterScene("greet");
      painting = startPainting(app, () => p.muted, !!p.captions, undefined, speechHooks);
      return;
    }
    if (
      painting &&
      (action === "replay-picture" || /^answer-[0-4]$/.test(action))
    ) {
      exploringUntil = Date.now() + 20_000;
      if (action === "replay-picture") painting.replay();
      else painting.answer(Number(action.slice(7)));
      return;
    }
  }
  if (action === "memory" && (isHome() || shelved)) {
    openMemory();
    return;
  }
  if (action === "home") {
    stopConversation();
    exploringUntil = 0;
    findPlan?.cancel();
    findPlan = undefined;
    feedPlan?.cancel();
    feedPlan = undefined;
    shelved = true;
    if (p.scene === "finish") p.scene = "home";
    render();
    await persist();
    return;
  }
  if (
    Object.hasOwn(names, action) &&
    (isHome() || shelved || p.scene === "finish")
  ) {
    say([action as keyof typeof names], p.muted);
    playToy();
    return;
  }
  busy = true;
  stopHints();
  let message: Clip[] = [];
  try {
    app.querySelectorAll("button").forEach((b) => {
      b.disabled = true;
    });
    if (action === "play" || action === "breakfast") {
      shelved = false;
      paused = false;
      if (isHome()) p.scene = "wake";
      failure = !!p.pending;
      if (p.scene === "discover" && !findPlan) findPlan = prepareFind(p);
      if (p.scene === "branch" && !feedPlan) feedPlan = prepareFeed(p);
    } else if (action === "tray") {
      findPlan = prepareFind(p);
      p.scene = "discover";
      p.order = [...food];
      p.position = 0;
      p.results.apple ??= empty();
    } else if (action === "retry") {
      message = (await submit()) ?? [];
    } else if (action === "next") p.scene = "gift";
    else if (gifts.some((g) => g === action))
      award(
        p,
        gifts.find((g) => g === action)!,
      );
    else if (food.some((f) => f === action)) {
      const id = action as Food;
      if (p.scene === "discover") {
        if (++p.position >= food.length) {
          p.scene = "find";
          p.position = 0;
          p.order = (findPlan ?? prepareFind(p)).take();
          findPlan = undefined;
          options(p, target(p));
        } else p.results[target(p)] ??= empty();
      } else if (isTrial()) {
        app
          .querySelector('[data-action="' + id + '"]')
          ?.classList.add("selected");
        p.pending = attempt(p, id);
        message = (await submit()) ?? [];
      } else if (p.scene === "branch") {
        serve(p, id, feedPlan?.take());
        feedPlan = undefined;
      } else if (p.scene === "repeat") message = ["model"];
    }
    await persist();
    if (!broken) render(message);
  } finally {
    busy = false;
  }
}
app.addEventListener("click", (event) => {
  const action = (event.target as Element).closest<HTMLElement>("button")
    ?.dataset.action;
  if (action) void act(action);
});

document.addEventListener("keydown", (event) => {
  if (
    event.key === "Escape" &&
    !dialog.open &&
    app.classList.contains("welcome")
  )
    void act("menu");
});

async function start() {
  p = await load();
  p.scene = "home";
  failure = false;
  render([], false);
  if (app.classList.contains("welcome")) {
    app.querySelector(".pet")?.classList.add("tap-hint");
    let greeted = false;
    const greet = () => {
      if (greeted || !app.classList.contains("welcome") || isSpeaking()) return;
      greeted = true;
      speakRoom(
        "¡Hola! Soy Pipo. Tócame o usa el micrófono para jugar.",
        p.muted,
        "room-hello",
      );
    };
    // Desktop plays immediately; mobile browsers block autoplay until the first tap,
    // so unlock AudioContext on the first touch and greet if the child taps the room.
    speakRoom(
      "¡Hola! Soy Pipo. Tócame o usa el micrófono para jugar.",
      p.muted,
      "room-hello",
      () => {
        greeted = true;
      },
    );
    document.addEventListener(
      "pointerdown",
      (event) => {
        unlockAudio();
        const target = event.target as HTMLElement | null;
        if (!greeted && !target?.closest("button,[data-action]")) greet();
      },
      { once: true, capture: true },
    );
  }
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      stopConversation();
      stopMotion();
      stopHints();
      silence();
      void persist();
    } else if (!dialog.open && !busy && !closeMemory) {
      refreshDay(p);
      render([], false);
    }
  });
  window.setInterval(() => {
    if (document.hidden || broken || dialog.open || busy) return;
    if (p.day !== today()) {
      refreshDay(p);
      if (!closeMemory) render([], false);
    }
    if (
      !closeMemory &&
      !(app.classList.contains("welcome") && Date.now() < exploringUntil) &&
      (shelved ||
        isHome() ||
        paused ||
        failure ||
        clockBlocked() ||
        p.scene === "finish")
    )
      return;
    p.total++;
    p.active++;
    if (p.active % 5 === 0 || clockBlocked()) void persist();
    if (clockBlocked()) render();
  }, 1000);
}
start().catch(() => {
  app.innerHTML = "<p>Activa el almacenamiento del navegador para jugar.</p>";
});
