<script lang="ts">
  import { tick } from "svelte";
  import type { Attachment } from "svelte/attachments";
  import { SOUND_GROUPS, searchSounds } from "../domain/sounds.ts";
  import { PAUSE } from "../domain/types.ts";
  import { findDropTarget, tokenGestures } from "../interaction/token-gestures.ts";
  import type { DropTarget } from "../interaction/token-gestures.ts";
  import { board } from "../state/board.svelte.ts";
  import { playback } from "../state/playback.svelte.ts";
  import { project } from "../state/project.svelte.ts";
  import type { PaletteItem } from "../state/project.svelte.ts";
  import { recording } from "../state/recording.svelte.ts";
  import { sampleBank } from "../state/sample-bank.svelte.ts";
  import { session } from "../state/session.svelte.ts";

  /**
   * Klänge hinzufügen. Unter der oberen Leiste hängt in der Mitte ein kleiner Reiter mit einem Stück des Klangrads, ohne Beschriftung (nur `title` und `aria-label`).
   * Antippen öffnet den Dialog von oben: Suchfeld (gleich fokussiert), Aufnehmen und Datei laden, darunter das Rad. Vom Rad sieht
   * man nur den oberen Teil eines grossen Kreises; die Steine stehen auf drei Ringen, nach Gruppen geordnet, die Titel laufen auf
   * dem Bogen (Pause, eigene Klänge, `SOUND_GROUPS`, mit Suche alle Klänge, die Strudel kennt, unter der Gruppe, wo sie zuhause sind, höchstens `MAX_HITS`).
   * Seitwärts ziehen, Mausrad und Pfeiltasten drehen es. Klicken spielt einen Stein an.
   *
   * Zwei Wege zum Ablegen:
   * - Doppelklicken (oder Enter im Suchfeld) «kopiert» ihn: der Dialog geht zu, der Klang wartet (`session.armed`), der nächste Klick legt ihn ab. Auf einer
   *   Klangreihe über der Mitte eines Klangsteins ersetzt er ihn, sonst davor bzw. danach einfügen; auf freier Fläche entsteht dort
   *   eine neue Klangspur. Jeder andere Klick und Escape verwerfen ihn; dieser Klick bewirkt sonst nichts. Mit der Maus zeigt das
   *   Ziel sich schon beim Darüberfahren.
   * - Nach oben oder unten ziehen holt den Stein heraus (der Dialog geht zu): Ablegen wie beim Klick, Verweilen über einem
   *   Klangstein fügt zusätzlich mit Komma an.
   */

  /** Mehr Treffer machen das Rad nur lang. */
  const MAX_HITS = 80;
  /** Stein (Höhe und Mindestbreite), Abstand der Ringe und Lücken, in Pixeln. */
  const STONE = 44;
  const RING = 54;
  const RINGS = 3;
  const GAP = 6;
  const GROUP_GAP = 26;
  /** Abstand der Mitte der äusseren Steine vom oberen Rand der Radfläche (Platz für die Gruppentitel im Ring). */
  const TOP = 56;
  /** Höhe des Dialogs ab dem Rad: bis knapp unter den inneren Ring, darunter ragt das Rad über den Dialog hinaus. */
  const HEIGHT = TOP + (RINGS - 1) * RING + STONE / 2 + 14;

  let dialog = $state<HTMLDialogElement>();
  let input = $state<HTMLInputElement>();
  let fileInput = $state<HTMLInputElement>();
  let width = $state(0);
  /** Grundlinie der Gruppentitel: knapp ausserhalb der äusseren Steine. */
  const LABEL_GAP = 30;

  let query = $state("");
  /** Index des hervorgehobenen Steins in `entries` (Enter wählt ihn). */
  let active = $state(0);
  /** Drehung: Bogenlänge (Pixel am äusseren Ring) der Stelle, die oben in der Mitte steht. */
  let off = $state(0);
  /** Gerade gezogen oder mit dem Mausrad gedreht: ohne Übergang, sonst hinkt das Rad hinterher. */
  let moving = $state(false);

  interface Entry {
    item: PaletteItem;
    label: string;
    kind: "pause" | "own" | "sound";
  }
  interface Group {
    label: string;
    entries: Entry[];
  }

  const fixedGroups = SOUND_GROUPS.map(
    ([label, names]) => [label, names.filter((n) => n !== PAUSE)] as const,
  ).filter(([, names]) => names.length > 0);

  const searching = $derived(query.trim() !== "");
  /** Gross-/Kleinschreibung egal, Teilstück genügt. */
  const matches = (name: string) =>
    name.toLowerCase().includes(query.trim().toLowerCase());
  const sound = (name: string, kind: Entry["kind"] = "sound"): Entry => ({
    item: { kind: "sound", name },
    label: name,
    kind,
  });

  const groups = $derived.by((): Group[] => {
    const out: Group[] = [{ label: "Pause", entries: [sound(PAUSE, "pause")] }];
    const own = sampleBank.names.filter(matches);
    if (own.length > 0)
      out.push({ label: "Eigene Klänge", entries: own.map((n) => sound(n, "own")) });
    if (searching) {
      // Treffer unter der Gruppe, wo sie zuhause sind
      for (const [label, names] of searchSounds(query, MAX_HITS))
        out.push({ label, entries: names.map((n) => sound(n)) });
    } else
      for (const [label, names] of fixedGroups)
        out.push({ label, entries: names.map((n) => sound(n)) });
    return out;
  });
  const entries = $derived(groups.flatMap((g) => g.entries));
  /** Nur die Pause: die Suche fand nichts. */
  const nothing = $derived(searching && entries.length === 1);

  /** Radius des äusseren Rings: gross, damit nur ein flacher Bogen sichtbar ist. */
  const R = $derived(Math.max(620, Math.min(1400, width * 0.85)));
  const ringR = (k: number) => R - k * RING;
  /** Lange Namen (VCSL, Drum Machines) machen den Stein breiter. */
  const stoneWidth = (e: Entry) =>
    e.kind === "pause" ? STONE : Math.max(STONE, Math.ceil(e.label.length * 6.4 + 14));

  /**
   * Lage auf dem Rad, wie Text in drei Zeilen: jeder Ring ist eine Zeile, die Steine folgen dicht aufeinander, jeder so breit
   * wie er ist. Alle Zeilen einer Gruppe beginnen an derselben Speiche (linke Achse), dort beginnt auch ihr Titel. Die Steine
   * verteilen sich der Reihe nach so auf die Zeilen, dass sie etwa gleich lang werden (gemessen im Winkel: innen braucht
   * dieselbe Breite mehr davon). Die nächste Gruppe beginnt nach der längsten Zeile. Alle Lagen als Bogenlänge am äusseren Ring
   * (Winkel mal `R`): `at` ist die Mitte eines Steins, bei den Titeln die Achse.
   */
  const layout = $derived.by(() => {
    const spots: { at: number; ring: number; w: number }[] = [];
    const labels: { at: number; label: string }[] = [];
    /** Bogenlänge am äusseren Ring, die ein Stein auf Ring `k` samt Lücke belegt. */
    const span = (e: Entry, k: number) => ((stoneWidth(e) + GAP) * R) / ringR(k);
    let s = 0;
    for (const g of groups) {
      labels.push({ at: s, label: g.label });
      const rows = Math.min(RINGS, g.entries.length);
      // Ziel je Zeile, grob mit dem mittleren Ring gerechnet
      const target = g.entries.reduce((sum, e) => sum + span(e, 1), 0) / rows;
      const ends = Array<number>(rows).fill(s);
      let k = 0;
      g.entries.forEach((e, i) => {
        const left = g.entries.length - i;
        // Nächste Zeile, wenn der Stein mehr als zur Hälfte über das Ziel ragte (wie ein Zeilenumbruch),
        // aber nur solange für jede übrige Zeile noch ein Stein bleibt
        const used = ends[k] - s;
        if (k < rows - 1 && used > 0 && used + span(e, k) / 2 > target && left >= rows - k - 1) k++;
        else if (k < rows - 1 && left === rows - k - 1) k++;
        const w = span(e, k);
        spots.push({ at: ends[k] + (w - (GAP * R) / ringR(k)) / 2, ring: k, w: stoneWidth(e) });
        ends[k] += w;
      });
      s = Math.max(...ends) + GROUP_GAP;
    }
    return { spots, labels, total: s - GROUP_GAP };
  });

  /** Halbe sichtbare Bogenlänge: bis zum Rand des Fensters (das Rad ragt unten über den Dialog hinaus). */
  const half = $derived(Math.asin(Math.min(1, width / 2 / R)) * R);
  /** Punkt auf dem Rad im Raum eines Steins: Radius `rho`, Winkel `phi` zur Speiche des Steins, Radmitte bei (0, r). */
  const pt = (r: number, rho: number, phi: number) =>
    `${(rho * Math.sin(phi)).toFixed(2)} ${(r - rho * Math.cos(phi)).toFixed(2)}`;

  /**
   * Umriss eines gebogenen Steins: Ringstück zwischen `ri` und `ro`, auf Radius `r` gemessen `w` breit (so belegt er auf seiner
   * Mittellinie genau seinen Platz im Layout). Aussen- und Innenkante sind Bögen um die Radmitte, die Seiten Speichen, die Ecken
   * mit Radius `c` gerundet.
   */
  function sector(r: number, w: number, ri: number, ro: number, c = 8): string {
    const a = w / 2 / r;
    const p = (rho: number, phi: number) => pt(r, rho, phi);
    return [
      `M ${p(ro, -a + c / ro)}`,
      `A ${ro} ${ro} 0 0 1 ${p(ro, a - c / ro)}`,
      `Q ${p(ro, a)} ${p(ro - c, a)}`,
      `L ${p(ri + c, a)}`,
      `Q ${p(ri, a)} ${p(ri, a - c / ri)}`,
      `A ${ri} ${ri} 0 0 0 ${p(ri, -a + c / ri)}`,
      `Q ${p(ri, -a)} ${p(ri + c, -a)}`,
      `L ${p(ro - c, -a)}`,
      `Q ${p(ro, -a)} ${p(ro, -a + c / ro)}`,
      "Z",
    ].join(" ");
  }

  /** Grundlinie der Schrift eines gebogenen Steins: Bogen auf Radius `rt`, doppelt so lang wie der Stein (Platz für die Mitte). */
  function textArc(r: number, w: number, rt: number): string {
    const a = w / r;
    return `M ${pt(r, rt, -a)} A ${rt} ${rt} 0 0 1 ${pt(r, rt, a)}`;
  }

  /** Erlaubte Drehung: Anfang und Ende des Rads bleiben nahe am Rand. Passt alles hinein, steht es in der Mitte. */
  const range = $derived.by(() => {
    const lo = half - STONE;
    const hi = layout.total - half + STONE;
    return hi < lo ? { lo: layout.total / 2, hi: layout.total / 2 } : { lo, hi };
  });
  const clampOff = (v: number) => Math.max(range.lo, Math.min(range.hi, v));

  // Wird das Rad kürzer (Suche) oder schmaler, bleibt die Drehung im erlaubten Bereich
  $effect(() => {
    const v = clampOff(off);
    if (v !== off) off = v;
  });

  /** Erster Klang nach der Pause: mit Suche der beste Treffer. */
  const firstSound = () => (entries.length > 1 ? 1 : 0);

  /** Hervorgehobenen Stein in den sichtbaren Bogen drehen. */
  function reveal() {
    const at = layout.spots[active]?.at;
    if (at === undefined) return;
    const room = Math.max(0, half - STONE);
    if (at > off + room) off = clampOff(at - room);
    else if (at < off - room) off = clampOff(at + room);
  }

  function onQuery() {
    active = firstSound();
    off = range.lo;
    reveal();
  }

  $effect(() => {
    if (!dialog) return;
    if (session.wheel && !dialog.open) {
      query = "";
      active = firstSound();
      off = range.lo;
      dialog.showModal();
      input?.focus();
    } else if (!session.wheel && dialog.open) dialog.close();
  });

  function open() {
    session.armed = null;
    session.wheel = true;
  }
  const close = () => (session.wheel = false);

  function pickItem(item: PaletteItem) {
    session.wheel = false;
    session.armed = item;
  }
  function pick(i: number) {
    const e = entries[i];
    if (e) pickItem(e.item);
  }

  function onKeydown(e: KeyboardEvent) {
    const step =
      e.key === "ArrowRight" || e.key === "ArrowDown"
        ? 1
        : e.key === "ArrowLeft" || e.key === "ArrowUp"
          ? -1
          : 0;
    if (step) {
      e.preventDefault();
      active = Math.max(0, Math.min(entries.length - 1, active + step));
      reveal();
    } else if (e.key === "Enter" && entries[active]) {
      e.preventDefault();
      pick(active);
    }
  }

  /**
   * Zeiger auf dem Rad: seitwärts ziehen dreht es, das Mausrad ebenfalls (waagrecht oder senkrecht). Geht die erste Bewegung
   * eher nach oben oder unten, gibt das Rad auf: auf einem Stein zieht ihn dann `tokenGestures` heraus (`stoneGestures`).
   * Antippen und langes Drücken eines Steins erledigt ebenfalls `tokenGestures`.
   */
  const spin: Attachment<HTMLElement> = (el) => {
    let start: { x: number; y: number; off: number; id: number } | null = null;
    let turning = false;
    let idle: ReturnType<typeof setTimeout> | undefined;

    const onDown = (e: PointerEvent) => {
      if (start || e.button !== 0) return;
      const stone = (e.target as Element).closest<HTMLElement>("[data-i]");
      if (stone) active = Number(stone.dataset.i);
      start = { x: e.clientX, y: e.clientY, off, id: e.pointerId };
      turning = false;
    };
    const onMove = (e: PointerEvent) => {
      if (!start || e.pointerId !== start.id) return;
      const dx = e.clientX - start.x;
      const dy = e.clientY - start.y;
      if (!turning) {
        // Gleiche Schwelle und Richtung wie `tokenGestures`, damit nie beide ziehen
        if (Math.hypot(dx, dy) < 8) return;
        if (Math.abs(dy) > Math.abs(dx)) return void (start = null);
        turning = true;
        moving = true;
      }
      off = clampOff(start.off - dx);
    };
    const onEnd = (e: PointerEvent) => {
      if (!start || e.pointerId !== start.id) return;
      start = null;
      moving = false;
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
      moving = true;
      off = clampOff(off + d);
      clearTimeout(idle);
      idle = setTimeout(() => (moving = false), 120);
    };
    el.addEventListener("pointerdown", onDown);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onEnd);
    window.addEventListener("pointercancel", onEnd);
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      clearTimeout(idle);
      el.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onEnd);
      window.removeEventListener("pointercancel", onEnd);
      el.removeEventListener("wheel", onWheel);
    };
  };

  /**
   * Breite der Radfläche. Geschlossen misst der Dialog 0: dann bleibt die letzte Breite, sonst verschwänden beim Herausziehen
   * die Steine (und mit ihnen die laufende Geste), weil das Rad plötzlich schmaler wäre.
   */
  const measure: Attachment<HTMLElement> = (el) => {
    const ro = new ResizeObserver(() => {
      if (el.clientWidth > 0) width = el.clientWidth;
    });
    ro.observe(el);
    return () => ro.disconnect();
  };

  /** Steine und Titel nahe am sichtbaren Bogen (die übrigen gibt es gar nicht im DOM). */
  const near = (at: number, extra = 0) => Math.abs(at - off) < half + 140 + extra;

  // ---- Eigene Klänge ----

  /** Neuer eigener Klang: Suche leeren und ihn hervorheben. */
  async function added(name: string | null) {
    if (!name) return;
    query = "";
    await tick();
    const i = entries.findIndex((e) => e.kind === "own" && e.label === name);
    if (i >= 0) {
      active = i;
      reveal();
    }
  }
  async function onFile(e: Event) {
    const el = e.currentTarget as HTMLInputElement;
    const file = el.files?.[0];
    el.value = "";
    if (file) await added(await recording.load(file));
  }

  // ---- Ablegen mit dem nächsten Klick ----

  const isPause = (item: PaletteItem) => item.kind === "sound" && item.name === PAUSE;

  /** Ablegen nur in Klangreihen (nie Noten, nie Effekte), die Pause nicht in den Klang einer Notenspur. */
  const fits = (drop: DropTarget | null, item: PaletteItem): drop is DropTarget => {
    const lane = drop && project.lane(drop.laneId);
    return !!lane && lane.content === "sounds" && !(lane.effect && isPause(item));
  };

  function place(item: PaletteItem, x: number, y: number) {
    session.armed = null;
    // Ein Klick fügt nie mit Komma an (`findDropTarget` liefert kein `stack`)
    drop(item, findDropTarget(x, y, true), { x, y });
  }

  /** Ziel beim Ziehen bzw. Klicken: in die Reihe, sonst auf freier Fläche eine neue Klangspur. */
  function drop(item: PaletteItem, target: DropTarget | null, at: { x: number; y: number }) {
    if (!fits(target, item)) {
      // Board.svelte prüft, ob dort freie Fläche ist; sonst passiert nichts
      board.landed = { ...at, item, type: "sound" };
      return;
    }
    if (target.mode === "stack") project.stackItem(target.laneId, target.index, item);
    else if (target.mode === "replace") project.replaceWithItem(target.laneId, target.index, item);
    else project.insertItem(target.laneId, target.index, item);
  }

  /** Zweiter Klick auf denselben Stein innerhalb dieser Zeit: Doppelklick. */
  const DOUBLE_MS = 300;
  /** Letzter Klick auf einen Stein (für den Doppelklick). */
  let lastTap: { name: string; at: number } | null = null;

  /**
   * Stein im Rad: Klicken spielt ihn sofort an (die Pause nicht). Doppelklicken «kopiert» ihn: der Dialog geht zu, der nächste
   * Klick legt ihn ab. Den Doppelklick erkennt der Stein selbst, damit der erste Klick nicht auf einen zweiten warten muss
   * (`immediateTap`). Nach oben oder unten ziehen holt ihn heraus: der Dialog geht zu, und er lässt sich wie früher aus der
   * Palette ablegen (auch Verweilen fügt mit Komma an).
   */
  function stoneGestures(e: Entry) {
    const item = e.item;
    const pause = e.kind === "pause";
    const tap = () => {
      const now = performance.now();
      const twice = lastTap?.name === item.name && now - lastTap.at < DOUBLE_MS;
      lastTap = twice ? null : { name: item.name, at: now };
      if (twice) pickItem(item);
      else if (!pause) void playback.preview(item.name);
    };
    return tokenGestures(() => ({
      onTap: tap,
      onDoubleTap: tap,
      immediateTap: true,
      replaces: true,
      stacks: !pause,
      canDrag: (dx, dy) => Math.abs(dy) > Math.abs(dx),
      canDragAnyPointer: true,
      onDragMove: (target) => {
        session.dropHint = fits(target, item) ? target : null;
        board.aim = null;
      },
      onDragAt: (x, y) => {
        // Erst ohne Dialog findet das Ziehen die Spuren darunter
        session.wheel = false;
        board.aim = session.dropHint ? null : { x, y };
      },
      onDrop: (target, at) => {
        board.aim = null;
        drop(item, target, at);
      },
    }));
  }

  /** Der Klick, der ablegt, soll sonst nichts auslösen (Steinmenü, Knöpfe). */
  function swallowClick() {
    const stop = (e: Event) => {
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener("click", stop, { capture: true, once: true });
    setTimeout(() => window.removeEventListener("click", stop, { capture: true }), 600);
  }

  $effect(() => {
    const item = session.armed;
    if (!item) return;
    const mine = (e: Event) => !!(e.target as Element | null)?.closest?.(".armed");
    const onDown = (e: PointerEvent) => {
      if (mine(e) || !e.isPrimary) return;
      e.preventDefault();
      e.stopPropagation();
      swallowClick();
      if (e.button === 0) place(item, e.clientX, e.clientY);
      else session.armed = null;
    };
    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      const drop = findDropTarget(e.clientX, e.clientY, true);
      session.dropHint = fits(drop, item) ? drop : null;
      board.aim = session.dropHint || mine(e) ? null : { x: e.clientX, y: e.clientY };
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") session.armed = null;
    };
    window.addEventListener("pointerdown", onDown, { capture: true });
    window.addEventListener("pointermove", onMove);
    window.addEventListener("keydown", onKey);
    document.body.classList.add("sound-armed");
    return () => {
      window.removeEventListener("pointerdown", onDown, { capture: true });
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("keydown", onKey);
      document.body.classList.remove("sound-armed");
      session.dropHint = null;
      board.aim = null;
    };
  });
</script>

{#if session.armed}
  <div class="armed" role="status">
    <span class="mini" class:pause={isPause(session.armed)}>{session.armed.name}</span>
    <span class="hint">Tippe auf eine Klangreihe oder freie Fläche</span>
    <button class="cancel" onclick={() => (session.armed = null)}>Abbrechen</button>
  </div>
{:else if session.view === "ui"}
  <!-- Reiter unter der oberen Leiste: ein Stück vom Rad, Bogen mit ein paar Steinen -->
  <button
    class="teaser"
    onclick={open}
    aria-haspopup="dialog"
    aria-label="Klang hinzufügen"
    title="Klang hinzufügen"
  >
    <svg viewBox="44 4 112 30" aria-hidden="true">
      <circle class="arc" cx="100" cy="160" r="150" />
      {#each [-2, -1, 0, 1, 2] as k (k)}
        <rect
          class="peek"
          x="95"
          y="13"
          width="10"
          height="10"
          rx="2.5"
          transform="rotate({k * 9} 100 160)"
        />
      {/each}
    </svg>
  </button>
{/if}

<dialog
  bind:this={dialog}
  aria-labelledby="wheel-title"
  onclose={close}
  onclick={(e) => {
    if (e.target === dialog) close();
  }}
>
  <div class="box">
    <div class="top">
      <h2 id="wheel-title">Klang hinzufügen</h2>
      <div class="own">
        {#if recording.active}
          <button class="tool rec on" onclick={() => recording.toggle()}>
            ■ {recording.seconds.toFixed(1)} s
          </button>
        {:else}
          <button class="tool" onclick={async () => added(await recording.toggle())} title="Aufnehmen, bis 3 Sekunden">
            <span class="rec-dot" aria-hidden="true">●</span> Aufnehmen
          </button>
          <button class="tool" onclick={() => fileInput?.click()} title="Audiodatei laden">
            <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 11V3M4.5 6.5 8 3l3.5 3.5M3 13h10" /></svg>
            Datei
          </button>
        {/if}
        <input bind:this={fileInput} type="file" accept="audio/*" hidden onchange={onFile} />
      </div>
      <button class="close" aria-label="Schliessen" onclick={close}>
        <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" /></svg>
      </button>
    </div>
    <input
      bind:this={input}
      class="search"
      type="search"
      placeholder="Suchen: bd, piano, gm_ …"
      aria-label="Klang suchen"
      aria-controls="wheel-list"
      aria-activedescendant={entries[active] ? `wheel-${active}` : undefined}
      spellcheck="false"
      autocomplete="off"
      autocapitalize="off"
      bind:value={query}
      oninput={onQuery}
      onkeydown={onKeydown}
    />
    {#if recording.message}
      <p class="message" role="alert">{recording.message}</p>
    {/if}
    <div
      class="wheel"
      id="wheel-list"
      role="listbox"
      aria-label="Klänge"
      style:height="{HEIGHT}px"
      {@attach measure}
      {@attach spin}
    >
      <div
        class="disc"
        class:moving
        style:left="{width / 2}px"
        style:top="{TOP + R}px"
        style:transform="rotate({-off / R}rad)"
      >
        <div class="rim" style:--r="{R + 46}px" style:--inner="{R - (RINGS - 1) * RING - 32}px"></div>
        <!-- Titel auf dem Bogen: je ein Stück Kreis ab der Spalte, wo die Gruppe beginnt -->
        {#each layout.labels as l, li (l.label)}
          {#if near(l.at, 200)}
            {@const rl = R + LABEL_GAP}
            <svg class="label" width="1" height="1" aria-hidden="true" style:transform="rotate({l.at / R}rad)">
              <path
                id="wheel-arc-{li}"
                d="M 0 {-rl} A {rl} {rl} 0 0 1 {rl * Math.sin(1)} {-rl * Math.cos(1)}"
              />
              <text><textPath href="#wheel-arc-{li}">{l.label}</textPath></text>
            </svg>
          {/if}
        {/each}
        {#each entries as e, i (e.kind + e.label)}
          {@const spot = layout.spots[i]}
          {#if spot && near(spot.at)}
            {@const r = ringR(spot.ring)}
            {@const size = e.kind === "pause" ? 16 : e.label.length > 7 ? 10 : e.label.length > 4 ? 11 : 12}
            <!-- Die Lage sitzt am Rahmen: so trägt der Geist beim Herausziehen keine Drehung mit -->
            <div
              class="slot"
              style:transform="rotate({spot.at / R}rad) translateY({-r}px) translate(-50%, -50%)"
            >
              <div
                id={`wheel-${i}`}
                class="stone {e.kind}"
                class:active={i === active}
                role="option"
                aria-selected={i === active}
                aria-label={e.kind === "pause" ? "Pause" : `Klang ${e.label}`}
                data-i={i}
                style:width="{spot.w}px"
                {@attach stoneGestures(e)}
              >
                <!-- Im Rad gebogen: ein Stück Ring um die Radmitte (lokal bei 0, r unter der Mitte des Steins) -->
                <svg class="bent" aria-hidden="true">
                  <g transform="translate({spot.w / 2} {STONE / 2})">
                    <path class="base" d={sector(r, spot.w, r - STONE / 2, r + STONE / 2)} />
                    <path class="face" d={sector(r, spot.w, r - STONE / 2 + 3, r + STONE / 2)} />
                    <path class="line" d={sector(r, spot.w, r - STONE / 2, r + STONE / 2)} />
                    <path id="wheel-t-{i}" class="guide" d={textArc(r, spot.w, r - size * 0.35 + 1.5)} />
                    <text font-size={size}>
                      <textPath href="#wheel-t-{i}" startOffset="50%" text-anchor="middle">{e.label}</textPath>
                    </text>
                  </g>
                </svg>
                <!-- Herausgezogen (Geist) wieder gerade -->
                <span class="flat" style:font-size="{size}px">{e.label}</span>
              </div>
            </div>
          {/if}
        {/each}
      </div>
      {#if nothing}
        <p class="empty">Kein Klang gefunden</p>
      {/if}
    </div>
  </div>
</dialog>

<style>
  /* ---- Teaser: Reiter unter der oberen Leiste, ein Stück vom Rad ---- */
  .teaser {
    position: fixed;
    left: 50%;
    top: calc(var(--bar-h) + env(safe-area-inset-top, 0px));
    /* Unter der Leiste: aufgeklappte Einstellungen decken ihn zu */
    z-index: 15;
    transform: translateX(-50%);
    width: 112px;
    height: 32px;
    padding: 0;
    border: 1.5px solid var(--line);
    border-top: none;
    border-radius: 0 0 16px 16px;
    background: var(--panel);
    box-shadow: 0 6px 14px rgba(0, 0, 0, 0.25);
    overflow: hidden;
    transition: height 160ms ease;
  }
  /* Der Reiter wächst nach unten, das Rad bleibt oben stehen */
  .teaser:hover {
    height: 36px;
  }
  .teaser svg {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 32px;
  }
  .arc {
    fill: none;
    stroke: var(--line);
    stroke-width: 1.5;
  }
  .peek {
    fill: var(--wood);
    stroke: var(--wood-edge);
    stroke-width: 1;
  }

  /* ---- Gewählter Klang wartet auf seinen Platz ---- */
  .armed {
    position: fixed;
    left: 50%;
    top: calc(var(--bar-h) + env(safe-area-inset-top, 0px) + 8px);
    z-index: 15;
    transform: translateX(-50%);
    max-width: calc(100% - 24px);
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 6px 6px 6px 8px;
    border-radius: 12px;
    background: var(--panel);
    border: 1.5px solid var(--blue);
    box-shadow: 0 6px 18px rgba(0, 0, 0, 0.3);
    font-size: 13px;
  }
  .mini {
    flex: none;
    min-width: 30px;
    height: 30px;
    padding: 0 6px;
    display: grid;
    place-items: center;
    border-radius: 6px;
    background: var(--wood);
    color: var(--wood-ink);
    box-shadow: inset 0 -2px 0 var(--wood-edge);
    font-size: 11px;
    font-weight: 700;
  }
  .mini.pause {
    background: transparent;
    box-shadow: none;
    border: 1.5px dashed var(--line);
    color: var(--mute);
  }
  .hint {
    color: var(--mute);
    min-width: 0;
  }
  .cancel {
    flex: none;
    padding: 5px 10px;
    font-size: 13px;
  }
  :global(body.sound-armed),
  :global(body.sound-armed *) {
    cursor: copy !important;
  }
  :global(body.sound-armed .armed),
  :global(body.sound-armed .armed *) {
    cursor: default !important;
  }

  /* ---- Dialog ---- */
  /* Von oben herab, wo der Reiter hängt; unten schneidet der Rand das Rad ab */
  dialog {
    width: 100%;
    max-width: 100%;
    margin: 0 0 auto;
    padding: 0;
    padding-top: env(safe-area-inset-top, 0px);
    border: none;
    border-radius: 0 0 18px 18px;
    background: var(--panel);
    color: var(--ink);
    overflow: visible;
  }
  dialog[open] {
    animation: drop 220ms ease-out;
  }
  @keyframes drop {
    from {
      transform: translateY(-40%);
      opacity: 0;
    }
  }
  dialog::backdrop {
    background: rgba(0, 0, 0, 0.45);
  }
  .box {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 12px max(14px, env(safe-area-inset-right, 0px)) 0 max(14px, env(safe-area-inset-left, 0px));
  }
  .top {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  h2 {
    font-size: 18px;
    margin: 0;
    margin-right: auto;
  }
  .own {
    display: flex;
    gap: 4px;
  }
  .tool {
    display: flex;
    align-items: center;
    gap: 5px;
    padding: 5px 9px;
    font-size: 13px;
    border-color: var(--line);
    color: var(--mute);
  }
  .tool:hover {
    color: var(--ink);
  }
  .tool svg {
    width: 13px;
    height: 13px;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.8;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .rec-dot {
    color: var(--red);
    font-size: 11px;
  }
  .rec.on {
    background: var(--red);
    border-color: var(--red);
    color: #fff;
    font-variant-numeric: tabular-nums;
  }
  .close {
    width: 36px;
    height: 36px;
    padding: 0;
    display: grid;
    place-items: center;
    border: none;
    color: var(--mute);
  }
  .close:hover {
    color: var(--ink);
  }
  .close svg {
    width: 16px;
    height: 16px;
    stroke: currentColor;
    stroke-width: 1.8;
    stroke-linecap: round;
  }
  .search {
    width: min(100%, 520px);
    align-self: center;
    padding: 8px 10px;
    border: 1.5px solid var(--line);
    border-radius: 8px;
    background: var(--bg);
    color: var(--ink);
    /* 16px verhindert das automatische Zoomen auf iOS */
    font:
      16px ui-monospace,
      SFMono-Regular,
      Menlo,
      Consolas,
      monospace;
  }
  .search:focus {
    outline: none;
    border-color: var(--blue);
  }
  .message {
    margin: 0;
    color: var(--red);
    font-size: 13px;
  }

  /* ---- Rad: nur sein oberer Teil ist sichtbar ---- */
  .wheel {
    position: relative;
    margin: 0 calc(-1 * max(14px, env(safe-area-inset-left, 0px))) 0
      calc(-1 * max(14px, env(safe-area-inset-right, 0px)));
    /* Das Rad ragt unten über den Dialog hinaus */
    touch-action: none;
    user-select: none;
    -webkit-user-select: none;
    -webkit-touch-callout: none;
    cursor: grab;
  }
  .disc {
    position: absolute;
    width: 0;
    height: 0;
    transition: transform 220ms ease-out;
  }
  .disc.moving {
    transition: none;
  }
  .disc > * {
    position: absolute;
    left: 0;
    top: 0;
    transform-origin: 0 0;
  }
  /* Scheibe mit Rand und feinen Kerben, sie dreht mit */
  /* Ring mit Rand und feinen Kerben, er dreht mit; innen offen (Maske), Titel stehen im Ring über den Steinen */
  .rim {
    left: calc(-1 * var(--r));
    top: calc(-1 * var(--r));
    width: calc(2 * var(--r));
    height: calc(2 * var(--r));
    border-radius: 50%;
    /* Ausserhalb des Dialogs schliesst ein Klick ihn (Hintergrund), auch im offenen Innern */
    pointer-events: none;
    background:
      radial-gradient(
        circle closest-side,
        transparent calc(var(--inner) + 1.5px),
        var(--line) calc(var(--inner) + 1.5px) calc(var(--inner) + 3px),
        transparent calc(var(--inner) + 3px)
      ),
      repeating-conic-gradient(
        from 0deg,
        color-mix(in srgb, var(--ink) 9%, transparent) 0 0.12deg,
        transparent 0.12deg 1.5deg
      ),
      var(--palette);
    mask: radial-gradient(circle closest-side, transparent var(--inner), #000 calc(var(--inner) + 1.5px));
    box-shadow:
      0 0 0 1.5px var(--line),
      0 8px 28px rgba(0, 0, 0, 0.45);
  }
  .label {
    overflow: visible;
    pointer-events: none;
  }
  .label path {
    fill: none;
  }
  .label text {
    fill: var(--mute);
    font-size: 11px;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.05em;
  }
  .stone:global(.dragging) {
    opacity: 0.35;
  }
  /* Der Stein selbst ist nur die Fläche zum Tippen und Ziehen; zu sehen ist im Rad die gebogene Form (SVG) */
  .stone {
    position: relative;
    height: 44px;
    cursor: pointer;
  }
  .bent {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    overflow: visible;
    pointer-events: none;
  }
  .base {
    fill: var(--wood-edge);
  }
  .face {
    fill: var(--wood);
  }
  .line,
  .guide {
    fill: none;
  }
  .bent text {
    fill: var(--wood-ink);
    font-weight: 700;
  }
  /* Eigene Klänge: Holz mit rotem Rand, damit man sie findet */
  .own .line {
    stroke: var(--red);
    stroke-width: 2;
  }
  .pause .base,
  .pause .face {
    fill: transparent;
  }
  .pause .line {
    stroke: var(--ink);
    stroke-width: 1.5;
    stroke-dasharray: 4 3;
  }
  .pause .bent text {
    fill: var(--ink);
    font-weight: 500;
  }
  .stone.active .line {
    stroke: var(--blue);
    stroke-width: 2.5;
    stroke-dasharray: none;
  }
  /* Gerade Fassung, nur im Geist beim Herausziehen */
  .flat {
    display: none;
  }
  /* Sonst gewänne `position: relative` von `.stone` gegen den globalen `.ghost` und der Geist läge unten im Seitenfluss */
  .stone:global(.ghost) {
    position: fixed;
  }
  .stone:global(.ghost) .bent {
    display: none;
  }
  .stone:global(.ghost) .flat {
    display: flex;
    align-items: center;
    justify-content: center;
    height: 100%;
    padding: 0 4px;
    border-radius: 8px;
    font-weight: 700;
    white-space: nowrap;
    background: var(--wood);
    color: var(--wood-ink);
    box-shadow: inset 0 -3px 0 var(--wood-edge);
  }
  .stone.own:global(.ghost) .flat {
    outline: 2px solid var(--red);
    outline-offset: -2px;
  }
  .stone.pause:global(.ghost) .flat {
    background: var(--panel);
    box-shadow: none;
    border: 1.5px dashed var(--ink);
    color: var(--ink);
    font-weight: 500;
  }
  .empty {
    position: absolute;
    left: 50%;
    top: 100px;
    transform: translateX(-50%);
    margin: 0;
    color: var(--mute);
    font-size: 13px;
    pointer-events: none;
  }
</style>
