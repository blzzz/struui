# Architektur

Stand: Überführung des Chat-Prototyps in eine Codebasis. Dieses Dokument trennt, was schon
entschieden ist, von dem, was bewusst offen bleibt.

## 1. Idee

Eine Spur ist eine **flache Liste von Steinen**, genau wie der Mini-Notation-Text, der daraus entsteht.
Fehler sind erlaubt (Klammern können fehlen) und werden gemeldet, statt verhindert zu werden.
Die Oberfläche kommt zuerst; die Kamera soll später dieselbe Datenstruktur füllen.

## 2. Schichten

```
domain/   reine Logik: Token, parse, codegen, edit, board (Raster)     (kein DOM, kein Svelte, kein Audio)
syntax/   Abgleich mit Strudels Grammatik: validate (Grammatik), analyze (eigener Parser + Grammatik),
          Code zu Steinen: from-text (Mini-Notation), from-code (Zeile einer Spur), from-program (ganzer Code, acorn)
audio/    StrudelEngine (einzige Klang-Engine), EngineHost, Recorder, WAV
state/    Svelte-5-Zustand: project, session, playback, sample-bank, board (Lage der Spuren)
interaction/  Gesten als Attachments: tokenGestures (Tippen, Doppeltippen, Ziehen), knob (Drehen), boardDrag (Spur verschieben, verbreitern)
ui/       Komponenten
```

Abhängigkeiten zeigen nur nach unten: `ui` → `state` → `audio`/`syntax` → `domain`. `audio` kennt den Zustand nicht,
sondern bekommt einen `EngineHost` (Programm, Callbacks für Hervorhebung und Status).

### Datenfluss

`project.tracks` (Token-Listen) → `codegen` (Strudel-Code **und** die Position jedes Klangnamens im Code) →
`StrudelEngine` (`evaluate`). Parallel liefert `parse` Baum, Fehler und Gruppentiefe für die Darstellung.

**Prüfung der Spuren (`syntax/analyze.ts`):** Der eigene Parser (`domain/parse.ts`) liefert Baum, Gruppentiefe und die genaue
Fehlerstelle. Findet er nichts, fragt `validateMini` Strudels eigene Grammatik (`@strudel/mini/krill-parser.js`, nur die
Grammatik, rund 115 kB ohne Strudel-Kern). `@strudel/mini` steht deshalb als eigene Abhängigkeit in `package.json`, in derselben
Version, die `@strudel/repl` verlangt (sonst findet strenge Paketverwaltung wie pnpm den Tiefenimport nicht). Beim Aktualisieren
von `@strudel/repl` die Version von `@strudel/mini` mitziehen. Lehnt sie die Spur trotzdem ab, wird der Stein an der gemeldeten Stelle rot.
`npm run test:strudel` vergleicht beide an 5000 Zufallsspuren.

**Aufleuchten:** Strudel meldet pro Ereignis die Zeichenposition im Code (`hap.context.locations`). Weil der Code
von `codegen` stammt, kennen wir die Position jedes Klangnamens und finden so den Stein.

**Vorladen:** Wird ein Klangstein einer Klangspur sichtbar (`onceVisible`, ein gemeinsamer `IntersectionObserver`),
lädt `StrudelEngine.preload` sein Sample über superdoughs `getSampleBuffer` in Strudels eigenen Puffer-Cache, danach die
übrigen Varianten (`bd:1`, `bd:2` …). Sichtbare Steine gehen vor, höchstens 4 Downloads gleichzeitig. Strudel selbst wird
dafür ohne Ladeanzeige geladen. Synths, Soundfonts (`gm_…`) und eigene Aufnahmen werden nicht vorgeladen.

## 3. Bereits entschieden (aus dem Prototyp)

- **Token-Modell:** `sound`, `open`, `close`. Klammern sind eigene Steine, Modifier hängen wie im Code
  an der schliessenden Klammer. Beim Einfügen kommen Klammern immer als Paar.
- **Drei Ebenen pro Stein:** oben Zufall (rot), Mitte Klang, unten Wiederholung (blau `*`, grün `!`, orange `@`).
  Tippen auf die untere Ebene schaltet aus → `*` → `!` → `@` → aus.
  Die obere Ebene (Zufall) ist pro Spur zuschaltbar: Würfel links vom Notationseditor der Spur (`session.random`, flüchtig,
  Standard aus). Aus: keine Zufallsknöpfe, Steine mit Zufall tragen einen roten Punkt, nicht änderbar. Die Position bestimmt die Bedeutung. Fehlende Steine bedeuten Standardwerte.
- **Drei Klammerarten:** `[ ]` Gruppe, `< >` Wechsel, `{ }` Polymeter (eigene Farbe `--br3`). Unter `}` liegt statt Zufall und
  Wiederholung nur der **Modulowert** (`{a b c}%4`, Drehknopf 1–8, aus = so viele Schritte wie Elemente). Zufall und Wiederholung
  einer Klammer bleiben gespeichert, wenn sie zu `{` wechselt, und kommen beim Weiterschalten zurück. Kommas zwischen Folgen (`{a b, c d e}`) gibt es nicht als Stein, nur Stapel einzelner Klänge (siehe unten).
- **Zahlen über Drehung** mit Raststufen (`scales.ts`). `*` kennt Brüche und ersetzt damit `/`. Langes Drücken auf einen
  eingeschalteten Knopf öffnet ein Feld für eine beliebige Zahl (`parseModValue`: `?` zwischen 0 und 1, `!` ganzzahlig,
  sonst grösser 0, höchstens drei Nachkommastellen); Drehen rastet danach wieder auf die Stufen.
  Der Zufallswert ist die **Ausfallchance** (wie `?0.3` in Strudel).
- **Pause ist ein Klang** (`~`), kein Operator. Leere Felder in einem Raster gibt es nicht mehr. Sie trägt nur das Gewicht
  (`~@2`, `repeatOps`), keinen Zufall und kein `*`/`!`; `~*2` oder `~?` aus Text bleiben rohe Steine.
- **Gestik:** Tippen auf einen Stein öffnet sofort ein kleines Menü darüber: Entfernen, Verdoppeln (`duplicateAt`, die Kopie
  steht dahinter, im Stapel bleibt sie im Stapel) und Auswählen (Icons). Nach «Auswählen» ist die Reihe im Auswahlmodus
  (`session.selection`): der Startstein ist blau umrandet, Antippen eines Steins (vorwärts oder rückwärts) setzt das Ende,
  der Bereich ist gestrichelt umrandet. Angeschnittene Klammerpaare und Stapel kommen ganz hinein (`wrapSpan` in
  `domain/edit.ts`), so bleibt die Reihe ausgeglichen. Über der Reihe steht eine Leiste: Umschliessen mit `[ ]`, `< >`
  oder `{ }` (`wrapRange`), Entfernen (`removeRange`), Verdoppeln (`duplicateRange`, die Kopie folgt direkt) und «Fertig».
  Eine Operation beendet die Auswahl, ebenso Tippen ausserhalb der Reihe oder Escape.
  Bei Klammern stehen die drei Klammerarten darunter (wie −/+ bei Klängen); Entfernen löst das Paar auf, Verdoppeln nimmt es samt Inhalt.
  Noten- und Wertsteine zeigen dasselbe Menü über dem Eingabefeld (−/+ bleiben darunter); eine Wahl schliesst das Feld.
  Klammerpaare gibt es deshalb nicht mehr in den Paletten; eine leere Reihe braucht zuerst einen Stein. **Ersetzen geht nur über das Klangrad:** Ein dort gewählter (oder herausgezogener) Klang, auf die mittlere Hälfte
  eines Klang- oder rohen Steins geklickt bzw. gezogen, ersetzt ihn (Zufall und Wiederholung bleiben). Die äusseren
  Viertel fügen davor/danach ein (`findDropTarget`, `replace`). Steine im Editor verschieben immer nur. Einen Klangdialog gibt es
  nicht mehr; `ui/ValueSheet.svelte` ist nur noch der Dialog für Wertsteine. Ziehen verschiebt (auch zwischen
  Spuren). Kein Doppeltippen und keine Verzögerung mehr; per Tastatur öffnet Enter den Dialog.
  **Anfügen mit Komma durch Verweilen:** Bleibt ein aus dem Klangrad gezogener Klang 600 ms über der Mitte eines Klangsteins (nicht Pause,
  nicht roher Stein), wird aus «ersetzen» (blau) «anfügen» (grün, `DropTarget.mode = 'stack'`, `DWELL_MS`); so bleiben Einfügen
  und Ersetzen unverändert. Die Pause fügt nie an.
  Ziehen hört nach dem Drücken am ganzen Fenster zu (nicht über Pointer Capture am Stein), wertet höchstens einmal pro Bild aus
  und bricht bei `Escape`, verlorenem Fokus oder `pointercancel` sauber ab. Vorher konnte der Geisterstein hängen bleiben.
- **Klangrad statt fester Palette** (`ui/SoundWheel.svelte`, in `App.svelte`): Unter der oberen Leiste hängt mittig ein kleiner Reiter
  mit einem Stück des Rads, ohne Beschriftung (`title` «Klang hinzufügen»; unten wäre er mit dem Übersicht-Knopf zusammengestossen). Antippen öffnet einen Dialog
  von oben: Suchfeld (gleich fokussiert), Aufnehmen und Datei laden, darunter das Rad. Man sieht den oberen Teil eines grossen
  Kreises (Radius ~85 % der Breite, mindestens 620 px). Das Rad ist ein Ring (innen offen) und ragt unten über den Dialog hinaus
  (kein `overflow: hidden`). Die Steine stehen wie Text in drei Zeilen (je ein Ring), dicht und jeder so breit wie er ist; alle Zeilen
  einer Gruppe beginnen an derselben Speiche, dort beginnt auch ihr Titel (SVG-`textPath` im Ring über den Steinen). Die Steine
  verteilen sich der Reihe nach etwa gleich lang auf die Zeilen (im Winkel gemessen). Gruppen: Pause, eigene Klänge, `SOUND_GROUPS` (mit Suche: alle Klänge, auch Drum Machines, höchstens 80, jeweils unter der Gruppe, wo sie zuhause sind: `searchSounds` und `SOUND_HOMES` in `sounds.ts`; Quellen ohne Gruppe der Palette mit ihrer Kennung als Titel).
  Seitwärts ziehen, Mausrad und Pfeiltasten drehen es; Klicken spielt einen Stein an (`StrudelEngine.preview`, auf iOS evtl. still,
  bis einmal getippt wurde). Zwei Wege zum Ablegen:
  **Kopieren, dann klicken:** Doppelklick (zweiter Klick auf denselben Stein innerhalb von 300 ms; der erste spielt schon an,
  ohne zu warten) oder Enter im Suchfeld «kopiert» den Klang, er wartet (`session.armed`), der nächste Klick legt ihn ab: auf einer
  Klangreihe (Klangspur, `.s` einer Notenspur ohne Pause, Sample der Sampler-Spur) über `findDropTarget` (mittlere Hälfte eines
  Klangsteins ersetzt, sonst davor/danach einfügen), auf freier Fläche entsteht dort gleich eine Klangspur (`board.landed` mit `type`,
  ohne Wahl der Art). Jeder andere Klick, ein Rechtsklick und Escape verwerfen ihn; der Klick selbst löst sonst nichts aus (abgefangen
  in der Capture-Phase, das folgende `click` wird geschluckt). Mit der Maus zeigt das Ziel sich schon beim Darüberfahren.
  **Herausziehen:** Geht die erste Bewegung auf einem Stein eher nach oben/unten, zieht `tokenGestures` ihn heraus (`canDrag` mit
  `canDragAnyPointer`, auch für die Maus), seitwärts dreht das Rad (gleiche Schwelle und Richtung, so zieht nie beides). Im ersten Bild
  des Ziehens geht der Dialog zu, damit die Spuren darunter Ziele sind; die Breite des Rads bleibt dabei stehen (sonst fielen die
  Steine samt Geste aus dem DOM). Ablegen wie beim Klick, dazu Anfügen mit Komma durch Verweilen. Die Lage eines Steins sitzt an
  einem Rahmen (`.slot`), damit der Geist keine Drehung mitnimmt. **Steine im Rad sind gebogen:** gezeichnet als SVG-Ringstück
  (`sector`: Aussen- und Innenkante Bögen um die Radmitte, Seiten auf den Speichen, Ecken gerundet; die dunkle Unterkante ist der
  Streifen an der Innenkante), der Name läuft per `textPath` auf dem Bogen. Das `div` darum ist nur Fläche zum Tippen und Ziehen.
  Der Geist zeigt eine gerade Fassung (`.flat`), ausserhalb des Rads ist der Stein wieder gerade. Klangreihen haben kein `+`; Effektreihen behalten es.
- **Darstellung:** Wrap-Layout; passt eine Klang- oder Notenreihe nicht auf eine Zeile, verkleinert `Lane` sie per CSS `zoom` (bis 0,5,
  darunter Umbruch; Wertreihen werden nie verkleinert, sie brechen um). Ein Knopf daneben schaltet pro Reihe auf Originalgrösse (`session.unfit`). Beim Tippen in einen Stein bleibt
  die Reihe verkleinert (zurücksetzen liess sie unter dem Finger springen, das Feld schloss gleich wieder), Feld und Menüs im Stein heben den Zoom auf (ungeprüft im Browser, vor allem Safari).
  Messung in `ui/fit.ts`, der Knopf (Lupe mit + oder −) ist `ui/FitButton.svelte`. Die Effekt-Boxen einer Spur (`EffectList`)
  werden nie verkleinert, sie brechen um.
  Die frühere Kompaktansicht pro Spur ist entfernt.
  Gruppen ohne Hinterlegung, nur die farbigen Klammersteine zeigen sie (die Tiefe aus `parse` nutzt die Darstellung nicht mehr). Klammern sind quadratische Steine wie Klänge.
- **Operatoren als Drehknöpfe:** Jeder Operator ist ein runder Knopf. In der Mitte steht nur das Zeichen (`?`, `*`, `!`, `@`, `%`),
  rundherum markieren Punkte die Raststufen, an der aktuellen steht klein der Wert (Brüche als `½`, Zufall als `.25`).
- **Eigene Sounds:** aufnehmen oder Datei laden, auf 3 s gekürzt, normalisiert, als WAV (mono, 16 kHz)
  als Data-URL in den Code eingebettet (`samples({...})`).
- **Strudel ist die einzige Klang-Engine** (`@strudel/core`, `@strudel/webaudio`, `@strudel/transpiler`, dynamischer Import). Es gibt keine eigene Auswertung
  und keine eigenen Synthesizer mehr. **Die Klangquellen werden nicht von Hand gepflegt:** das Prebake stammt aus dem
  offiziellen Paket `@strudel/repl/prebake.mjs` (die übrigen Strudel-Pakete in genau den Versionen, die `@strudel/repl` verlangt). Es lädt unter anderem das
  uzu-Drumkit, das `bd`, `sd`, `hh` liefert. Eine früher von Hand aus einer README übernommene Liste fehlte genau dieses
  Drumkit, deshalb klang es anders als auf strudel.cc. Lehre: nichts abschreiben, was ein Paket mitliefert.
  **Nicht `@strudel/web` verwenden:** Es bündelt eine eigene Kopie von Strudel. Das Prebake überschreibt die globalen
  Funktionen mit den einzelnen Paketen und meldet die Klänge dort an. Mit zwei Kopien schlug `$:` fehl
  (`s(...).p is not a function`) und die Ausgabe hätte die Klänge nicht gefunden. Die Engine baut das Repl deshalb
  selbst (`webaudioRepl`), wie es `initStrudel` täte.
- **Klammerart wechseln gilt für das ganze Paar** (`edit.ts`, `setGroup`, `unwrapAt`). Das Gegenstück wird über alle
  Klammerarten gezählt (`partnerIndex`), so wird auch ein gerade unpassendes Paar wieder gleich. Ohne Gegenstück wechselt nur
  die Klammer selbst. `quickSwitch` (Weiterschalten per Tippen) ist seit dem Menü ungenutzt, aber noch vorhanden.
- **Code pro Spur bearbeiten** (`syntax/from-text.ts`, `ui/TrackCode.svelte`). Der Text wird von Strudels Grammatik
  gelesen, ihr Syntaxbaum wird in Steine übersetzt. Doppelpunkte direkt an einem Wort (`bd:3`, `.5:2`, Strudels `tail`) gehören zum Text des Steins. Was kein eigener Stein ist (`bd(3,8)`, `[a b]:2`, `a/2`, `a*2@3`, `[a, b]`,
  `{a, b}`, `{a b}*2`, `a . b` …), wird ein **roher Stein** (`RawToken`) mit dem Originaltext, der unverändert in den Code zurückgeht
  und als Ganzes aufleuchtet. Die Steine ändern sich bei jedem gültigen Tastendruck; ungültiger Text lässt sie stehen
  und zeigt Strudels Meldung. Steine gleicher Art an gleicher Stelle behalten ihre ID (`adoptIds`).
  Tests prüfen, dass Strudels Syntaxbaum vor und nach dem Umweg gleich ist, `test:strudel` zusätzlich an allen gültigen Zufallsspuren.
  Offen: Die Kamera kennt rohe Steine nicht; Klangnamen werden nicht gegen die Klangliste geprüft.
- **Paramlocks** (`domain/locks.ts`, `Track.locks`, `ui/LocksBox.svelte`, `ui/LockParams.svelte`): wie bei Elektron setzt eine Klangspur Werte Schritt
  für Schritt, im Code nach den Effekten `.up("1 .5 ~ .7:4:sd".as("velocity:n:s"))`. `up` ist keine Strudel-Funktion, sondern
  eine eigene Ergänzung zum Prebake (`audio/up.ts`, nach `prebake()` angemeldet, ebenso in `test:strudel`): wie `set.mix`, überschreibt
  aber nur die Werte, die der Stein setzt, und gibt den Rhythmus vor (Pause = kein Ereignis, wie `struct`). Eine feste Box am Ende
  der Effekte (`EffectList`, ohne Griff; neue Effekte kommen davor), wie im Code: was später kommt, gewinnt. In jeder Klangspur da: zu Beginn ohne Parameter nur ein Kopf wie «FX» mit Plus; der erste gewählte Parameter (Effektsuche) schaltet die Reihe ein, das Entfernen des letzten schaltet sie samt Steinen wieder aus. Ohne Steine nicht im Code. Jeder Stein zeigt
  seine Teile übereinander. Die Parameter stehen als Block vorne in der Reihe, ebenso übereinander; Antippen öffnet ihre Bearbeitung
  (ersetzen, entfernen samt Teil, hinten anfügen). Sperrbar sind `n`, `s` und
  Effekte der Gruppen `audio` und `pitch`. Antippen öffnet je Parameter ein Feld. **Strudel kennt keinen leeren Teil in der Mitte**
  (`~:4` macht den ganzen Schritt still), leer bleiben nur hintere Teile; wer einen hinteren setzt, füllt leere davor mit Startwerten.
  Klammern, Pausen, Zufall und Wiederholung gelten wie in jeder Wertreihe. Steine wechseln nur zwischen Lock-Reihen derselben Spur.
- **Spuren lassen sich stumm schalten** (`Track.muted`). Die Spur bleibt im Code, endet aber mit `.hush()`, Strudel macht daraus Stille.
- **Patterns** (`state/patterns.svelte.ts`, Format in `domain/patterns.ts`): im localStorage (`strudel-steine:patterns`, Version 1)
  steht je Pattern Name und Code-Text: der volle Code der gewählten Szene wie «Code kopieren», mit Sammelkommentar für die Lage und
  den Aufnahmen, die eine Spur braucht, aber ohne Solo (`project.codeSaved`). Jede Änderung wird 400 ms später ins aktuelle Pattern
  geschrieben (und beim Verlassen der Seite sofort), beim Neuladen kommt das zuletzt aktuelle wieder. Laden liest den Code wie
  «Übernehmen» in der Code-Ansicht (`programToTracks`, Aufnahmen aus `samples({…})` zurück in `sampleBank`), setzt aber vorher alles
  zurück: eine Szene, kein Arrangement, kein Solo, neue IDs. Verloren gehen weitere Szenen, das Arrangement und alles, was nicht im
  Code steht (geparkte Werte, Regler-Bereiche, Reihen mit Klammerfehler). Burger-Menü oben rechts (`ui/MainMenu.svelte`): «Neues
  Pattern» (eine leere Klangspur, Name «Pattern n»), «Pattern laden …» (`ui/PatternDialog.svelte`, Liste mit Laden und Löschen),
  «Hilfe». Der Name steht rechts vom Play-Knopf und lässt sich dort umbenennen. Ist der Speicher voll oder gesperrt, erscheint eine Meldung.
- **Solo** (`session.solo`, flüchtig): ist eine Spur der Szene auf Solo, bekommen alle anderen im erzeugten Code `.hush()`,
  `Track.muted` bleibt unverändert. Wird der Code bearbeitet, während Solo an ist, werden diese `.hush()` zur echten Stummschaltung.
- **Neue Klammerpaare enthalten eine Pause** (`[~]`), weil Strudel leere Klammern ablehnt. So bleibt die Spur gültig und läuft weiter.
- **Abspielkopf:** der Start/Stopp-Knopf oben rechts, dessen Fläche sich im Lauf eines Zyklus von links füllt (einer für alle Spuren,
  sie teilen sich den Zyklus), gelesen aus `scheduler.now()` von Strudel. Er ist nicht an die Steine ausgerichtet.
- **Gewicht `@`** ist eine vierte Art der Wiederholung (eine pro Stein, wie `*` und `!`). `a _` liest der Rückweg als `a@2`.
- **Aufleuchten bei `%n`:** Strudel meldet bei `{…}%4` zuerst die Position der Zahl, dann die des Klangnamens. Engine und
  `test:strudel` durchsuchen deshalb alle gemeldeten Positionen.
- **Layout über den ganzen Bildschirm:** feste Leiste oben (Start/Stopp, Name des Patterns, Burger-Menü mit Neu, Laden,
  Ansicht Steine/Code und Hilfe). Ein Klick auf die Leiste (ausser auf Bedienelemente) oder auf ihre untere Kante (Griff) klappt
  darunter die Einstellungen auf (`session.config`): Tempo, Gesamtlautstärke und ein Container für globale Effekte (noch leer, siehe Abschnitt 4).
- **Arbeitsfläche statt Liste** (`domain/board.ts`, `state/board.svelte.ts`, `ui/Board.svelte`): Spuren sind abgerundete Rechtecke
  auf einem unendlichen Punkteraster zwischen oberer Leiste und Szenen-Leiste. **Keine Scrollleisten** (`overflow: hidden`), eine
  Kamera verschiebt und verkleinert die Ebene per `transform` (beim Bearbeiten `cam` in Punkten, in der Übersicht eingepasst);
  zwischen Übersicht und Spur gleitet sie (250 ms). **Desktop:** Mausrad und Trackpad verschieben die Kamera in x und y
  (`wheel`, Shift + Rad waagrecht). Die Kamera bleibt so,
  dass mindestens zwei Punkte der Spuren sichtbar sind. Schon beim Scrollen zieht das Raster an (`magnet` in
  `domain/board.ts`): nahe einem Punkt bewegt sich die Fläche kaum, dazwischen springt sie rasch weiter. Steht das Rad 80 ms
  still (auch nach dem Nachlaufen des Trackpads), rastet sie auf ganze Punkte ein (gleitet 150 ms; das Raster ist so versetzt, dass eine Spur von `MIN_WIDTH`
  Punkten danach waagrecht mittig und 12 px unter dem oberen Rand steht, wie beim Fokussieren); weiteres Scrollen
  unterbricht das Gleiten sofort. Holt der Browser ein fokussiertes Feld selbst in den Blick, wird das in die
  Kamera übernommen. In der Übersicht sind die Punkte kleiner und blasser.
  Ausserdem bewegt sich die Ansicht, wenn in der Übersicht eine Spur gewählt wird (oder eine neue entsteht). Zu Beginn ist die
  Spur oben links gewählt; danach wählt auch Antippen oder Bearbeiten einer Spur sie (`focusin`, `pointerdown`).
  Eine Spur ist **immer so hoch wie ihr Inhalt** und scrollt nie in sich. Wächst die gewählte über den unteren Rand hinaus
  (nicht beim Scrollen), gleitet die Kamera, bis ihr oberer Rand oben steht.
  **Touch:** Wischen verschiebt die Kamera frei in x und y wie das Mausrad (`dragPan`, gleiche Begrenzung und gleicher
  Magnet), beim Loslassen rastet sie ein (150 ms). Mit Maus oder Stift ebenso, aber nur auf freier Fläche (auf einer Spur
  markiert Ziehen Text). Elemente mit eigener Geste (`touch-action: none`: Steine, Drehknöpfe,
  Griffe) und Eingabefelder behalten ihre Geste. Die Fläche hat dafür `touch-action: none` (kein Pinch-Zoom der Seite darüber). Dort schneidet der Rand Menüs ab,
  die über die Spur hinausragen (z. B. das Steinmenü über der obersten Reihe). Lage und Grösse in ganzen Punkten,
  ein Rechteck reicht `PAD` (0,35 Abstand) über seine äussersten Punkte hinaus. Der Abstand der Punkte richtet sich nach der
  Bildschirmbreite: eine Spur von 5 Punkten passt aufs Handy, mindestens 50 px, höchstens 80 px (`gapFor`).
  Die **Breite** zieht man an der Ecke unten rechts (mindestens 5 Punkte, Tastatur ←/→), die **Höhe** folgt dem Inhalt,
  aufgerundet auf ganze Punkte. Verschieben am Griff vor dem Namen. Überlappungen löst `settle`: die geänderte Spur bleibt,
  die anderen rücken in Lesereihenfolge nach unten, nie nach oben (keine automatische Verdichtung).
  **Die Lage ist reine Darstellung:** die Reihenfolge im Code bleibt die von `project.tracks`. Die Lage gehört nicht zur Szene,
  sondern gilt für alle (Spuren behalten über Szenen ihre ID); fehlt eine Spur in einer Szene, merkt sich `board` ihren Platz.
  Spuren ohne Platz (Start, Code-Übernahme) kommen unter alle anderen.
  **Lage im Code als Sammelkommentar** (`boardComment`, `readBoardComment` in `domain/board.ts`, `board.comment`):
  am Ende des Codes `/* board: drums 0,0; hats 6,-1,8 */`, je Spur der Name, die obere linke Ecke und die Breite (nur wenn sie
  von `MIN_WIDTH` abweicht). Die Höhe ergibt sich aus dem Inhalt, eine aufgezogene Mindesthöhe geht dabei verloren. Er steht nur
  in Anzeige, Kopieren und Link (`arrangement.codeFull`/`codeDisplay`); was Strudel spielt, hat ihn nicht, Verschieben wertet also nicht neu aus.
  Er enthält die Spuren der gewählten Szene, auch im Arrangement. Beim Übernehmen des Codes liest `programToTracks` den ersten
  Sammelkommentar (weitere fallen weg, keiner landet im Rahmen), `board.place` setzt die Lagen über die Namen, dann `settle`.
  Spuren ohne Eintrag bleiben, wo sie sind; unlesbare Einträge und unbekannte Namen werden übergangen. Wer eine Spur im
  Code umbenennt und den Sammelkommentar nicht, verliert ihre Lage (sie kommt unter die anderen).
  Die Fläche reicht einen Bildschirm über die Spuren hinaus; wächst sie nach links oder oben, scrollt sie mit.
  **Plus-Knöpfe**, nur in der Übersicht, in der Mitte jeder Seite aller Spuren (die Seite bestimmt nur, wo das Menü
  erscheint, nicht den Platz der Spur). Antippen lässt die Übersicht gleiten, bis
  das Plus in der Bildschirmmitte steht (250 ms), dann erscheint darunter die Wahl der Art; Schliessen gleitet zurück. Nach der
  Wahl wird die Spur **aufgezogen**: die Übersicht zeigt rundum zwei freie Punkte mehr, die Plus-Knöpfe verschwinden;
  Drücken auf einen Punkt setzt die obere linke Ecke, Ziehen nach unten die Höhe (nur nach unten, Breite fest `MIN_WIDTH`),
  Loslassen legt die Spur an und fokussiert sie. Escape oder «Zurück» bricht ab. Die aufgezogene Höhe ist eine **Mindesthöhe**
  (Annahme): braucht der Inhalt mehr, wächst die Spur weiter. Liegen am Ziel Spuren, rücken sie nach unten. Art wählen (Klang, Noten, MIDI, Sampler).
  **Doppelklick auf freie Fläche** (Übersicht und Bearbeiten): darunter erscheint gleich die Wahl der Art, die neue Spur
  (eine Punktreihe hoch, Breite `MIN_WIDTH`) liegt mit der oberen linken Ecke am Punkt unter dem Zeiger, ohne Aufziehen
  (gleicher Weg wie früher ein gezogener Klang, nur leer).
  **Übersicht** (Knopf über der Szenen-Leiste, rechts): zwei Stufen, 1:1 oder alles passt mit Rand hinein (nur verkleinern).
  In der Übersicht ist der Inhalt der Spuren nicht bedienbar; Antippen wählt eine Spur und rückt sie in den Blick
  (oberer Rand oben am Bildschirm; waagrecht in der Mitte, ist sie breiter als der Bildschirm, ihre ersten `MIN_WIDTH` Punkte), Ziehen verschiebt sie.
  «Zurück» kehrt an die vorige Stelle zurück.
  Annahmen (vom Inhaber zu bestätigen): aufgezogene Höhe als Mindesthöhe, Nachunten-Rücken statt Zurückschnappen,
  Lage nicht pro Szene, kein Pinch-Zoom, kein automatisches Scrollen beim Ziehen an den Rand (weite Wege über die Übersicht).
- **Tempo** (`domain/tempo.ts`): intern `project.cps`, eingegeben als Zahl in BPM, CPM oder CPS (`project.tempoUnit`, Standard BPM).
  BPM nach Strudels Konvention mit 4 Schlägen pro Zyklus. Der Code folgt der Einheit: `setcpm(120/4)`, `setcpm(30)` oder `setcps(0.5)`.
  Erlaubt sind 0.05–2 cps (12–480 BPM). Szenen speichern nur `cps`, die Einheit bleibt.
- **Gesamtlautstärke** (`session.volume`, 0–1, Doppelklick = 1): setzt den Ausgangsknoten von superdough
  (`getSuperdoughAudioController().output.destinationGain`), steht also nicht im Code und gilt auch für Szenen nicht.
  Hängt an einem internen Detail von superdough, nach Strudel-Updates prüfen. Spuren gehen über die volle Breite. Die Code-Ansicht zeigt das ganze Programm, oben der Link zu Strudel.
- **Effekte pro Spur** (`domain/effects.ts`, `Track.effects`, `ui/EffectList.svelte`). Die Effekte stehen in einem dunkelblauen Container (`TrackView`) unter oder neben der
  Notation; sein Kopf hat bei Notenspuren die Reiter Note FX (Rechenarten) und Audio FX, rechts den Schalter darunter/daneben,
  daneben teilt Ziehen am linken Rand den Platz. Am Ende der Boxen ein Plus; es öffnet
  einen Suchdialog (`ui/EffectPicker.svelte`) mit Filtern nach Art (Filter, Hüllkurve, Raum … aus `categoryOf`, nach
  Namensregeln, weil Strudel seine Klangeffekte nicht einordnet); die Wahl fügt eine Box an. **Der Wert eines Effekts ist eine Steinreihe wie eine Spur**
  (`Effect.tokens`), nur stehen Werte statt Klängen auf den Steinen (`sound` = `800`, `.5`, `a`). Klammern, Zufall,
  Wiederholung und Ziehen (nur zwischen Wertreihen) wirken gleich. **Werte werden direkt bearbeitet:** Tippen öffnet sofort
  (ohne Warten auf Doppeltippen) ein Feld im Stein, jede gültige Eingabe gilt sofort; ↑/↓ und −/+ springen zum nächsten Wert
  aus Strudels Beispielen (`stepValue`). Das Tippen muss sofort wirken, weil iOS die Tastatur nur innerhalb der Geste öffnet.
  Der Dialog liegt deshalb bei Wertsteinen auf langem Drücken (Tastatur: Enter). Ungeprüft auf iOS/Android. Im Code: ein einzelner Zahlenstein ohne Modifier als Zahl (`.lpf(800)`), sonst Mini-Notation
  (`.lpf("<200 800>")`); dann meldet Strudel Positionen und die Wertsteine leuchten (`test:strudel` prüft das).
  Ohne Steine oder mit Klammerfehler geht der Effekt nicht in den Code. Neue Klammerpaare enthalten in Wertreihen einen Wert
  statt `~`, denn `~` liesse dort die Klänge ausfallen (mit Strudel geprüft).
  `state/project` adressiert beide Arten von Reihen einheitlich über `lane(id)` (Spur-ID oder Effekt-ID).
  **Die Liste wird nicht von Hand gepflegt:** `npm run gen:effects` liest die JSDoc-Kommentare von `@strudel/core/controls.mjs`
  (Name, Synonyme, erster Satz, Wertangabe, Werte aus den `@example`-Aufrufen) und schreibt `effects.generated.ts`.
  Ausgefiltert werden nur `@superdirtOnly`, Objekt-Parameter (`env`, `lfo` …) und eine kurze Liste von Nicht-Effekten
  (Klangwahl, Routing, Sysex/OSC, dazu was die Spur selbst einstellt: `postgain`, `orbit`, `midichan`, `midiport`).
  `modulatable` (Strudels `lfo` kann den Effekt modulieren) kommt aus superdough (`CONTROL_TARGETS` in `superdoughdata.mjs`,
  über `@strudel/webaudio`) und Strudels Hauptnamen aus `registerControl` (`lpf` → `cutoff`, `phaser` → `phaserrate`).
  Jeder Eintrag hat eine **Gruppe** (`audio`, `pitch` = `note`, `midi` = `ccn`, `ccv`, `progNum`, `midibend` …, `sample`). Klangspuren bieten
  Audio, Tonhöhe und Sample-Funktionen an, MIDI-Spuren MIDI, Tonhöhe sowie `velocity` und `gain` (`offersEffect`).
  **Sample-Funktionen** (Gruppe `sample`, nur Klangspuren): `chop`, `striate`, `scrub`, `loopAt`, `fit`. Sie verändern die
  Ereignisse statt einen Wert zu setzen, stehen im Code aber wie Effekte nach dem Muster (`s("brk").fit().scrub("<0 .5>")`),
  in der Reihenfolge der Boxen. Die Auswahl (`SAMPLE_OPS` im Skript) ist von Hand, Beschreibung, Beispielwerte und die Zahl
  der Werte liest das Skript aus Strudel (`register('chop', function (n, pat)`). `fit` nimmt keinen Wert (`noValue`): seine Box
  hat keine Wertreihe, im Code steht immer `.fit()`. `test:strudel` prüft, dass `fit().chop(2).scrub(…)` läuft und die
  Wertsteine von `scrub` leuchten. `scrub` mit Geschwindigkeit (`"0.8:1.5"`) geht als Wertstein mit Doppelpunkt (`isValueAtom(text, true)`, nur wo `takesSpeed`, also bei `scrub`). Offen: `slice`/`splice` (zwei Werte),
  Rechnen in Wertreihen (`"0 4 8".div(16)`). Zahlen hinter Modifiern in Strudels Beispielen (`!2`, `@3`, `%8`) gelten nicht als Werte. Der Rückweg aus Code nimmt jeden bekannten Effekt. Ein Test schlägt fehl, wenn die Datei nicht mehr zum installierten Strudel passt.
  **Musterbefehle als Boxen** (entschieden, Option A): Strudels Befehle, die die Ereignisse einer Spur verändern, stehen in
  derselben Effektliste und im Code wie Effekte nach dem Muster, in der Reihenfolge der Boxen (`s("bd sd").fast(2).struct("x ~ x x").rev()`).
  `gen:effects` sammelt sie selbst aus `@strudel/core` (`pattern.mjs`, `euclid.mjs`, `signal.mjs`) und `@strudel/tonal` (`tonal.mjs`):
  jede mit `register` gebaute, dokumentierte Funktion mit höchstens einem Wert, der keine Funktion ist, dazu `struct`, `mask`, `reset`,
  `restart` (`Pattern.prototype`). Gruppen nach Quelle: `pattern` (Zeit und Struktur), `random` (Zufall), `tonal` (Tonhöhe). Die Suche
  zeigt die Gruppe an (Muster, Zufall, Tonhöhe). `pattern` und `random` gibt es in jeder Spur, `tonal` nur in Noten- und MIDI-Spuren.
  Synonyme, die zugleich Steuerparameter sind (`density` bei `fast`), fallen weg. Von Hand ausgefiltert (`NOT_PATTERN_OPS`): Rechnen mit
  Zahlen (`round`, `floor` …), `keyDown`, `segment`, `pace`. Strudels Beispielwerte zählen auch mit `.slow(…)`/`.fast(…)` danach
  (`.transpose("<0 -2 5 3>".slow(2))`), mit `.div(…)` nicht, weil es die Werte ändert.
  **Strukturen** (`struct`, `mask`, `reset`, `restart`, `miniOnly`): immer Wertsteine, kein Regler, neue Boxen beginnen mit `x`.
  `test:strudel` prüft, dass die x-Steine leuchten. **`transpose`** nimmt Halbtöne oder Intervalle (`3M`, `-2m`): Wertsteine erlauben dafür
  Zahl mit Buchstaben. **`scale`** (`parts`): je eine Auswahl für Grundton (zwölf Schreibweisen, im Skript) und Tonleiter (87 aus Tonal.js
  `@tonaljs/scale-type`, Leerzeichen als Doppelpunkt `major:pentatonic`; fünf mit Apostroph kann die Mini-Notation nicht lesen), Start
  `C:major`, Pfeiltasten wechseln den Grundton. Auf Notennamen zieht `scale` zum nächsten Ton der Tonleiter; MIDI-Zahlen in Notensteinen
  liest es als Stufen (`60` wird G11). `scaleTranspose` braucht `scale` davor (sonst meldet Strudel einen Fehler, die Spur schweigt).
  `test:strudel` spielt jeden Musterbefehl mit seinem Startwert und jede Tonleiter und schlägt bei Fehlern im Strudel-Log fehl.
  Dafür lädt es `@strudel/tonal/tonal.mjs` (ohne `voicings.mjs`, das `chord-voicings` als CommonJS braucht) und biegt `@tonaljs/…` auf
  die ESM-Dateien um (`main` zeigt dort auf fehlende Dateien). `@strudel/tonal` ist deshalb direkte Abhängigkeit, in der Version von `@strudel/repl`.
  Nicht untergebracht, siehe Abschnitt 4, Punkt 12: Befehle mit mehreren Werten und mit Funktionen.
  Beschreibungen sind Strudels englische Texte. Für 44 Effekte zeigt Strudel keine Beispielwerte; dort zählen −/+ in Einer- bzw. Zehntelschritten.
  **Effekte als Boxen** (`ui/EffectBox.svelte`): je Effekt eine rund 64 px breite Box, von links umbrechend. Oben der Titel
  (Beschreibung als Tooltip, Ziehen daran verschiebt die Box, Tastatur Pfeil links/rechts, `interaction/reorder.ts`,
  `project.moveEffect`; die Reihenfolge ist die im Code), darunter für eine einzelne Zahl ein grosser stufenloser Drehknopf
  (`ui/EffectKnob.svelte`, Zahl in der Mitte, Beispielwerte als Marken am Ring, Drehen im Bogen über `interaction/knob.ts` mit
  `onTurn`, ein Klick ohne Drehen öffnet ein Feld zum Eintippen, Komma geht auch). Ein Regler pro Box, also pro Effekt ein
  Wert: Strudels Unterparameter (`lpf("800:10")` = cutoff:resonance) sind bewusst nicht dabei (entschieden). Der Bereich kommt aus
  Strudels Beispielwerten (`valueScale`): sie liegen gleichmässig auf dem Knopf, dazwischen linear, nahe daran rastet er ein; mit
  einem Beispiel 0 bis zum Doppelten, ohne Beispiel 0–1. Eingetippt gehen auch Werte ausserhalb. Effekte mit Namen statt
  Zahlen (`vowel`) bekommen eine Auswahl. Die Box zeigt oben mittig den Namen, darunter den Knopf, darunter der Modus
  («Wert», «Zufall», «Welle», «LFO», «Notation», ein Klick öffnet die Auswahl). Die rechte Kante der Box (12px) blendet die Zusatzfelder
  des Modus ein und aus: rechts über die ganze Höhe der Box, Titel, Knopf und Modus bleiben links beisammen. Der Modus-Reiter öffnet die Auswahl der Modi (nach oben) und darüber einen Knopf zum Entfernen; bei Befehlen ohne Wert heisst der Reiter «···» und öffnet nur diesen. «Notation» zeigt stattdessen die Wertsteine (`session.mini`, flüchtig);
  ist der Wert mehr als ein einzelner Stein ohne Zufall und Wiederholung (`singleValue`), bleibt nur sie, damit nichts verloren geht.
  **Strudels `slider()`:** im Modus «Wert» stehen bei Zahlen min und max hinter der rechten Kante (blass mit dem Vorschlag, bis eingetippt) (`Effect.slider`, Vorschlag aus den Beispielwerten,
  `suggestSliderRange`, der Schritt folgt aus `sliderStep`). Erst dann steht der Wert als `.lpf(slider(800, 100, 8000, 10))` im Code (entschieden: nur nach Bearbeiten),
  und der Knopf der Box ist linear wie der Regler von Strudel (`toRange`/`fromRange`). ↺ neben den Feldern schreibt wieder die Zahl. Bei Mini-Notation bleibt der
  Bereich gespeichert, steht aber nicht im Code. Der Rückweg aus Code liest `slider(wert[, min, max, step])` (fehlend wie bei Strudel
  0, 1, ohne step ein Hundertstel). `sliderWithID`, das der Transpiler daraus macht, kommt aus `@strudel/codemirror`, das das Prebake
  lädt; `test:strudel` prüft mit genau diesem Modul. Auf strudel.cc erscheint der Wert als Regler im Code. Ziehen am Regler ändert
  den Code und wertet neu aus (Strudels Weg ohne Neuauswerten, `cm-slider`-Nachrichten, ist ungenutzt).
  **Zufallsreihe** (entschieden): Modus «Zufall», nur bei Zahlen. `Effect.rand` (`RandSeries`: min, max, Segmente,
  Offset, Zyklen) steht statt der Wertsteine im Code: `.lpf(rand.range(200, 2000).segment(4).ribbon(0, 1))`, wiederholbarer
  Zufall; die Steine bleiben für den Rückweg erhalten. Ganze Zahlen (`.round()`) automatisch, wenn min, max und alle Beispielwerte
  ganz sind (`wholeValues`). Der Knopf der Box dreht den Offset (0–100, eingetippt jeder), die übrigen Angaben stehen hinter der rechten Kante.
  Schalter «ribbon»: aus, steht nur `rand.range(…).segment(…)` im Code (freier Zufall, Offset und Zyklen bleiben gespeichert, der
  Knopf zeigt «frei», Drehen schaltet ribbon wieder ein). Der Rückweg aus Code liest genau diese Kette (`round` und `ribbon`
  wahlweise, auch `seg`/`rib`); anderes mit `rand` wird roher Code. Die Zusatzfelder jedes Modus haben höchstens zwei Zeilen.
  **Modulation**: Modus «Welle», nur bei Zahlen. `Effect.mod` (`ModSeries`: Welle aus `WAVES` = sine, cosine, tri, saw,
  isaw, square, perlin; min, max, Segmente, Dauer) steht wie die Zufallsreihe statt der Wertsteine im Code:
  `.lpf(sine.range(200, 2000).segment(16).slow(4))`, `.slow(1)` entfällt, `.round()` nach derselben Regel. Der Knopf stellt die
  Dauer einer Periode in Zyklen ein (rastet bei 0.25 … 32 ein, eingetippt jede über 0), Welle, min, max und Segmente stehen hinter
  der rechten Kante. Der Rückweg liest genau diese Kette (`seg` auch, `slow` wahlweise). Die Wellennamen sind als Szenennamen gesperrt.
  **LFO**: Modus «LFO», Strudels `lfo` (strudel.cc/learn/lfo), nur bei einer Zahl und nur bei Effekten mit `modulatable`.
  Anders als Zufallsreihe und Modulation verändert er nicht das Muster, sondern moduliert den Parameter im Klang (superdough,
  pro Ereignis). Der Wert bleibt im Code, der LFO folgt ihm: `.lpf(800).lfo({ control: 'lpf', shape: 'sine', sync: 0.25, depth: 0.5 })`.
  `Effect.lfo` (`LfoSeries`): Form aus `LFO_SHAPES` (tri, sine, ramp, saw, square = Strudels 0–4), Tempo als `sync` (Perioden
  pro Zyklus) oder `rate` (Hz), Tiefe als `depth` (relativ zum Wert, 1 = halber Wert nach oben und unten) oder `depthabs` (in
  der Einheit des Werts, Spitze zu Spitze), `dcoffset` (Lage, -0.5 = um den Wert) und `skew` (tri und square). `control` steht
  immer da, weil Strudel sonst den zuletzt gesetzten Parameter nimmt (unter einem globalen Effekt oft ein anderer); `dcoffset`
  und `skew` nur abweichend von Strudels Vorgabe (`LFO_DEFAULTS`). Der Knopf dreht die Tiefe (relativ bis 2, absolut bis zur
  Breite des Bereichs); Form, Wert, Tempo (Schalter sync), Tiefe (Schalter absolut, rechnet so um, dass der Ausschlag bleibt),
  Lage und skew stehen hinter der rechten Kante. Ohne Wert setzt der Wechsel zu «LFO» die Mitte des Bereichs. Der Rückweg
  liest `.lfo({…})` direkt nach dem Effekt, auch Strudels Kurznamen (`c`, `sh`, `s`, `r`, `dep`, `da`, `dc`, `sk`), Formen als
  Nummer und `.lfo()` ohne Angaben (Strudels Vorgaben); `curve`, `subControl`, `fxi`, eine `id` und Mini-Notation als Wert
  versteht die Box nicht (roher Code). Globale Effekte lesen ihn ebenso (`globalPrefix` zählt den LFO als eigenen Aufruf).
  Ungeprüft im Browser: dass superdough den LFO hörbar anwendet (`test:strudel` prüft nur, was Strudel ans Ereignis hängt).
  Die Zahlenfelder der Zusatzfelder lassen sich hoch und runter ziehen (`interaction/drag-number.ts`), Tippen setzt den Cursor.
  Ungeprüft im Browser, vor allem Drehknopf, Klick zum Eintippen, Ziehen an Feldern und am Titel auf iOS.
  Offen: Effekte als physische Steine für die Kamera, Effekte auf einzelnen Steinen statt der ganzen Spur.
- **Globale Effekte** (`project.global`, `codegen.toStrudelProgram`, `ui/TopBar.svelte`): eine Effektliste, die auf alle Spuren wirkt,
  im Bereich unter der Leiste oben (gleiche Boxen wie bei Spuren, `EffectList`, ohne Paramlocks). Im Code direkt am Stapel, vor dem
  eigenen Code am Stapel (`frame.chain`): `stack(…).room(0.3).lpf("<800 2000>")`. Ohne Spur mit Steinen stehen sie nicht im Code.
  Die Wertsteine leuchten. Getragen von einer Spur mit fester ID (`GLOBAL_ID`), von der nur `effects` gilt; so laufen alle
  Effekt-Befehle über `trackId`. Gehören zur Szene (`Scene.global`) und zum Verlauf. Im Arrangement am Stapel jeder Szene
  (`const Szene01 = stack(…).room(0.3)`). Der Rückweg (`programToTracks`, `globalPrefix`) liest am Stapel des letzten Ausdrucks die
  bekannten Effekte und Musterbefehle (auch `.fast(2)`) bis zum ersten anderen Aufruf; der Rest bleibt Rahmen. Früher stand dort
  alles im Rahmen. Strudels `all(…)` wird nicht gelesen und bleibt eigener Code.
- **Kanalzug pro Spur** (`ui/TrackView.svelte`): rechts im Spurkopf eine zusammenhängende Gruppe aus `M` (stumm), `S` (Solo), Lautstärkeregler und ganz rechts Orbit bzw. MIDI-Kanal. Dieser letzte Knopf (`ui/TrackMenu.svelte`) öffnet das Menü: Orbit bzw. Kanal wählen, Art der Spur (Klang, Noten, MIDI, Sampler), «Code zeigen» bzw. «UI zeigen», «Spur zurücksetzen» und «Spur entfernen»; in der Code-Ansicht steht zusätzlich ein Knopf «UI» im Spurkopf. In der Code-Ansicht fallen
  Regler und `M` weg, Lautstärke und Stummschaltung stehen dann im Text. Die Lautstärke (`Track.volume`, 0–1.5) ist Strudels `postgain`
  (wirkt nach allen Effekten, Standard 1) und steht nur im Code, wenn sie nicht 1 ist, als letzter Aufruf der Zeile.
  `postgain` ist deshalb aus der Effektliste gefiltert; der Rückweg aus Code liest `.postgain(Zahl)` als Lautstärke.
  Offen: Lautstärke in dB oder linear, Bereich über 1, Meter/Pegelanzeige.
- **Klang- und MIDI-Spuren** (`Track.type`, im Menü der Spur). Eine MIDI-Spur behält ihre Klangsteine
  (`s("…")` ist für MIDI bedeutungslos); die Tonhöhe kommt als Effektzeile `.note(…)`. Ohne sie schickt Strudel keine Noten,
  die Spur zeigt dann einen Hinweis mit «note hinzufügen». Im Code: `$m: s("bd").note("c4").midichan(2).midi('IAC Driver Bus 1')`,
  `.midichan` immer, `.midi()` am Schluss (leer = Strudel wählt den ersten IAC-Port, sonst den ersten Ausgang).
  Neben `M` steht bei Klangspuren der **Orbit** (1–8, Tippen zählt weiter, `.orbit(n)` nur wenn nicht 1, vor `.postgain`),
  bei MIDI-Spuren der **Kanal** (1–16). MIDI-Spuren haben keinen Lautstärkeregler. Der Ausgang wird im Spurkopf gewählt;
  die Liste kommt aus der Web-MIDI-API (`audio/midi-ports.ts`, `state/midi.svelte.ts`), erst abgefragt, wenn eine Spur MIDI wird.
  Ein gewählter, aber nicht angeschlossener Ausgang bleibt als «(nicht verbunden)» stehen. Werte der anderen Art bleiben beim
  Umschalten gespeichert. Safari kennt Web MIDI nicht. Ungeprüft: MIDI im Browser überhaupt (`test:strudel` lädt `@strudel/midi` nicht).
  Offen: `n`, `bank` und die übrigen Nicht-Effekte.
- **Notenspuren** (`Track.type = 'note'`, dritte Art neben Klang und MIDI, im Menü der Spur). Die Steine tragen
  Noten statt Klängen (`note("f <d a4> ~")`), danach folgt eine feste Reihe für den Klang (`Track.voice`, im Code `.s("sine")`,
  vor den Effekten). Notensteine kommen aus einer Notenpalette (Stammtöne c–b, Pause); Tippen bearbeitet sie direkt
  wie Wertsteine (`domain/notes.ts`: Strudels Schreibweise `c#4`, `eb`, MIDI-Zahlen; ↑/↓ = Halbton, aufwärts `#`, abwärts `b`,
  Oktave nur wenn nicht 3), langes Drücken öffnet das Menü (Entfernen, Verdoppeln, Auswählen). Klangsteine bearbeiten sich genauso: Tippen öffnet ein Feld für den Namen
  (`isSoundName`: ein Wort, auch unbekannte Namen, wahlweise mit Variante `bd:3`, keine Pause;
  ↑/↓ und −/+ zählen die Variante, `stepVariant`: `bd` → `bd:1` …, nicht unter `bd`), langes Drücken öffnet das Menü.
  Den Klang selbst wechselt man durch Tippen des Namens oder aus dem Klangrad. Wie viele Varianten ein Name hat, wissen wir nicht; Strudel zählt im Kreis.
  Ohne Wiedergabe spielt Tippen (und ↑/↓) den Stein einmal an (`playback.preview`, wie langes Drücken im Klangrad):
  Klänge direkt, auch die Variante (`superdough` mit `n`), Noten mit dem Klang der Spur (`superdough` mit `note`). Nicht bei Pausen, Werten und MIDI-Spuren. Der Klang kommt aus der Klangpalette (ohne Pause);
  Ziehen ersetzt oder fügt ein, Klammern ergeben
  Wechsel (`.s("<sine sawtooth>")`). Ohne Klangstein fehlt `.s()` und Strudel spielt `triangle`. Lautstärke und Orbit wie bei
  Klangspuren. Effektliste: nur Audio (keine `note`, kein MIDI). Klänge und Noten haben getrennte Steine: beim Wechsel zwischen
  Klang/MIDI, Noten und Sampler warten die anderen in `Track.parked` (je Inhalt). Reihen tragen einen Inhalt (`Lane.content`: Klänge, Noten, Werte),
  Ziehen und Paletten wirken nur zwischen gleichem Inhalt. `test:strudel` prüft die Zuordnung von Noten- und Klangsteinen.
  Bewusst nicht: Notenspuren an MIDI (`note().midi()`, MIDI-Spuren bleiben Klangsteine plus `.note()`).
- **Absolut und relativ** (entschieden, `Track.pitch`, `domain/pitch.ts`). Eine Zeile über den Notensteinen, Schalter «Relativ» (aus = absolut) und daneben die Tonleiter (nur relativ aktiv): absolut sind es
  Notennamen wie bisher (`note("c e g")`), relativ Stufen einer Tonleiter (`n("0 2 4").scale("C4:major")`, ganze Zahlen, negativ
  abwärts, `#`/`b` für Töne dazwischen; ↑/↓ = eine Stufe). Die Tonleiter (`Track.scale`: Grundton, Oktave 1–6, Start 4, Art) wählt
  man mit drei Auswahlen daneben; im Code steht sie immer mit Oktave direkt nach `n(…)`, `n(…)` ohne `.scale(…)` ist keine Spur.
  Umschalten rechnet die Steine um, ohne die Melodie zu ändern (`convertPitches`): eine Note zwischen zwei Stufen wird die tiefere
  mit `#` (cis in C-Dur: `0#`). Eine andere Tonleiter lässt die Stufen stehen, die Melodie folgt. Die Halbtöne je Stufe kommen mit
  `gen:effects` aus Tonal.js (`SCALE_STEPS`), Schreibweise beim Zurückrechnen mit `b`, wenn der Grundton eines trägt oder die
  Tonleiter moll-artig ist. Rechenarten (`add` …) zählen relativ in Stufen. Der Effekt `scale` fehlt relativ in der Auswahl.
  `test:strudel` vergleicht jede Tonleiter mit Strudel (Stufen −8 bis 13 mit Vorzeichen, zwei Grundtöne) und prüft das Leuchten.
- **Rechenarten für Noten** (`Track.noteOps`, Liste direkt unter der Notenpalette, vor `.s`). `add`, `sub`, `mul`, `div`:
  `npm run gen:effects` liest sie aus `@strudel/core/pattern.mjs` (Verknüpfungen mit `numeralArgs`, soweit dokumentiert) nach
  `NOTE_OPS`. Sie bedienen sich wie Effekte (Wertsteine, Plus mit Suchdialog), stehen im Code aber **an der Mini-Notation**:
  `note("f d".add("<0 3>").div(2))`. Als Methode nach `note(…)` wirkten sie nicht auf die Noten (Strudel legt die Zahl dann
  in ein eigenes Feld `value`). Strudel rechnet mit MIDI-Zahlen (`c3` = 48); `test:strudel` prüft, dass `add` transponiert und
  die Wertsteine im richtigen Zyklus leuchten. Bei Klang- und MIDI-Spuren bleiben sie gespeichert, aber nicht im Code.
- **Sampler-Spuren** (`Track.type = 'sampler'`, vierte Art, im Menü der Spur und als «+ Sampler-Spur»; `domain/sampler.ts`).
  Oben eine feste Reihe für das Sample (`Track.sample`, Klangsteine aus dem Klangrad, `<brk amen>` wechselt, Standard `brk`
  aus Strudels Drumkit), darunter die Art und die Wertsteine der Spur (`Track.tokens`, Inhalt `values`, bedient wie Effektwerte).
  Zwei Arten (`Track.samplerMode`): **slice** teilt das Sample in `Track.slices` gleich lange Abschnitte (1–64, Standard 8),
  die Steine sind Abschnittsnummern: `$x: s("brk").slice(8, "0 3 <1 2>")`; **scrub** nimmt Positionen 0–1:
  `$x: s("brk").scrub("0 .25")`. Beim Umschalten werden Zahlen umgerechnet (Abschnitt 2 von 8 = Position 0.25).
  Danach Effekte, Orbit und Lautstärke wie bei Klangspuren; die Sample-Funktionen (`chop`, `fit` …) bleiben auch dort wählbar.
  Ohne Sample oder ohne Wertsteine steht die Spur nicht im Code. Beschreibungen kommen aus Strudel (`SAMPLER_MODES` in
  `effects.generated.ts`), die Werte von slice sind die Abschnittsnummern. Rückweg aus Code: `.slice(n, "…")` direkt nach
  `s(…)` macht immer eine Sampler-Spur, `.scrub(…)` an dieser Stelle nur, wenn die Spur schon eine ist (sonst ist es ein
  Effekt der Klangspur, `codeToTrack(code, prefer)`). `test:strudel` prüft, dass slice die richtigen Abschnitte und scrub die
  richtigen Positionen spielt und Sample- wie Wertsteine leuchten. Klänge, Noten und Werte haben getrennte Steine:
  beim Wechsel der Art warten die anderen in `Track.parked`, je Inhalt.
  Offen: `splice` (wie slice, passt aber die Geschwindigkeit an den Schritt an), scrub mit Geschwindigkeit (`"0.8:1.5"`),
  ungleiche Abschnitte (`slice([0, .25, .5], …)`).
- **Ganzer Code ohne Labels:** Titel, Aufnahmen, Tempo, dann alle Spuren in einem `stack(…)`, jede Spur ab einer eigenen Zeile,
  jeder Aufruf nach ihrem Kopf (Effekte, Locks, Orbit, `.hush()`, …) auf einer eigenen, tiefer eingerückten Zeile, die globalen
  Effekte am Stapel ebenso: `stack(\n  /* drums */ s("bd sd")\n    .lpf(800),\n  /* Klangspur_1 */ s("hh*8")\n    .hush()\n)\n  .room(0.3)`.
  Der Code pro Spur (`TrackCode`) bleibt eine Zeile. Ohne `$:` spielt Strudel den letzten
  Ausdruck, also den Stapel. So lässt sich derselbe Aufbau später als Part (`const verse = stack(…)`) in ein
  `arrange(…)` geben, ohne dass eine Spur ihr Label behält und daneben weiterspielt.
- **Pattern-Titel:** der Name des aktuellen Patterns steht als erste Zeile im Code, in Strudels Schreibweise für Metadaten
  (`// @title Pattern 1`, `titleComment`, über `project.title`, das `patterns` setzt). `programToTracks` liest ihn und lässt ihn
  aus dem Rahmen weg, damit er beim Laden nicht doppelt kommt; ein geänderter Titel in der Code-Ansicht benennt das Pattern um.
- **Spurnamen** (`Track.name`): als Kommentar vor der Spur (`/* drums */`). Strudel sieht ihn nicht, `codeToTrack` liest ihn
  wieder. Erlaubt sind Buchstaben, Ziffern und `_`, nicht am Ende (`trackName`), so kann ein Name den Kommentar nicht beenden.
  Fehlt der Kommentar oder bleibt das Namensfeld leer, bekommt die Spur den Namen ihrer Art mit der ersten freien Nummer
  (`defaultTrackName`: `Klangspur_1`, `Notenspur_1`, `MIDIspur_1`, `Samplerspur_1`). Neue Spuren heissen gleich so.
  **Namen sind eindeutig** (`uniqueName`), weil die Lage im Sammelkommentar unter dem Namen steht: ein doppelter Name bekommt
  beim Verlassen des Namensfelds, beim Bearbeiten der Codezeile und beim Übernehmen des ganzen Codes die erste freie Nummer
  (`drums_2`, `Klangspur_1` wird `Klangspur_2`); beim ganzen Code behält der erste den Namen. Während des Tippens sind
  doppelte Namen kurz möglich.
- **Code pro Spur ist die ganze Zeile** (`syntax/from-code.ts`, `ui/TrackCode.svelte`): `/* name */ s("…").effekt(…)…`. Die Ansicht
  «Code» im Menü der Spur schaltet die Spur von Steinen auf diese Zeile um. Name, Stummschaltung, Klänge und Effekte ändern sich bei jedem gültigen
  Tastendruck; die Mini-Notation darin liest weiter Strudels Grammatik. Mehr JavaScript als diese Kette (andere Funktionen,
  Variablen, `n()`) wird als Fehler mit Stelle gemeldet, ebenso unbekannte Effektnamen. Ausnahme: eine Spur mit rohem Code (unten)
  nimmt jeden einzelnen Ausdruck an (`checkExpression`) und wird wieder eine Spur mit Steinen, sobald `codeToTrack` sie versteht.
- **Ganzer Code bearbeitbar** (`syntax/from-program.ts`, `domain/program.ts`, `ui/CodeView.svelte`). Anspruch: jeder Strudel-Code
  ist lesbar, kein Code geht verloren. Was Strudel-Steine versteht, wird zu Spuren, der Rest bleibt wörtlich stehen. Gelesen wird
  mit `acorn`, dem Parser, den auch Strudels Transpiler nutzt (direkte Abhängigkeit in derselben Version wie dort).
  Spuren kommen, in der Reihenfolge im Code, aus jedem Ausdruck mit Label (`$:`, `drums:`, stumm mit `_`), jedem Ausdruck, der mit
  `stack(…)` beginnt, und dem letzten Ausdruck. Alle zusammen ergeben **einen** Stapel: mehrere Stapel werden zusammengeführt,
  ein verschachtelter Stapel ohne weitere Aufrufe (`stack(a, stack(b, c))`, `$: stack(…)`) gibt seine Einträge her. Strudel
  spielte sonst nur den letzten Ausdruck (bzw. nur die Labels); früher toter Code klingt danach mit. Aufrufe am Stapel
  (`.fast(2)`) gelten nur beim letzten Ausdruck für alle, ein früherer Stapel mit Aufrufen bleibt eine Spur. Code zwischen diesen
  Ausdrücken kommt vor den Stapel. Ein Eintrag, den `codeToTrack` nicht versteht, wird eine
  **Spur mit rohem Code** (`Track.code`): steht unverändert im Stapel, nur Name (Kommentar davor) und `.hush()` sind bedienbar,
  sie hat keine Steine und leuchtet nicht. Tempo (`setcpm(120/4)`, `setcpm(30)`, `setcps(.5)` mit Zahlen) wird gelesen,
  die eigenen Aufnahmen (`samples({ x: 'data:audio/…' })`, auch gekürzt aus der Anzeige) werden weggelassen, Strudel-Steine erzeugt
  beides selbst. Alles andere ist der **Rahmen** (`Frame` in `codegen.ts`, `project.frame`): Code davor (nach Tempo), Aufrufe direkt
  am Stapel (`.fast(2)`, im Arrangement an `arrange(…)`) und Code danach. Nur ungültiges JavaScript wird mit Stelle abgelehnt.
  Übernommen wird mit Strg/⌘+Enter, beim Verlassen des Felds oder mit dem Knopf, nicht bei jedem Tastendruck (Zwischenstände wären oft
  gültiges, aber unsinniges JavaScript). Danach steht wieder der erzeugte Code da (Formatierung des Stapels ist die eigene).
  Zeilen übernehmen die bisherige Spur mit gleichem Namen, sonst an gleicher Stelle (`matchTracks`), so bleiben IDs. Spuren
  ohne Steine stehen nicht im Code, sie bleiben und rücken ans Ende. Annahmen (vom Inhaber zu bestätigen): der Rahmen gilt für
  alle Szenen und wird nicht in Szenen gespeichert; im Arrangement ist die Code-Ansicht nur lesbar. Kommentare zwischen den
  Einträgen des Stapels gehen verloren, ausser einem Namen direkt vor dem Eintrag. `test:strudel` prüft fremden Code mit Rahmen und
  rohem Eintrag.
- **Klangliste aus Strudels Quellen** (`npm run gen:sounds`, `scripts/strudel-sounds.mjs`, `domain/sounds.generated.ts`).
  Das Skript liest die Adressen der Sample-Listen aus dem Prebake von `@strudel/repl` und lädt sie (braucht Netz), dazu Synths,
  Rauschen und ZZFX aus dem Quelltext von superdough. Nur `user`, `one`, `bus`, `bytebeat` sind ausgefiltert (klingen allein nicht).
  Dazu die Soundfonts (General MIDI, 125 Namen wie `gm_piano`, `gm_pad_warm`): die Schlüssel von `@strudel/soundfonts/gm.mjs`,
  die der Prebake mit `registerSoundfonts()` anmeldet (ohne Netz). Sie fehlten bis Ende November 2026: Strudel bot sie an, die
  Liste kannte sie nicht.
  Der Test prüft ohne Netz, dass Adressen, Synths und Soundfonts zum installierten Strudel passen, dass der Prebake die Soundfonts
  noch anmeldet und jeder Klang der Palette bekannt ist.
  **Nicht geprüft wird der Inhalt der Listen auf GitHub** (sie hängen am `main`-Zweig und können sich ändern): dafür
  `npm run gen:sounds` erneut laufen lassen. Anlass: Die frühere Liste aus dem Gedächtnis (nach Tidals vollem Dirt-Samples-Ordner)
  enthielt 64 Namen, die Strudel nicht kennt (`juno`, `808`, `bass` …); Strudel lädt von Dirt-Samples nur 9 Ordner.
  Welche Quellen das Klangrad ohne Suche zeigt, ist eine Auswahl in `sounds.ts` (`SOUND_GROUPS`): uzu-Drumkit, Synths, Rauschen,
  Dirt-Samples und Piano, Mridangam, VCSL, ZZFX. Die 683 Drum-Machine-Klänge und die Soundfonts nur über die Suche.
  Offen: Drum Machines als Wahl (`.bank()`), Soundfonts (`gm_…`, melodisch, noch nicht erfasst), unbekannte Klangnamen markieren.
- **Szenen** (`domain/scene.ts`, `state/scenes.svelte.ts`, `ui/SceneDock.svelte`): feste Leiste unten, zu Beginn zugeklappt (`session.dock`): dann nur
  die gewählte Szene in einer Zeile, Rückgängig und Übernehmen. Die Kante oben (`ui/EdgeToggle.svelte`, dieselbe wie unter der
  Leiste oben) oder ein Klick auf freie Stellen klappt sie auf: Szenen, Arrangement-Schalter, Arrangement. Es gibt immer
  mindestens eine Szene (am Anfang «Szene01» mit dem Startzustand) und genau eine ist gewählt (gelb umrandet). Eine Szene ist der
  ganze Zustand (alle Spuren samt Effekten, die globalen Effekte und das Tempo, als Kopie). «+ Szene» kopiert den aktuellen Zustand in eine neue Szene
  gleich hinter der gewählten und wählt sie (Name «Szene02» …, gleich markiert). Antippen wählt eine Szene und lädt sie (ersetzt
  Spuren und Tempo, IDs bleiben). Auch ungültiger Code wird gespeichert, die Szene ist schlicht der Arbeitsstand.
  Unten rechts ein geteilter Knopf: links die Aktion, rechts (▾) die Wahl «Manuell» oder «Auto».
  «Auto» (Standard, `scenes.autoUpdate`): ein Effekt in `App.svelte` schreibt jede Änderung sofort in die gewählte
  Szene. «Manuell»: der Stein zeigt «geändert», «Übernehmen» schreibt hinein. Szene wählen oder «+ Szene» fragt dann
  nach (`SceneDock.svelte`): in die gewählte Szene übernehmen, nicht übernehmen (beim Wählen verworfen, die neue Szene
  bekommt sie trotzdem) oder abbrechen. Abweichung wird per JSON-Vergleich erkannt (`sameContent`). Die letzte Szene lässt sich nicht entfernen; fällt die
  gewählte weg, wird die Nachbarin geladen. Eigene Aufnahmen stecken nicht in der Szene, sie bleiben ohnehin in `sampleBank`.
  Offen: Persistenz (heute nur im Speicher, ein Pattern speichert nur die gewählte Szene, siehe Abschnitt 4, Punkt 4), Reihenfolge ändern, Bezug zu Undo/Redo (Punkt 3).
- **Arrangement** (`domain/arrangement.ts`, `state/arrangement.svelte.ts`, `ui/ArrangementRow.svelte`): Umschaltknopf (`aria-pressed`) in eigener
  Zeile unter den Szenen (Standard aus), nur aufgeklappt sichtbar; zugeklappt steht «Arrangement» neben der Szene. An: direkt darunter eine Zeile mit Abschnitten wie eine Steinreihe: oben der Szenenstein,
  darunter der grüne `!`-Knopf für die Zyklen (`Knob.svelte`, derselbe Drehknopf wie `ModSlot`, Stufen `TIMES_VALUES`
  1–16, nicht ausschaltbar). Szenen werden aus der Leiste nach unten hineingezogen (`tokenGestures` mit Ziel
  `ARRANGEMENT_LANE`, ohne Arrangement kein Ziehen: Option `drags`), Abschnitte darin verschoben; Antippen öffnet wie bei den Steinen ein Icon-Menü
  darüber (Szene bearbeiten, entfernen; fest am Fenster, weil die Zeile scrollt), doppelt antippen wählt die Szene. Der Code (`toArrangedProgram`) deklariert jede Szene als `const <Name> = stack(…)` (leer:
  `silence`) und endet mit `arrange([4, Szene01], [2, Szene02])`, ohne Abschnitt mit `silence`. Variablennamen aus dem
  Szenennamen (`sceneVariables`: ungültige Zeichen zu `_`, eindeutig, JS-Wörter und wichtige Strudel-Namen wie `s` mit `_`).
  Die gewählte Szene geht mit dem aktuellen Stand hinein (auch nicht übernommene Änderungen), die anderen wie gespeichert
  (Klammerfehler je Reihe weggelassen wie bei der angezeigten, `codeTracksOf`). Nur die Steine der gewählten Szene leuchten,
  weil kopierte Szenen dieselben Stein-IDs tragen. Tempo: das der gewählten Szene für alle (Strudel hat ein globales Tempo).
  Der Schalter bestimmt nur, was Leiste und Code-Ansicht zeigen (`arrangement.codeFull`/`codeDisplay`). Was klingt, bestimmt
  `session.playMode`: Play oben spielt die gewählte Szene, ▶ vor der Arrangement-Zeile das Arrangement (`playback.toggleArrangement`).
  Die beiden schliessen sich aus. ▶ hält Strudel an und startet neu, damit `arrange()` bei Zyklus 0 und damit beim ersten
  Abschnitt beginnt; Play oben wechselt ohne Neustart auf die Szene. Ausschalten des Schalters während das Arrangement spielt
  wechselt auf die Szene. Aus `session.cycle` ergeben sich Fortschritt (Ring um ▶) und laufender Abschnitt (`positionAt`).
  Mit echtem Strudel geprüft (`npm run test:strudel`). Offen: Tempo je Szene, Persistenz. Annahme: `session.cycle` zählt ab dem Start (so im Engine-Code, im Browser ungeprüft).
- **Stapel mit Komma** (`SoundToken.joined`, `joinsPrevious` in `types.ts`): ein Klangstein mit `joined` hängt am Klangstein
  davor, beide klingen gleichzeitig. Aufeinanderfolgende verbundene Steine schreibt `codegen` als `[bd, hh*2, cp?]`; jeder Stein
  behält Zufall und Wiederholung. Dargestellt waagrecht ohne Abstand (Ecken innen eckig). Jeder Stein bleibt einzeln bedienbar
  (bearbeiten, ersetzen, entfernen, verschieben). Einfügen zwischen zwei Steinen eines Stapels legt in den Stapel (`insertAt`),
  vor dem ersten oder nach dem letzten daneben; Entfernen des ersten macht den nächsten zum ersten. Ein Klammerpaar fasst immer
  den ganzen Stapel (`wrapSpan`, `wrapAt`), ein neues Paar mitten im Stapel trennt ihn. Ein Komma direkt nach einer Klammer gilt
  nicht und wird beim nächsten Bearbeiten entfernt. Rückweg aus Text: `[a, b*2?]` mit je einem Klang pro Teil wird ein Stapel,
  alles andere mit Komma (`[a b, c]`, `[a, b]*2`, `<a, b>`) bleibt ein roher Stein. Ganze Stapel lassen sich nicht auf einmal
  verschieben, Steine im Editor fügen nicht durch Verweilen an (nur aus dem Klangrad).
- **Bewusst weggelassen:** Euclid `(3,8)`, `,` zwischen Folgen (Polyphonie ganzer Folgen), `n()` ausserhalb relativer Notenspuren (Melodien mit Stufen gehen über `n(…).scale(…)`, siehe Notenspuren).

## 4. Offene Entscheidungen (für dich)

Jede mit Optionen. Keine Empfehlung festgelegt.

1. **Schnittstelle zur Kamera.** Wie kommt Erkennung in das Modell?
   a) Die Kamera liefert pro Bild eine komplette Spur und ersetzt `track.tokens` (GUI währenddessen nur lesend).
   b) Die Kamera erzeugt Bearbeitungsoperationen (`edit.ts`), das GUI bleibt gleichberechtigt.
   c) Eine `TokenSource`-Abstraktion mit Zusammenführungsregel.
   Dazu: Marker-ID oder je Würfelseite? Zeilen auf dem Tisch zu Spuren? Glättung über mehrere Bilder?
   Wem gehören Token-IDs (Marker-ID oder erzeugt)? Der Drehwinkel liefert die Raststufen (`indexForAngle`).
2. **Strudel-Anbindung.** Einzige Engine ist entschieden. Offen: Das Prebake aus `@strudel/repl` zieht auch CodeMirror, Hydra,
   MIDI und Soundfonts nach (die erste Wiedergabe lädt rund 1,5 MB, gzip rund 365 kB mehr als nötig). Alternativen: eigenes
   schlankes Prebake mit einem Test, der es gegen das Paket abgleicht, oder die Strudel-Website per iframe einbetten
   (garantiert gleicher Klang, aber kein Aufleuchten und kein Abspielkopf). Weiter offen: Offline-Betrieb (Samples selbst
   hosten), Hervorhebung bei sehr schnellen Mustern, AGPL.
   Hinweis: `@strudel/repl` entspricht der Website vermutlich, ist aber nicht dieselbe Datei wie das Prebake der Website.
3. **Zustandsverwaltung.** Singleton-Klassen mit Runes (jetzt), Svelte-Kontext, oder anderes? Undo/Redo?
   Mehrere Projekte?
   Heute: Undo (ohne Redo) als Schnappschüsse von Spuren und Tempo, je Szene ein Verlauf, nur im Speicher
   (`domain/undo.ts`, `state/history.svelte.ts`). Board-Anordnung, Code-Rahmen und Szenenliste sind nicht darin.
4. **Persistenz und Teilen.** Entschieden: Patterns im localStorage, je Pattern nur der Code-Text (siehe Abschnitt 3, «Patterns»).
   Offen: Szenen und Arrangement speichern (stehen nicht im Code), URL-Hash, IndexedDB für Aufnahmen (localStorage hat rund 5 MB),
   Export/Import als Datei.
5. **Umfang der Notation.** Euclid, `,` zwischen Folgen (Stapel einzelner Klänge sind drin), `bd:3`, `n()` mit Skalen, Zahlen als eigene Steine. Effekte pro Spur sind drin (Abschnitt 3).
6. **Text zu Steinen und Parser.** Jetzt: eigener Parser für Fehlerstelle und Gruppentiefe, Strudels Grammatik als Schiedsrichter.
   Ein vollständiger Wechsel auf Strudels Syntaxbaum wäre möglich (die Grammatik liefert Positionen), ersetzt aber vor allem
   den kleinen eigenen Parser und verlangt, Gruppentiefe und Fehlerstelle aus dem Baum abzuleiten. Die Rückrichtung
   (Text zu Steinen) ist entschieden und nutzt bereits Strudels Syntaxbaum (siehe Abschnitt 3).
   Weiter offen: ein am Stein ausgerichteter Abspielkopf. Dafür brauchte es die Zeitspanne jedes Steins im Zyklus. Sie lässt
   sich aus den Ereignissen von Strudel (`hap.whole`) oder aus dem Baum ableiten.
7. **Layout.** Ganzer Bildschirm mit fester Leiste und die Arbeitsfläche mit Punkteraster sind entschieden (Abschnitt 3). Offen: Umbruch der Steine (jetzt) oder vertikal, vor allem auf dem Handy. Tastatur- und Screenreader-Bedienung (Verschieben auf der Fläche geht nur mit Zeiger).
   Die Lage steht als Sammelkommentar im Code (Abschnitt 3); wo der Code selbst bleibt, gehört zu Punkt 4.
8. **Fehlerverhalten.** Spur mit Klammerfehler bleibt stumm (jetzt). Alternativen: gültigen Teil spielen,
   Klammern automatisch ergänzen.
9. **Build und Hosting.** Statisch, https wegen Mikrofon, PWA/offline, Lizenzfrage (AGPL) und SRF-Veröffentlichung.
10. **Tests.** Domäne ist abgedeckt. UI-Tests, E2E (z. B. Playwright), Kamera-Tests mit aufgezeichneten Bildern, CI.
11. **Sprache.** Deutsche Texte stehen fest im Code (`ui/messages.ts`, Komponenten). i18n ja oder nein.
12. **Restliche Strudel-Befehle.** Musterbefehle mit höchstens einem Wert sind Boxen (Abschnitt 3). Ziel: möglichst alle Befehle
   irgendwo unterbringen. Bis dahin werden Zeilen mit diesen Befehlen beim Lesen von Code zu Spuren mit rohem Code.
   Paramlocks (Abschnitt 3) sind ein erster Fall mehrerer Werte je Stein: Teile mit Doppelpunkt, übereinander gezeigt.
   a) **Mehrere Werte:** `euclid(3, 8)`, `euclidRot`, `euclidLegato`, `euclidish`, `range`, `rangex`, `compress`, `focus`, `zoom`,
   `bite`, `swingBy`, `echo`, `stut`, `ribbon`, `slice`/`splice` (als Effekt), `loopAtCps`. Optionen: eine Box mit einer Wertreihe je
   Wert (Modell: `Effect.tokens` wird eine Liste von Reihen), oder je Wert eine eigene Box, oder für Euclid die Mini-Notation `bd(3,8)` (Punkt 5).
   b) **Funktionen als Wert:** `jux(rev)`, `off(1/8, x => x.add(7))`, `every`/`firstOf`/`lastOf`, `sometimes`, `often` …, `when`,
   `within`, `chunk`, `inside`/`outside`, `superimpose`, `plyWith`, `echoWith`, `arpWith`, `filter`. Optionen: Boxen, die andere Boxen
   enthalten (`jux` mit einer `rev`-Box darin), oder eine feste Auswahl häufiger Formen (`jux(rev)`, `every(n, fast(2))`).
   c) **Weiteres:** `pick`/`inhabit` (Nachschlagen in einer Liste von Mustern), Akkorde und `voicing` (`chord` ist bisher ein
   Nicht-Effekt), `n()` mit Skalen (Punkt 5), Rechnen mit Zahlen (`round`, `floor` … in der Mini-Notation wie `add`).

## 5. Bekannte Lücken und ungeprüfte Annahmen

- **Nie im Browser getestet.** Gebaut, typgeprüft, Domäne und Text-Umwandlung mit 17 Unit-Tests, die Strudel-Zuordnung und der Parser-Abgleich mit
  einem eigenen Skript geprüft, Dev-Server liefert die App aus. Gesten (Zeiger, Doppeltippen), Audio, Sample-Laden und Mikrofon sind
  nicht durch Tests abgedeckt, besonders auf iOS/Safari. Ob die App wirklich genauso klingt wie strudel.cc, ist
  nicht geprüft. Vergleich: in beiden Konsolen `Object.keys(soundMap.get()).length` und `soundMap.get().bd?.data`.
- **Zuordnung Strudel-Ereignis zu Stein ist mit echtem Strudel geprüft** (`npm run test:strudel`, läuft ohne Browser und
  ohne Samples): 68 Ereignisse über vier Zyklen mit `*`, `!`, `@`, `[ ]`, `< >`, `{ }%4` und Namen mit Ziffern wurden korrekt zugeordnet.
  Nicht geprüft ist das zeitliche Aufleuchten im Browser, ebenso `scheduler.now()` für den Abspielkopf (aus dem Quelltext
  von `@strudel/core` übernommen, nicht ausgeführt).
- **Eingebettete Aufnahmen in Strudel unverifiziert.** `samples({ name: 'data:audio/wav;base64,…' })` sollte
  funktionieren, wurde aber nicht getestet. Lange Codes passen nicht mehr in den `strudel.cc`-Link.
- **Mikrofon in eingebetteten Seiten** kann gesperrt sein. Hier wirkt als Ersatz «Datei laden».
- **Strudel-Start:** Das Laden (Repl und Prebake) muss abgewartet werden, bevor `evaluate` funktioniert (so umgesetzt). Schlägt das Laden
  der Klangquellen fehl, startet Strudel trotzdem und die Seite nennt den Fehler.
- **Aufnahme:** Das Mikrofon gibt es nur über https oder localhost; über eine Netzwerkadresse (`http://192.168…`) meldet die App
  das jetzt ausdrücklich. Aufnahmeformat wird gewählt (webm/opus, sonst mp4 für Safari), Dekodieren mit Rückfall auf einen
  AudioContext. Im Browser ungeprüft; Fehler stehen mit der Meldung des Browsers in der Konsole (`Aufnahme`).

## 6. Semantik-Referenz (so versteht Strudel den erzeugten Code)

| Notation | Bedeutung |
|---|---|
| `a b c` | gleich lange Schritte |
| `a*2` | im Schritt doppelt so schnell |
| `a*0.5` | über zwei Zyklen gestreckt |
| `a!2` | zwei Schritte, jeder mit `a` |
| `[a b]` | Gruppe teilt sich einen Schritt |
| `<a b>` | pro Zyklus ein Element |
| `{a b c}%4` | Polymeter: die Folge läuft mit 4 Schritten pro Zyklus weiter (ohne `%` wie `[a b c]`) |
| `a@3` | Schritt hat dreifaches Gewicht (länger als die anderen), `a@0.5` halb so lang |
| `a?0.3` | fällt mit 30 % Wahrscheinlichkeit aus (`?` allein = 50 %), Strudel nutzt dafür ein festes Zufallsmuster |
| `~` | Pause |
