import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ALL_SOUNDS, QUICK_SOUNDS, SOUND_GROUPS, SOUND_HOMES, SOUND_SOURCES, isSoundName, searchSounds, splitVariant, stepVariant } from './sounds.ts';
// @ts-expect-error reines JavaScript ohne Typen
import { prebakeHasSoundfonts, prebakeUrls, soundfontSource, sourceId, synthSources } from '../../../scripts/strudel-sounds.mjs';

// Ohne Netz: Ob sich der Inhalt der Sample-Listen auf GitHub geändert hat, prüft nur `npm run gen:sounds`.
test('sounds: die erzeugte Liste nutzt dieselben Quellen wie das installierte Prebake (sonst npm run gen:sounds)', () => {
  const urls = SOUND_SOURCES.filter((s) => s.url !== null).map((s) => s.url);
  assert.deepEqual(urls, prebakeUrls());
  assert.deepEqual(
    SOUND_SOURCES.filter((s) => s.url !== null).map((s) => s.id),
    (prebakeUrls() as string[]).map(sourceId),
  );
});

test('sounds: Synths, Rauschen und ZZFX passen zum installierten superdough (sonst npm run gen:sounds)', () => {
  const ids = new Set(['synth', 'noise', 'zzfx']);
  assert.deepEqual(
    SOUND_SOURCES.filter((s) => ids.has(s.id)),
    synthSources(),
  );
});

test('sounds: Soundfonts (gm_…) passen zu @strudel/soundfonts und der Prebake meldet sie an (sonst npm run gen:sounds)', async () => {
  assert.ok(prebakeHasSoundfonts(), 'Prebake ruft registerSoundfonts() nicht mehr auf');
  assert.deepEqual(SOUND_SOURCES.find((s) => s.id === 'soundfonts'), await soundfontSource());
  assert.ok(ALL_SOUNDS.has('gm_pad_warm'));
});

test('sounds: jede Quelle ohne Adresse kommt aus superdough oder den Soundfonts', () => {
  assert.deepEqual(
    SOUND_SOURCES.filter((s) => s.url === null).map((s) => s.id),
    ['synth', 'noise', 'zzfx', 'soundfonts'],
  );
});

test('sounds: jeder Klang der Palette und der Schnellauswahl ist Strudel bekannt', () => {
  for (const [group, names] of SOUND_GROUPS) {
    assert.ok(names.length > 0, `Gruppe ${group} ist leer`);
    for (const n of names) assert.ok(n === '~' || ALL_SOUNDS.has(n), `${group}: ${n}`);
  }
  for (const n of QUICK_SOUNDS) assert.ok(n === '~' || ALL_SOUNDS.has(n), n);
});

test('sounds: Namen, die Strudel nicht kennt, sind nicht dabei', () => {
  for (const n of ['juno', '808', 'bass', 'arpy', 'noise', 'superpiano']) assert.ok(!ALL_SOUNDS.has(n), n);
  for (const n of ['bd', 'sd', 'hh', 'casio', 'piano', 'white', 'supersaw']) assert.ok(ALL_SOUNDS.has(n), n);
});

test('sounds: getippte Klangnamen, unbekannte und Varianten erlaubt, sonstige Mini-Notation nicht', () => {
  for (const n of ['bd', 'gm_piano', 'rec1', 'AkaiLinn_bd', 'unbekannt', 'bd:3', 'rec1:12']) assert.ok(isSoundName(n), n);
  for (const n of ['', '~', '~:1', 'bd:', 'bd:x', 'bd:1:2', 'bd:-1', 'bd*2', '1bd', 'bd sd', '[bd']) assert.ok(!isSoundName(n), n);
  for (const n of ALL_SOUNDS) assert.ok(isSoundName(n), n);
});

test('sounds: Name und Variante', () => {
  assert.deepEqual(splitVariant('bd:3'), { name: 'bd', variant: 3 });
  assert.deepEqual(splitVariant('bd'), { name: 'bd', variant: 0 });
  assert.deepEqual(splitVariant('gm_piano:0'), { name: 'gm_piano', variant: 0 });
});

test('sounds: −/+ zählen die Variante, nicht unter 0', () => {
  assert.equal(stepVariant('bd', 1), 'bd:1');
  assert.equal(stepVariant('bd:1', 1), 'bd:2');
  assert.equal(stepVariant('bd:2', -1), 'bd:1');
  assert.equal(stepVariant('bd:1', -1), 'bd');
  assert.equal(stepVariant('bd', -1), 'bd');
  assert.equal(stepVariant('bd:0', 1), 'bd:1');
  assert.equal(stepVariant('~', 1), '~');
  assert.equal(stepVariant('bd*2', 1), 'bd*2');
});

test('sounds: jeder Klang hat genau ein Zuhause, zuerst die Gruppen der Palette, dann übrige Quellen unter ihrer Kennung', () => {
  const all = SOUND_HOMES.flatMap(([, names]) => names);
  assert.equal(new Set(all).size, all.length, 'ein Name in zwei Gruppen');
  assert.deepEqual(new Set(all), ALL_SOUNDS);
  const labels = SOUND_HOMES.map(([label]) => label);
  const palette = SOUND_GROUPS.map(([label]) => label).filter((l) => l !== 'Pause');
  assert.deepEqual(labels.slice(0, palette.length), palette);
  assert.ok(!labels.includes('Pause'));
});

test('sounds: Suche gruppiert nach Zuhause, mit Obergrenze, leer ohne Suchtext', () => {
  assert.deepEqual(searchSounds('  '), []);
  const home = (name: string) => SOUND_HOMES.find(([, names]) => names.includes(name))?.[0];
  const hits = searchSounds('BD');
  for (const [label, names] of hits) for (const n of names) {
    assert.equal(home(n), label, n);
    assert.ok(n.toLowerCase().includes('bd'), n);
  }
  assert.ok(hits.some(([, names]) => names.includes('bd')));
  // Reihenfolge der Gruppen wie im Zuhause
  const order = SOUND_HOMES.map(([label]) => label);
  const idx = hits.map(([label]) => order.indexOf(label));
  assert.deepEqual(idx, [...idx].sort((a, b) => a - b));
  assert.equal(searchSounds('bd', 5).flatMap(([, n]) => n).length, 5);
});
