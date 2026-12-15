import { silence, speakRoom, type RoomSpeechSpec } from "./audio";
import { colors, nouns, offer, select, shuffled, useTurn, type Style, type Turn } from "./explore";
import { celebrateEnglish } from "./motion";
import { answerHead, numberGlyph, roomPicture } from "./room-art";

function joinLabels(labels: string[]) {
  if (labels.length <= 1) return labels.join("");
  return labels.slice(0, -1).join(", ") + " o " + labels[labels.length - 1];
}

function colorDrop(key: string) {
  const drop = document.createElement("span");
  drop.className = "swatch";
  drop.style.backgroundColor = colors[key][1];
  return drop;
}

function glyph(id: string, color?: string) {
  return roomPicture(id, color ? colors[color][1] : undefined);
}

const feminine = new Set(["turtle", "frog", "whale", "butterfly"]);
const isFeminine = (id: string) =>
  feminine.has(id) || nouns[id][2].startsWith("las ");
const counts = ["one", "two", "three", "four", "five"];
const numberLabels = ["Uno", "Dos", "Tres", "Cuatro", "Cinco"];
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
const inEnglish = (es: string, en: string) =>
  `${cap(es)} en inglés se dice [${en}.]`;
const praisedEnglish = (enWord: string) =>
  `¡Súper! ¡Dijiste [${enWord}] en inglés!`;

const praises: Record<Style, string> = {
  playful: "¡Bravo! ",
  curious: "¡Exacto! ",
  gentle: "¡Sí, muy bien! ",
};
const intros = {
  animal: {
    playful: "¡Mira quién vino a jugar! ¿Cuál es tu animal favorito?",
    curious: "Tengo una pregunta. ¿Cuál es tu animal favorito?",
    gentle: "Qué bonito jugar juntos. ¿Cuál es tu animal favorito?",
  },
  fruit: {
    playful: "¡Hora de frutas! ¿Cuál es tu fruta favorita?",
    curious: "Cuéntame algo rico. ¿Cuál es tu fruta favorita?",
    gentle: "Vamos a escoger una fruta. ¿Cuál es tu fruta favorita?",
  },
  paint: {
    playful: "¡Saquemos las pinturas! ",
    curious: "¡Qué divertido! Vamos a pintar: ",
    gentle: "¡Vamos a pintar! ",
  },
  count: {
    playful: "¡Mira cuántos aparecieron! ",
    curious: "¡Adivina cuántos hay! ",
    gentle: "¡Vamos a contar juntos! ",
  },
  like: {
    playful: "¡Qué rico! ¿A ti te gustan ",
    curious: "Dime una cosa. ¿Te gustan ",
    gentle: "¿Te gustan ",
  },
  wonder: {
    playful: "¡Imagina esto! ¿Has visto ",
    curious: "¡Qué sorpresa! ¿Alguna vez viste ",
    gentle: "¿Has visto ",
  },
} as const;

export function startPainting(
  app: HTMLElement,
  muted: () => boolean,
  captions: boolean,
  spoken?: string,
  hooks?: { onSpeakStart?: () => void; onSpeakEnd?: () => void },
  spokenEnglish?: string,
) {
  const controller = new AbortController();
  const pipoEl = app.querySelector<HTMLElement>(".pipo");
  const petEl = app.querySelector<HTMLElement>(".pet");
  petEl?.classList.remove("tap-hint");
  const bubble = app.querySelector<HTMLElement>(".conversation")!;
  const stage = bubble.querySelector<HTMLButtonElement>(".painting")!;
  const choices = bubble.querySelector<HTMLElement>(".room-conversation")!;
  const caption = bubble.querySelector<HTMLElement>(".room-caption")!;
  let stopped = false,
    timer = 0;
  let handlers: ((enWord?: string) => void)[] = [];
  let line = "",
    fallback: string | undefined,
    lastSpec: RoomSpeechSpec | undefined;
  const pool = offer();
  silence();
  app.classList.add("thinking");
  bubble.hidden = true;
  timer = window.setTimeout(() => controller.abort(), 1800);
  const request: Promise<Turn> = spoken
    ? Promise.resolve({
        kind: "paint",
        item: spoken,
        color: pool.colors[0],
        count: 1 + Math.floor(Math.random() * 5),
        motion: "hop",
        mood: "happy",
        style: "playful",
      })
    : select(pool, controller.signal);
  void request.then((turn) => {
    if (stopped) return;
    clearTimeout(timer);
    const {items,palette}=spoken?{items:[],palette:shuffled(pool.colors).slice(0,3)}:useTurn(pool,turn);
    app.classList.remove("thinking");
    bubble.hidden = false;
    pipoEl?.setAttribute("data-mood", turn.mood);
    let id = turn.item;
    let color: string | undefined;
    let amount: number | undefined;
    stage.dataset.motion = turn.motion;
    const style = turn.style;

    function present(
      text: string,
      clip?: string,
      show = true,
      options?: string[],
      spec?: RoomSpeechSpec,
    ) {
      if (options?.length) text += " " + joinLabels(options) + ".";
      line = text;
      fallback = clip;
      lastSpec = spec;
      caption.hidden = !captions;
      caption.textContent = text.replace(/[\[\]]/g, "");
      handlers = [];
      choices.replaceChildren();
      stage.hidden = !show;
      stage.replaceChildren();
      if (show) {
        stage.setAttribute("aria-label", "Repetir: " + caption.textContent);
        for (let i = 0; i < (amount ?? 1); i++)
          stage.append(glyph(id, color));
      }
      hooks?.onSpeakStart?.();
      speakRoom(
        text,
        muted(),
        clip,
        () => {
          if (!stopped) hooks?.onSpeakEnd?.();
        },
        spec,
      );
    }
    function option(label: string, art: Node, action: (enWord?: string) => void) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "room-answer";
      button.dataset.action = "answer-" + handlers.length;
      button.setAttribute("aria-label", label);
      button.append(art);
      handlers.push(action);
      choices.append(button);
    }
    function finish(from: "count" | "paint", enWord?: string) {
      const words = [
        amount ? counts[amount - 1] : "",
        color,
        amount && amount > 1 ? nouns[id][3] : id,
      ]
        .filter(Boolean)
        .join(" ");
      pipoEl?.setAttribute("data-mood", "happy");
      petEl?.classList.add("tap-hint");
      if (enWord)
        void celebrateEnglish({
          visual: from === "count" ? numberGlyph(amount!) : colorDrop(color!),
          muted: muted(),
        });
      const teach = enWord
        ? praisedEnglish(enWord)
        : from === "count"
          ? praises[style] + inEnglish(numberLabels[amount! - 1], counts[amount! - 1])
          : inEnglish(colors[color!][0], color!);
      present(
        `${teach} [${words}.] Tócame o di un animal o fruta para seguir jugando.`,
        from === "count" ? `room-num-${amount}` : `room-color-${color}`,
        true,
        undefined,
        {
          template: "finish",
          item: id,
          color,
          count: amount,
          style,
          from_step: from === "count" ? "count" : "color",
          ...(enWord ? { en_word: enWord } : {}),
        },
      );
      timer = window.setTimeout(() => {
        bubble.hidden = true;
        pipoEl?.removeAttribute("data-mood");
      }, 12000);
    }
    function count(
      intro: string,
      from_step: RoomSpeechSpec["from_step"] = "intro",
      enWord?: string,
    ) {
      const shown = turn.count;
      amount = shown;
      const ask = isFeminine(id) ? "¿Cuántas hay?" : "¿Cuántos hay?";
      let misses = 0;
      present(
        intro + " " + ask + " Toca o di el número.",
        `room-num-${shown}`,
        true,
        numberLabels,
        {
          template: "count",
          item: id,
          ...(color ? { color } : {}),
          count: shown,
          style,
          from_step,
          ...(enWord ? { en_word: enWord } : {}),
        },
      );
      for (let n = 1; n <= 5; n++) {
        option(numberLabels[n - 1], numberGlyph(n), (en) => {
          if (n !== shown) {
            misses++;
            pipoEl?.setAttribute("data-mood", "encouraging");
            const buttons = choices.querySelectorAll<HTMLButtonElement>(".room-answer");
            buttons[n - 1]?.classList.add("tried");
            if (misses >= 2) buttons[shown - 1]?.classList.add("hint");
            const retry = "Casi. Contemos juntos. " + ask + " Toca o di el número.";
            line = retry;
            lastSpec = { template: "retry", item: id, style };
            caption.textContent = retry;
            hooks?.onSpeakStart?.();
            speakRoom(
              retry,
              muted(),
              "room-numbers",
              () => {
                if (!stopped) hooks?.onSpeakEnd?.();
              },
              lastSpec,
            );
            return;
          }
          if (color) finish("count", en);
          else {
            if (en)
              void celebrateEnglish({ visual: numberGlyph(n), muted: muted() });
            const lead = en
              ? praisedEnglish(en)
              : praises[style] + inEnglish(numberLabels[n - 1], counts[n - 1]);
            paint(
              lead +
                " [" +
                counts[n - 1] +
                " " +
                (n === 1 ? id : nouns[id][3]) +
                ".]",
              "count",
              en,
            );
          }
        });
      }
    }
    function paint(
      intro: string,
      from_step: RoomSpeechSpec["from_step"] = "intro",
      enWord?: string,
    ) {
      present(
        intro + " ¿Qué color te gusta? Toca o di un color.",
        `room-${id}`,
        true,
        palette.map((key) => colors[key][0]),
        {
          template: "paint",
          item: id,
          ...(amount ? { count: amount } : {}),
          style,
          from_step,
          ...(enWord ? { en_word: enWord } : {}),
        },
      );
      for (const key of palette) {
        const swatch = document.createElement("span");
        swatch.className = "swatch";
        swatch.style.backgroundColor = colors[key][1];
        option(colors[key][0], swatch, (en) => {
          color = key;
          if (amount) finish("paint", en);
          else {
            if (en)
              void celebrateEnglish({ visual: colorDrop(key), muted: muted() });
            const lead = en
              ? praisedEnglish(en)
              : inEnglish(colors[key][0], key);
            count(lead + " [" + key + " " + id + ".]", "color", en);
          }
        });
      }
    }
    function favorite(animal: boolean, excluded?: string) {
      present(
        (excluded ? "¡Probemos otra! " : "") +
          (animal ? intros.animal[style] : intros.fruit[style]) +
          " Toca o di cuál te gusta.",
        animal ? undefined : "room-fruit",
        false,
        items
          .filter((value) => value !== excluded)
          .map((item) => nouns[item][1]),
        {
          template: "favorite",
          animal,
          excluded: Boolean(excluded),
          style,
        },
      );
      for (const item of items.filter((value) => value !== excluded))
        option(nouns[item][1], glyph(item), (enWord) => {
          id = item;
          if (enWord)
            void celebrateEnglish({ visual: glyph(id), muted: muted() });
          const intro = enWord
            ? praisedEnglish(enWord)
            : inEnglish(nouns[id][1], id);
          if (turn.motion === "hop") paint(intro, "item", enWord);
          else count(intro, "item", enWord);
        });
    }
    const [, name, plural] = nouns[id];
    switch (turn.kind) {
      case "animal":
        favorite(true);
        break;
      case "fruit":
        favorite(false);
        break;
      case "paint":
        if (spokenEnglish)
          void celebrateEnglish({ visual: glyph(id), muted: muted() });
        paint(
          spokenEnglish
            ? praisedEnglish(spokenEnglish)
            : spoken
              ? inEnglish(name, id)
              : intros.paint[style] + inEnglish(name, id),
          spoken ? "spoken" : "intro",
          spokenEnglish,
        );
        break;
      case "count":
        count(intros.count[style] + inEnglish(name, id), "intro");
        break;
      case "like":
        present(
          intros.like[style] + plural + "? Toca o di Sí o No.",
          undefined,
          true,
          undefined,
          { template: "like", item: id, style },
        );
        option("Sí", answerHead("yes"), (enWord) => {
          if (enWord)
            void celebrateEnglish({
              visual: answerHead("yes"),
              muted: muted(),
            });
          paint(
            (enWord ? praisedEnglish(enWord) + " " : "¡Qué rico! ") +
              inEnglish(name, id),
            "yes",
            enWord,
          );
        });
        option("No", answerHead("no"), () => favorite(false, id));
        break;
      case "wonder": {
        color = turn.color;
        const shade = colors[color][feminine.has(id) ? 3 : 2];
        present(
          intros.wonder[style] + plural + " " + shade + "? Toca o di Sí o No.",
          undefined,
          true,
          undefined,
          { template: "wonder", item: id, color, style },
        );
        option("Sí", answerHead("yes"), (enWord) => {
          if (enWord)
            void celebrateEnglish({
              visual: answerHead("yes"),
              muted: muted(),
            });
          count(
            (enWord ? praisedEnglish(enWord) + " " : "¡Qué sorpresa! ") +
              "[" +
              turn.color +
              " " +
              nouns[id][3] +
              ".]",
            "yes",
            enWord,
          );
        });
        option("No", answerHead("no"), () =>
          count(
            "¡Usemos la imaginación! [" +
              turn.color +
              " " +
              nouns[id][3] +
              ".]",
            "no",
          ),
        );
        break;
      }
    }
  });
  return {
    answer(index: number, enWord?: string) {
      handlers[index]?.(enWord);
    },
    replay() {
      if (line && !bubble.hidden) {
        hooks?.onSpeakStart?.();
        speakRoom(
          line,
          muted(),
          fallback,
          () => {
            if (!stopped) hooks?.onSpeakEnd?.();
          },
          lastSpec,
        );
      }
    },
    stop() {
      stopped = true;
      clearTimeout(timer);
      controller.abort();
      app.classList.remove("thinking");
      pipoEl?.removeAttribute("data-mood");
      bubble.hidden = true;
      silence();
    },
  };
}
