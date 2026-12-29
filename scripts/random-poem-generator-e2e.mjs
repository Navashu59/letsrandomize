#!/usr/bin/env node
/**
 * Dataset, CMUdict, SEO, product, copy/share, accessibility, and dual-viewport
 * checks for /tools/random-poem-generator/.
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const PUBLIC = path.join(ROOT, 'public');
const PAGE = '/tools/random-poem-generator/';
const CANONICAL = 'https://letsrandomize.org/tools/random-poem-generator/';
const TITLE = 'Random Poem Generator – Haiku, Couplets, Free Verse & Quatrains';
const DESCRIPTION = 'Generate random poems in one click. Choose 5-7-5 haiku-style verses, rhyming couplets, free verse, or rhyming quatrains. Free, ad-free, and no login required.';
const H1 = 'Random Poem Generator';
const USAGE_FAQ = 'The poems are assembled from original text written specifically for this generator. Your use of generated output is governed by our Terms of Service.';
const PRIVACY_FAQ = 'No AI service is used to generate your poems. Poem generation happens in your browser, and poem text is not included in usage analytics. The website may collect general tool usage statistics.';
const GA_HOST = /google-analytics\.com|googletagmanager\.com|analytics\.google\.com|doubleclick\.net/i;
const BASELINE = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts/baselines/random-poem-generator-seo.json'), 'utf8'));
const ASSET_VERSIONS = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts/baselines/asset-versions.json'), 'utf8'));
const PROVENANCE_PATH = path.join(ROOT, 'scripts/baselines/random-poem-generator-provenance.json');
const LICENSE_PATH = path.join(ROOT, 'scripts/baselines/CMUdict-LICENSE');
const CMUDICT_SOURCE = 'https://svn.code.sf.net/p/cmusphinx/code/trunk/cmudict/cmudict-0.7b';
const CMUDICT_VERSION = 'cmudict-0.7b';
const CMUDICT_SHA256 = '209a8b4cd265013e96f4658632a9878103b0c5abf62b50d4ef3ae1be226b29e4';
const CMUDICT = {
  "a": [
    "AH0",
    "EY1"
  ],
  "above": [
    "AH0 B AH1 V"
  ],
  "afternoon": [
    "AE2 F T ER0 N UW1 N"
  ],
  "again": [
    "AH0 G EH1 N",
    "AH0 G EY1 N"
  ],
  "air": [
    "EH1 R"
  ],
  "all": [
    "AO1 L"
  ],
  "alone": [
    "AH0 L OW1 N"
  ],
  "and": [
    "AH0 N D",
    "AE1 N D"
  ],
  "appear": [
    "AH0 P IH1 R"
  ],
  "at": [
    "AE1 T"
  ],
  "away": [
    "AH0 W EY1"
  ],
  "bank": [
    "B AE1 NG K"
  ],
  "basket": [
    "B AE1 S K AH0 T"
  ],
  "beads": [
    "B IY1 D Z"
  ],
  "beans": [
    "B IY1 N Z"
  ],
  "beds": [
    "B EH1 D Z"
  ],
  "bees": [
    "B IY1 Z"
  ],
  "beetle": [
    "B IY1 T AH0 L"
  ],
  "before": [
    "B IH0 F AO1 R",
    "B IY2 F AO1 R"
  ],
  "bench": [
    "B EH1 N CH"
  ],
  "bend": [
    "B EH1 N D"
  ],
  "blade": [
    "B L EY1 D"
  ],
  "blooms": [
    "B L UW1 M Z"
  ],
  "board": [
    "B AO1 R D"
  ],
  "boards": [
    "B AO1 R D Z"
  ],
  "boat": [
    "B OW1 T"
  ],
  "boot": [
    "B UW1 T"
  ],
  "both": [
    "B OW1 TH"
  ],
  "bowl": [
    "B OW1 L"
  ],
  "bread": [
    "B R EH1 D"
  ],
  "brim": [
    "B R IH1 M"
  ],
  "broom": [
    "B R UW1 M"
  ],
  "broth": [
    "B R AO1 TH"
  ],
  "brown": [
    "B R AW1 N"
  ],
  "brush": [
    "B R AH1 SH"
  ],
  "by": [
    "B AY1"
  ],
  "call": [
    "K AO1 L"
  ],
  "can": [
    "K AE1 N",
    "K AH0 N"
  ],
  "care": [
    "K EH1 R"
  ],
  "cease": [
    "S IY1 S"
  ],
  "checks": [
    "CH EH1 K S"
  ],
  "chips": [
    "CH IH1 P S"
  ],
  "chisel": [
    "CH IH1 Z AH0 L"
  ],
  "clamp": [
    "K L AE1 M P"
  ],
  "clay": [
    "K L EY1"
  ],
  "clean": [
    "K L IY1 N"
  ],
  "clears": [
    "K L IH1 R Z"
  ],
  "clicks": [
    "K L IH1 K S"
  ],
  "climb": [
    "K L AY1 M"
  ],
  "climbs": [
    "K L AY1 M Z"
  ],
  "cloth": [
    "K L AO1 TH"
  ],
  "clouds": [
    "K L AW1 D Z"
  ],
  "cools": [
    "K UW1 L Z"
  ],
  "counter": [
    "K AW1 N T ER0"
  ],
  "crosses": [
    "K R AO1 S IH0 Z"
  ],
  "crumbs": [
    "K R AH1 M Z"
  ],
  "crust": [
    "K R AH1 S T"
  ],
  "curl": [
    "K ER1 L"
  ],
  "curls": [
    "K ER1 L Z"
  ],
  "dark": [
    "D AA1 R K"
  ],
  "dart": [
    "D AA1 R T"
  ],
  "day": [
    "D EY1"
  ],
  "dew": [
    "D UW1"
  ],
  "dim": [
    "D IH1 M"
  ],
  "dirt": [
    "D ER1 T"
  ],
  "do": [
    "D UW1"
  ],
  "dock": [
    "D AA1 K"
  ],
  "door": [
    "D AO1 R"
  ],
  "dough": [
    "D OW1"
  ],
  "drift": [
    "D R IH1 F T"
  ],
  "drink": [
    "D R IH1 NG K"
  ],
  "drops": [
    "D R AA1 P S"
  ],
  "dry": [
    "D R AY1"
  ],
  "ducks": [
    "D AH1 K S"
  ],
  "dusk": [
    "D AH1 S K"
  ],
  "dust": [
    "D AH1 S T"
  ],
  "edge": [
    "EH1 JH"
  ],
  "face": [
    "F EY1 S"
  ],
  "fade": [
    "F EY1 D"
  ],
  "faint": [
    "F EY1 N T"
  ],
  "fair": [
    "F EH1 R"
  ],
  "fall": [
    "F AO1 L",
    "F AA1 L"
  ],
  "feed": [
    "F IY1 D"
  ],
  "fence": [
    "F EH1 N S"
  ],
  "fills": [
    "F IH1 L Z"
  ],
  "fine": [
    "F AY1 N"
  ],
  "flash": [
    "F L AE1 SH"
  ],
  "flesh": [
    "F L EH1 SH"
  ],
  "floor": [
    "F L AO1 R"
  ],
  "for": [
    "F AO1 R",
    "F ER0",
    "F R ER0"
  ],
  "frame": [
    "F R EY1 M"
  ],
  "frogs": [
    "F R AA1 G Z"
  ],
  "from": [
    "F R AH1 M"
  ],
  "gate": [
    "G EY1 T"
  ],
  "glass": [
    "G L AE1 S"
  ],
  "gleam": [
    "G L IY1 M"
  ],
  "glide": [
    "G L AY1 D"
  ],
  "glow": [
    "G L OW1"
  ],
  "glows": [
    "G L OW1 Z"
  ],
  "glue": [
    "G L UW1"
  ],
  "goes": [
    "G OW1 Z"
  ],
  "good": [
    "G UH1 D",
    "G IH0 D"
  ],
  "grain": [
    "G R EY1 N"
  ],
  "green": [
    "G R IY1 N"
  ],
  "grips": [
    "G R IH1 P S"
  ],
  "groans": [
    "G R OW1 N Z"
  ],
  "grow": [
    "G R OW1"
  ],
  "grown": [
    "G R OW1 N"
  ],
  "grows": [
    "G R OW1 Z"
  ],
  "hand": [
    "HH AE1 N D"
  ],
  "hang": [
    "HH AE1 NG"
  ],
  "heads": [
    "HH EH1 D Z"
  ],
  "heat": [
    "HH IY1 T"
  ],
  "heron": [
    "HH EH1 R AH0 N"
  ],
  "hidden": [
    "HH IH1 D AH0 N"
  ],
  "hide": [
    "HH AY1 D"
  ],
  "high": [
    "HH AY1"
  ],
  "hills": [
    "HH IH1 L Z"
  ],
  "hiss": [
    "HH IH1 S"
  ],
  "holds": [
    "HH OW1 L D Z"
  ],
  "home": [
    "HH OW1 M"
  ],
  "hook": [
    "HH UH1 K"
  ],
  "hops": [
    "HH AA1 P S"
  ],
  "hose": [
    "HH OW1 Z"
  ],
  "hums": [
    "HH AH1 M Z"
  ],
  "hung": [
    "HH AH1 NG"
  ],
  "i": [
    "AY1"
  ],
  "in": [
    "IH0 N",
    "IH1 N"
  ],
  "inland": [
    "IH1 N L AE2 N D"
  ],
  "jam": [
    "JH AE1 M"
  ],
  "jar": [
    "JH AA1 R"
  ],
  "juice": [
    "JH UW1 S"
  ],
  "kettle": [
    "K EH1 T AH0 L"
  ],
  "knife": [
    "N AY1 F"
  ],
  "lamp": [
    "L AE1 M P"
  ],
  "land": [
    "L AE1 N D"
  ],
  "lane": [
    "L EY1 N"
  ],
  "last": [
    "L AE1 S T"
  ],
  "late": [
    "L EY1 T"
  ],
  "lead": [
    "L EH1 D",
    "L IY1 D"
  ],
  "leaf": [
    "L IY1 F"
  ],
  "lean": [
    "L IY1 N"
  ],
  "leans": [
    "L IY1 N Z"
  ],
  "leaves": [
    "L IY1 V Z"
  ],
  "lid": [
    "L IH1 D"
  ],
  "lifts": [
    "L IH1 F T S"
  ],
  "light": [
    "L AY1 T"
  ],
  "line": [
    "L AY1 N"
  ],
  "long": [
    "L AO1 NG"
  ],
  "look": [
    "L UH1 K"
  ],
  "lost": [
    "L AO1 S T"
  ],
  "low": [
    "L OW1"
  ],
  "made": [
    "M EY1 D"
  ],
  "marked": [
    "M AA1 R K T"
  ],
  "marsh": [
    "M AA1 R SH"
  ],
  "minnows": [
    "M IH1 N OW0 Z"
  ],
  "mint": [
    "M IH1 N T"
  ],
  "moss": [
    "M AO1 S"
  ],
  "moths": [
    "M AO1 TH S"
  ],
  "moves": [
    "M UW1 V Z"
  ],
  "mud": [
    "M AH1 D"
  ],
  "mug": [
    "M AH1 G"
  ],
  "mulch": [
    "M AH1 L CH"
  ],
  "my": [
    "M AY1"
  ],
  "nail": [
    "N EY1 L"
  ],
  "nails": [
    "N EY1 L Z"
  ],
  "near": [
    "N IH1 R"
  ],
  "neat": [
    "N IY1 T"
  ],
  "need": [
    "N IY1 D"
  ],
  "night": [
    "N AY1 T"
  ],
  "noon": [
    "N UW1 N"
  ],
  "oak": [
    "OW1 K"
  ],
  "off": [
    "AO1 F"
  ],
  "oil": [
    "OY1 L"
  ],
  "on": [
    "AA1 N",
    "AO1 N"
  ],
  "one": [
    "W AH1 N",
    "HH W AH1 N"
  ],
  "onions": [
    "AH1 N Y AH0 N Z"
  ],
  "outlines": [
    "AW1 T L AY2 N Z"
  ],
  "pace": [
    "P EY1 S"
  ],
  "packed": [
    "P AE1 K T"
  ],
  "pail": [
    "P EY1 L"
  ],
  "pale": [
    "P EY1 L"
  ],
  "palms": [
    "P AA1 M Z",
    "P AA1 L M Z"
  ],
  "pan": [
    "P AE1 N"
  ],
  "pane": [
    "P EY1 N"
  ],
  "past": [
    "P AE1 S T"
  ],
  "path": [
    "P AE1 TH"
  ],
  "peach": [
    "P IY1 CH"
  ],
  "peas": [
    "P IY1 Z"
  ],
  "piece": [
    "P IY1 S"
  ],
  "place": [
    "P L EY1 S"
  ],
  "plane": [
    "P L EY1 N"
  ],
  "plate": [
    "P L EY1 T"
  ],
  "plates": [
    "P L EY1 T S"
  ],
  "pool": [
    "P UW1 L"
  ],
  "posts": [
    "P OW1 S T S"
  ],
  "pot": [
    "P AA1 T"
  ],
  "prize": [
    "P R AY1 Z"
  ],
  "pulls": [
    "P UH1 L Z"
  ],
  "rack": [
    "R AE1 K"
  ],
  "rail": [
    "R EY1 L"
  ],
  "rain": [
    "R EY1 N"
  ],
  "rake": [
    "R EY1 K"
  ],
  "rattles": [
    "R AE1 T AH0 L Z"
  ],
  "red": [
    "R EH1 D"
  ],
  "reeds": [
    "R IY1 D Z"
  ],
  "rest": [
    "R EH1 S T"
  ],
  "rests": [
    "R EH1 S T S"
  ],
  "ribbon": [
    "R IH1 B AH0 N"
  ],
  "right": [
    "R AY1 T"
  ],
  "rim": [
    "R IH1 M"
  ],
  "ring": [
    "R IH1 NG"
  ],
  "rings": [
    "R IH1 NG Z"
  ],
  "ripe": [
    "R AY1 P"
  ],
  "ripples": [
    "R IH1 P AH0 L Z"
  ],
  "rise": [
    "R AY1 Z"
  ],
  "robin": [
    "R AA1 B AH0 N",
    "R AA1 B IH0 N"
  ],
  "root": [
    "R UW1 T"
  ],
  "roots": [
    "R UW1 T S"
  ],
  "rope": [
    "R OW1 P"
  ],
  "rung": [
    "R AH1 NG"
  ],
  "said": [
    "S EH1 D"
  ],
  "salt": [
    "S AO1 L T"
  ],
  "sank": [
    "S AE1 NG K"
  ],
  "sawdust": [
    "S AO1 D AH2 S T"
  ],
  "scrapes": [
    "S K R EY1 P S"
  ],
  "screen": [
    "S K R IY1 N"
  ],
  "seam": [
    "S IY1 M"
  ],
  "seat": [
    "S IY1 T"
  ],
  "seed": [
    "S IY1 D"
  ],
  "shade": [
    "SH EY1 D"
  ],
  "shale": [
    "SH EY1 L"
  ],
  "shavings": [
    "SH EY1 V IH0 NG Z"
  ],
  "shed": [
    "SH EH1 D"
  ],
  "sheen": [
    "SH IY1 N"
  ],
  "shines": [
    "SH AY1 N Z"
  ],
  "shoe": [
    "SH UW1"
  ],
  "shop": [
    "SH AA1 P"
  ],
  "shore": [
    "SH AO1 R"
  ],
  "should": [
    "SH UH1 D"
  ],
  "shut": [
    "SH AH1 T"
  ],
  "side": [
    "S AY1 D"
  ],
  "sight": [
    "S AY1 T"
  ],
  "sing": [
    "S IH1 NG"
  ],
  "sink": [
    "S IH1 NG K"
  ],
  "sleeves": [
    "S L IY1 V Z"
  ],
  "slips": [
    "S L IH1 P S"
  ],
  "slow": [
    "S L OW1"
  ],
  "smooths": [
    "S M UW1 DH Z"
  ],
  "snail": [
    "S N EY1 L"
  ],
  "snap": [
    "S N AE1 P"
  ],
  "soil": [
    "S OY1 L"
  ],
  "song": [
    "S AO1 NG"
  ],
  "soon": [
    "S UW1 N"
  ],
  "sounds": [
    "S AW1 N D Z",
    "S AW1 N Z"
  ],
  "sparrow": [
    "S P EH1 R OW0"
  ],
  "speed": [
    "S P IY1 D"
  ],
  "spins": [
    "S P IH1 N Z"
  ],
  "splits": [
    "S P L IH1 T S"
  ],
  "spoon": [
    "S P UW1 N"
  ],
  "square": [
    "S K W EH1 R"
  ],
  "squash": [
    "S K W AA1 SH"
  ],
  "stack": [
    "S T AE1 K"
  ],
  "stakes": [
    "S T EY1 K S"
  ],
  "stands": [
    "S T AE1 N D Z"
  ],
  "stay": [
    "S T EY1"
  ],
  "steam": [
    "S T IY1 M"
  ],
  "steel": [
    "S T IY1 L"
  ],
  "stew": [
    "S T UW1"
  ],
  "still": [
    "S T IH1 L"
  ],
  "stills": [
    "S T IH1 L Z"
  ],
  "stone": [
    "S T OW1 N"
  ],
  "stones": [
    "S T OW1 N Z"
  ],
  "stool": [
    "S T UW1 L"
  ],
  "stored": [
    "S T AO1 R D"
  ],
  "stream": [
    "S T R IY1 M"
  ],
  "takes": [
    "T EY1 K S"
  ],
  "tap": [
    "T AE1 P"
  ],
  "taps": [
    "T AE1 P S"
  ],
  "the": [
    "DH AH0",
    "DH AH1",
    "DH IY0"
  ],
  "their": [
    "DH EH1 R"
  ],
  "then": [
    "DH EH1 N"
  ],
  "thin": [
    "TH IH1 N"
  ],
  "thread": [
    "TH R EH1 D"
  ],
  "through": [
    "TH R UW1"
  ],
  "thyme": [
    "TH AY1 M"
  ],
  "ticks": [
    "T IH1 K S"
  ],
  "time": [
    "T AY1 M"
  ],
  "tin": [
    "T IH1 N"
  ],
  "to": [
    "T UW1",
    "T IH0",
    "T AH0"
  ],
  "toil": [
    "T OY1 L"
  ],
  "tools": [
    "T UW1 L Z"
  ],
  "touch": [
    "T AH1 CH"
  ],
  "treat": [
    "T R IY1 T"
  ],
  "true": [
    "T R UW1"
  ],
  "trust": [
    "T R AH1 S T"
  ],
  "turns": [
    "T ER1 N Z"
  ],
  "twice": [
    "T W AY1 S"
  ],
  "up": [
    "AH1 P"
  ],
  "vine": [
    "V AY1 N"
  ],
  "vines": [
    "V AY1 N Z"
  ],
  "vise": [
    "V AY1 S"
  ],
  "wait": [
    "W EY1 T"
  ],
  "waits": [
    "W EY1 T S"
  ],
  "wakes": [
    "W EY1 K S"
  ],
  "wall": [
    "W AO1 L"
  ],
  "warm": [
    "W AO1 R M"
  ],
  "warms": [
    "W AO1 R M Z"
  ],
  "wasp": [
    "W AA1 S P"
  ],
  "water": [
    "W AO1 T ER0"
  ],
  "watering": [
    "W AO1 T ER0 IH0 NG"
  ],
  "wet": [
    "W EH1 T"
  ],
  "whole": [
    "HH OW1 L"
  ],
  "wide": [
    "W AY1 D"
  ],
  "willow": [
    "W IH1 L OW2"
  ],
  "wipes": [
    "W AY1 P S"
  ],
  "within": [
    "W IH0 DH IH1 N",
    "W IH0 TH IH1 N"
  ],
  "wood": [
    "W UH1 D"
  ],
  "wooden": [
    "W UH1 D AH0 N"
  ],
  "work": [
    "W ER1 K"
  ],
  "wrench": [
    "R EH1 N CH"
  ],
  "yet": [
    "Y EH1 T"
  ]
};
const FORM_NAMES = {
  haiku: 'English 5-7-5 Haiku-Style',
  couplet: 'Rhyming Couplets',
  free: 'Free Verse',
  quatrain: 'Rhyming Quatrain'
};
const LINE_COUNTS = {
  haiku: { short: 3, medium: 6, long: 9 },
  couplet: { short: 2, medium: 6, long: 10 },
  free: { short: 4, medium: 8, long: 12 },
  quatrain: { short: 4, medium: 8, long: 12 }
};
const UNIT_COUNTS = {
  haiku: { short: 1, medium: 2, long: 3 },
  couplet: { short: 1, medium: 3, long: 5 },
  free: { short: 1, medium: 2, long: 3 },
  quatrain: { short: 1, medium: 2, long: 3 }
};
const FORBIDDEN_HAIKU = new Set(['fire','hour','flower','every','poem','power','tower','tired','quiet','evening','different','memory']);
const LEGACY_MARKERS = [
  'An old silent pond',
  'I have eaten',
  'the plums',
  'Shall I compare thee',
  'Because I could not stop for Death',
  'Tyger Tyger',
  'O Captain! my Captain',
  'True wit is nature',
  'Hope springs eternal',
  'Classic Style'
];

function contentType(filePath) {
  if (filePath.endsWith('.html')) return 'text/html; charset=utf-8';
  if (filePath.endsWith('.css')) return 'text/css; charset=utf-8';
  if (filePath.endsWith('.js')) return 'application/javascript; charset=utf-8';
  if (filePath.endsWith('.svg')) return 'image/svg+xml';
  if (filePath.endsWith('.png')) return 'image/png';
  if (filePath.endsWith('.ico')) return 'image/x-icon';
  return 'application/octet-stream';
}

function startServer() {
  const server = http.createServer((req, res) => {
    let urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
    if (urlPath.endsWith('/')) urlPath += 'index.html';
    const filePath = path.normalize(path.join(PUBLIC, urlPath));
    if (!filePath.startsWith(PUBLIC) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }
    res.writeHead(200, { 'Content-Type': contentType(filePath) });
    fs.createReadStream(filePath).pipe(res);
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve({ server, base: 'http://127.0.0.1:' + server.address().port }));
  });
}

function decodeSeoText(value) {
  return String(value)
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

function extractSeo(html) {
  const title = (html.match(/<title>([\s\S]*?)<\/title>/i) || [])[1] || '';
  const description = (html.match(/<meta\s+name="description"\s+content="([^"]*)"/i) || [])[1] || '';
  const canonical = (html.match(/<link\s+rel="canonical"\s+href="([^"]*)"/i) || [])[1] || '';
  const h1 = [...html.matchAll(/<h1\b[^>]*>([\s\S]*?)<\/h1>/gi)].map((m) => m[1].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim());
  const jsonLd = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/gi)].map((m) => m[1].trim());
  return { title, description, canonical, h1, jsonLd };
}

function extractSequences(html) {
  const start = html.indexOf('var POEM_SEQUENCES');
  const end = html.indexOf('var styleSelect');
  assert.ok(start !== -1 && end !== -1, 'POEM_SEQUENCES block missing');
  const ctx = {};
  vm.runInNewContext(html.slice(start, end) + '\nthis.POEM_SEQUENCES = POEM_SEQUENCES;', ctx);
  return JSON.parse(JSON.stringify(ctx.POEM_SEQUENCES));
}

function tokens(line) {
  return String(line).replace(/[—–-]/g, ' ').match(/[A-Za-z]+(?:'[A-Za-z]+)?/g) || [];
}

function endWord(line) {
  const toks = tokens(line);
  return toks.length ? toks[toks.length - 1].toLowerCase() : '';
}

function pronunciations(word) {
  return CMUDICT[String(word).toLowerCase()] || null;
}

function syllableCount(phones) {
  return phones.split(/\s+/).filter((p) => /\d$/.test(p)).length;
}

function uniqueSyllables(word) {
  const prons = pronunciations(word);
  assert.ok(prons, 'missing CMUdict entry for ' + word);
  return [...new Set(prons.map(syllableCount))];
}

function rhymeKeys(word) {
  const prons = pronunciations(word);
  assert.ok(prons, 'missing CMUdict rhyme entry for ' + word);
  const keys = new Set();
  for (const pron of prons) {
    const phones = pron.split(/\s+/);
    let stressed = -1;
    for (let i = 0; i < phones.length; i += 1) {
      if (/[12]$/.test(phones[i])) stressed = i;
    }
    if (stressed === -1) {
      for (let i = 0; i < phones.length; i += 1) {
        if (/\d$/.test(phones[i])) stressed = i;
      }
    }
    assert.ok(stressed !== -1, 'no vowel in ' + word);
    const vowel = phones[stressed].replace(/\d/g, '');
    const tail = phones.slice(stressed + 1).map((p) => p.replace(/\d/g, ''));
    keys.add([vowel, ...tail].join(' '));
  }
  return keys;
}

function rhymes(a, b) {
  if (a.toLowerCase() === b.toLowerCase()) return false;
  const left = rhymeKeys(a);
  const right = rhymeKeys(b);
  for (const key of left) if (right.has(key)) return true;
  return false;
}

function renderPoem(sequence, length) {
  const count = UNIT_COUNTS[sequence.style][length];
  return sequence.stanzas.slice(0, count).map((stanza) => stanza.join('\n')).join('\n\n');
}

function poemLines(text) {
  return text.split('\n').filter((line) => line.trim() !== '');
}

function monthName(iso) {
  const months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  const [year, month, day] = iso.split('-').map(Number);
  return 'Updated ' + months[month - 1] + ' ' + day + ', ' + year;
}

function attachErrorCollectors(page) {
  const consoleErrors = [];
  const pageErrors = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => pageErrors.push(String(err)));
  return { consoleErrors, pageErrors };
}

async function overflowPx(page) {
  return page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - document.documentElement.clientWidth);
}

async function contrastRatio(page, selector) {
  return page.evaluate((sel) => {
    function lin(c) {
      c /= 255;
      return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
    }
    function lum(rgb) {
      return 0.2126 * lin(rgb[0]) + 0.7152 * lin(rgb[1]) + 0.0722 * lin(rgb[2]);
    }
    function parse(color) {
      const m = String(color).match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
      return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
    }
    const el = document.querySelector(sel);
    const style = getComputedStyle(el);
    const fg = parse(style.color);
    const bg = parse(style.backgroundColor);
    const L1 = lum(fg);
    const L2 = lum(bg);
    return (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05);
  }, selector);
}

function eventsFrom(layer) {
  return (layer || []).filter((e) => e && e[0] === 'event').map((e) => ({ name: e[1], params: e[2] || {} }));
}

async function readEvents(page) {
  return eventsFrom(await page.evaluate(() => (window.dataLayer || []).map((x) => Array.from(x))));
}

function toolUsed(ev) {
  return ev.filter((e) => e.name === 'tool_used');
}

async function currentPoem(page) {
  return page.locator('#poem-text').textContent();
}

async function generate(page) {
  await page.locator('#generate-btn').click();
  await page.locator('#poem-output').waitFor({ state: 'visible' });
}

const html = fs.readFileSync(path.join(PUBLIC, 'tools/random-poem-generator/index.html'), 'utf8');
const toolsHtml = fs.readFileSync(path.join(PUBLIC, 'tools/index.html'), 'utf8');
const generatorsHtml = fs.readFileSync(path.join(PUBLIC, 'generators/index.html'), 'utf8');
const sitemap = fs.readFileSync(path.join(PUBLIC, 'sitemap.xml'), 'utf8');
const seo = extractSeo(html);
assert.equal(seo.title, TITLE.replace(/&/g, '&amp;'));
assert.equal(seo.description, DESCRIPTION);
assert.equal(seo.canonical, CANONICAL);
assert.deepEqual(seo.h1, [H1]);
assert.deepEqual(seo, BASELINE);

assert.equal(fs.existsSync(LICENSE_PATH), true, 'CMUdict-LICENSE missing');
assert.equal(fs.existsSync(PROVENANCE_PATH), true, 'provenance missing');
const license = fs.readFileSync(LICENSE_PATH, 'utf8');
assert.match(license, /Copyright \(C\) 1993-2015 Carnegie Mellon University/);
assert.match(license, /Redistribution and use in source and binary forms/);
assert.match(license, /THIS SOFTWARE IS PROVIDED BY CARNEGIE MELLON UNIVERSITY/);
const provenance = JSON.parse(fs.readFileSync(PROVENANCE_PATH, 'utf8'));
assert.equal(provenance.draftingMethod, 'ai_assisted_original_for_letsrandomize');
assert.equal(provenance.aiAssistedDrafting, true);
assert.equal(provenance.aiReviewStatus, 'round_1_2_2.1_reviewed_by_chatgpt_dev_go');
assert.deepEqual(provenance.contentQualityApproval, { status: 'approved_by_owner', reviewer: 'Nava Shu', reviewedAt: '2026-12-29' });
assert.equal(provenance.rightsStatus.status, 'owner_publication_confirmed');
assert.equal(provenance.rightsStatus.legalOwner, 'Nava Shu / LetsRandomize');
assert.equal(provenance.rightsStatus.rightsBasis, 'ai_assisted_original_draft_approved_for_publication_by_owner_without_formal_legal_opinion');
assert.equal(provenance.rightsStatus.note, 'Content quality approval does not equate to legal copyright clearance; commercial use is governed by /terms/.');
assert.equal(provenance.cmudict.source, CMUDICT_SOURCE);
assert.equal(provenance.cmudict.version, CMUDICT_VERSION);
assert.equal(provenance.cmudict.sha256, CMUDICT_SHA256);
assert.equal(provenance.sequenceCount, 32);
assert.equal(provenance.sequences.length, 32);

const schema = JSON.parse(seo.jsonLd[0]);
assert.equal(schema.some((node) => node['@type'] === 'FAQPage'), false);
assert.equal(schema.some((node) => node['@type'] === 'Article'), false);
const app = schema.find((node) => node['@type'] === 'SoftwareApplication');
assert.equal(app.datePublished, undefined);
assert.equal(typeof app.dateModified, 'string');
assert.match(app.dateModified, /^\d{4}-\d{2}-\d{2}$/);
assert.equal(app.author['@type'], 'Person');
assert.equal(app.author.name, 'Sam Parker');
const visibleUpdated = (html.match(/<time datetime="([^"]+)">([^<]+)<\/time>/) || []);
assert.equal(visibleUpdated[1], app.dateModified);
assert.equal(visibleUpdated[2], monthName(app.dateModified));
const sitemapLastmod = (sitemap.match(/<loc>https:\/\/letsrandomize.org\/tools\/random-poem-generator\/<\/loc>\s*<lastmod>([^<]+)<\/lastmod>/) || [])[1];
assert.equal(sitemapLastmod, app.dateModified);
const cssVersion = (html.match(/\/assets\/css\/style\.css\?v=([A-Za-z0-9._-]+)/) || [])[1];
assert.equal(cssVersion, ASSET_VERSIONS.styleVersion);
assert.equal(html.includes('FAQPage'), false);
assert.equal(html.includes('/assets/js/app.js'), false);
assert.match(html, /The poems are assembled from original text written specifically for this generator\. Your use of generated output is governed by our <a href="\/terms\/">Terms of Service<\/a>\./);
assert.match(html, /No AI service is used to generate your poems\. Poem generation happens in your browser, and poem text is not included in usage analytics\. The website may collect general tool usage statistics\./);
assert.equal(/fully offline/i.test(html), false);
assert.equal(/cryptographically secure poetry/i.test(html), false);
for (const marker of LEGACY_MARKERS) assert.equal(html.includes(marker), false, 'legacy marker ' + marker);
assert.equal(html.includes(' / '), false);
assert.match(html, /function indefiniteArticle\(/);
assert.match(html, /Generated ' \+ indefiniteArticle\(linePhrase\)/);
assert.equal(html.includes("Generated a ' + lines"), false);
assert.match(html, /#generate-btn:focus-visible/);
assert.match(html, /outline:3px solid #1e3a8a/);
assert.match(html, /querySelector\('\.mobile-menu-btn'\)/);
assert.match(html, /querySelectorAll\('\.faq-question'\)/);
assert.match(html, /navigator\.share\(\{\s*title: 'Random Poem Generator',\s*text: snapshot,\s*url: CANONICAL_URL\s*\}\)/);
assert.match(html, /href="\/tools\/random-quote-generator\/"/);
assert.match(html, /href="\/tools\/random-sentence-generator\/"/);
assert.match(html, /href="\/tools\/random-word-generator\/"/);
assert.match(html, /href="\/generators\/"/);
assert.match(html, /<a href="\/contact\/">Contact<\/a>/);
assert.match(toolsHtml, /<a href="\/tools\/random-poem-generator\/" class="card tool-card" data-category="fun">/);
assert.match(generatorsHtml, /Generate original haiku-style verses, rhyming couplets, free verse, or rhyming quatrains\./);
assert.match(generatorsHtml, /"datePublished": "2026-06-02"/);

const sequences = extractSequences(html);
assert.equal(sequences.length, 32);
assert.equal(new Set(sequences.map((s) => s.sequenceId)).size, 32);
for (const style of ['haiku', 'couplet', 'free', 'quatrain']) {
  const group = sequences.filter((s) => s.style === style);
  assert.equal(group.length, 8, style + ' count');
  const themes = group.reduce((acc, s) => { acc[s.theme] = (acc[s.theme] || 0) + 1; return acc; }, {});
  assert.deepEqual(themes, { garden: 2, kitchen: 2, river: 2, workshop: 2 });
}
assert.equal(sequences.filter((s) => s.style === 'quatrain' && s.rhymeScheme === 'ABAB').length, 4);
assert.equal(sequences.filter((s) => s.style === 'quatrain' && s.rhymeScheme === 'AABB').length, 4);

const expectedOutputs = [];
for (const seq of sequences) {
  const ends = [];
  if (seq.style === 'haiku') {
    assert.equal(seq.stanzas.length, 3);
    for (const stanza of seq.stanzas) {
      assert.equal(stanza.length, 3);
      const counts = stanza.map((line) => {
        let total = 0;
        for (const tok of tokens(line)) {
          assert.equal(FORBIDDEN_HAIKU.has(tok.toLowerCase()), false, tok);
          const syl = uniqueSyllables(tok);
          assert.equal(syl.length, 1, tok + ' ambiguous syllables ' + syl.join(','));
          total += syl[0];
        }
        return total;
      });
      assert.deepEqual(counts, [5, 7, 5], seq.sequenceId + ' ' + stanza.join(' | '));
      ends.push(...stanza.map(endWord));
    }
  } else if (seq.style === 'couplet') {
    assert.equal(seq.stanzas.length, 5);
    for (const stanza of seq.stanzas) {
      assert.equal(stanza.length, 2);
      assert.equal(rhymes(endWord(stanza[0]), endWord(stanza[1])), true, seq.sequenceId + ' ' + endWord(stanza[0]) + '/' + endWord(stanza[1]));
      ends.push(endWord(stanza[0]), endWord(stanza[1]));
    }
  } else if (seq.style === 'quatrain') {
    assert.equal(seq.stanzas.length, 3);
    for (const stanza of seq.stanzas) {
      assert.equal(stanza.length, 4);
      const e = stanza.map(endWord);
      if (seq.rhymeScheme === 'ABAB') {
        assert.equal(rhymes(e[0], e[2]), true, seq.sequenceId + ' ABAB ' + e.join(','));
        assert.equal(rhymes(e[1], e[3]), true, seq.sequenceId + ' ABAB ' + e.join(','));
      } else {
        assert.equal(rhymes(e[0], e[1]), true, seq.sequenceId + ' AABB ' + e.join(','));
        assert.equal(rhymes(e[2], e[3]), true, seq.sequenceId + ' AABB ' + e.join(','));
      }
      ends.push(...e);
    }
  } else {
    assert.equal(seq.stanzas.length, 3);
    for (const stanza of seq.stanzas) {
      assert.equal(stanza.length, 4);
      ends.push(...stanza.map(endWord));
    }
  }
  assert.equal(new Set(ends).size, ends.length, seq.sequenceId + ' repeated end-word');
  const shortText = renderPoem(seq, 'short');
  const mediumText = renderPoem(seq, 'medium');
  const longText = renderPoem(seq, 'long');
  assert.equal(mediumText.startsWith(shortText), true, seq.sequenceId + ' medium prefix');
  assert.equal(longText.startsWith(mediumText), true, seq.sequenceId + ' long prefix');
  expectedOutputs.push(shortText, mediumText, longText);
}
assert.equal(expectedOutputs.length, 96);
assert.equal(new Set(expectedOutputs).size, 96, '96 unique full poem texts');

const expectedSet = new Set(expectedOutputs);

async function runViewport(browser, base, width, height) {
  const context = await browser.newContext({ viewport: { width, height } });
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const page = await context.newPage();
  const errors = attachErrorCollectors(page);
  await page.route('**/*', async (route) => {
    const url = route.request().url();
    if (GA_HOST.test(url) || /googlesyndication|doubleclick|googleadservices|cloudflareinsights/.test(url)) return route.abort();
    if (url.startsWith(base + '/')) return route.continue();
    return route.abort();
  });
  await page.goto(base + PAGE, { waitUntil: 'load', timeout: 45000 });
  await page.waitForTimeout(400);

  assert.equal(await page.locator('#sample-preview').isVisible(), true, width + ' sample badge');
  assert.equal((await page.locator('#sample-preview').textContent()).trim(), 'Sample preview');
  const sampleText = await currentPoem(page);
  assert.ok(expectedSet.has(sampleText), width + ' sample is a known poem');
  assert.equal(sampleText.includes(' / '), false);
  let ev = await readEvents(page);
  assert.equal(toolUsed(ev).length, 0, width + ' sample fired tool_used');

  const seen = new Set();
  for (const style of ['haiku', 'couplet', 'free', 'quatrain']) {
    for (const length of ['short', 'medium', 'long']) {
      await page.selectOption('#poem-style', style);
      await page.selectOption('#poem-length', length);
      const local = new Set();
      for (let i = 0; i < 60 && local.size < 8; i += 1) {
        await page.evaluate(() => document.getElementById('generate-btn').click());
        const text = await currentPoem(page);
        assert.equal(text.includes(' / '), false, width + ' slash in output');
        assert.ok(expectedSet.has(text), width + ' unexpected poem text');
        assert.equal(poemLines(text).length, LINE_COUNTS[style][length], width + ' line count');
        assert.equal(await page.locator('#sample-preview').isVisible(), false, width + ' sample badge hidden after generate');
        const form = (await page.locator('#poem-form-label').textContent()).trim();
        assert.equal(form, FORM_NAMES[style]);
        assert.equal((await page.locator('#poem-line-count').textContent()).trim(), LINE_COUNTS[style][length] + ' lines');
        if (style === 'haiku' && length !== 'short') {
          assert.equal(await page.locator('#haiku-sequence-label').isVisible(), true);
        }
        if (style === 'haiku') {
          for (const line of poemLines(text)) {
            let total = 0;
            for (const tok of tokens(line)) {
              const syl = uniqueSyllables(tok);
              assert.equal(syl.length, 1, tok);
              total += syl[0];
            }
            assert.ok([5, 7].includes(total), 'haiku line syllables ' + total + ' ' + line);
          }
        }
        local.add(text);
        seen.add(text);
      }
      assert.equal(local.size, 8, width + ' ' + style + ' ' + length + ' unique outputs ' + local.size);
    }
  }
  assert.equal(seen.size, 96, width + ' collected ' + seen.size + ' unique poems');

  await page.selectOption('#poem-style', 'any');
  await page.selectOption('#poem-length', 'medium');
  const anyForms = new Set();
  for (let i = 0; i < 24; i += 1) {
    await generate(page);
    const form = (await page.locator('#poem-form-label').textContent()).trim();
    assert.ok(Object.values(FORM_NAMES).includes(form), 'any style form ' + form);
    anyForms.add(form);
    const text = await currentPoem(page);
    assert.ok(expectedSet.has(text));
  }
  assert.ok(anyForms.size >= 2, width + ' any style should vary forms');

  await page.selectOption('#poem-style', 'couplet');
  await page.selectOption('#poem-length', 'long');
  let previous = await currentPoem(page);
  for (let i = 0; i < 20; i += 1) {
    await generate(page);
    const text = await currentPoem(page);
    assert.notEqual(text, previous, width + ' consecutive repeat');
    previous = text;
  }
  const beforeClear = previous;
  await page.locator('#clear-btn').click();
  assert.equal(await page.locator('#poem-output').isVisible(), false);
  await generate(page);
  assert.notEqual(await currentPoem(page), beforeClear, width + ' clear preserved non-repeat');

  await page.evaluate(() => { window.dataLayer = []; });
  await generate(page);
  ev = await readEvents(page);
  assert.equal(toolUsed(ev).length, 1, width + ' generate tool_used');
  assert.equal(toolUsed(ev)[0].params.tool_name, 'random_poem_generator');
  const poemNow = await currentPoem(page);
  const blob = JSON.stringify(ev) + page.url();
  for (const line of poemLines(poemNow)) {
    assert.equal(blob.includes(line), false, 'poem text leaked into analytics or URL');
  }

  await page.evaluate(() => { window.dataLayer = []; });
  await page.locator('.preset-btn[data-style="haiku"]').click();
  ev = await readEvents(page);
  assert.equal(toolUsed(ev).length, 1, width + ' preset tool_used');
  assert.equal((await page.locator('#poem-form-label').textContent()).trim(), FORM_NAMES.haiku);

  await page.evaluate(() => {
    window.__clipboardWrites = [];
    const orig = navigator.clipboard.writeText.bind(navigator.clipboard);
    navigator.clipboard.writeText = async (text) => {
      window.__clipboardWrites.push(String(text));
      return orig(text);
    };
  });
  const copySource = await currentPoem(page);
  await page.locator('#copy-btn').click();
  await page.waitForTimeout(50);
  await page.locator('#copy-btn').click();
  await page.waitForTimeout(80);
  assert.deepEqual(await page.evaluate(() => window.__clipboardWrites.slice(-1)), [copySource]);
  assert.equal((await page.locator('#copy-btn').textContent()).trim(), 'Copied!');
  const copiedContrast = await contrastRatio(page, '#copy-btn');
  assert.ok(copiedContrast >= 4.5, width + ' copied contrast ' + copiedContrast);
  await generate(page);
  assert.equal((await page.locator('#copy-btn').textContent()).trim(), 'Copy Poem');
  await page.locator('#copy-btn').click();
  await page.waitForTimeout(50);
  await page.locator('#clear-btn').click();
  assert.equal((await page.locator('#copy-btn').textContent()).trim(), 'Copy Poem');

  await generate(page);
  await page.evaluate(() => {
    window.__clipboardWrites = [];
    Object.defineProperty(navigator, 'share', { configurable: true, value: undefined });
  });
  const sharePoem = await currentPoem(page);
  await page.locator('#share-btn').click();
  await page.waitForTimeout(80);
  assert.deepEqual(await page.evaluate(() => window.__clipboardWrites), [sharePoem + '\n\n' + CANONICAL]);

  await page.evaluate(() => {
    window.__clipboardWrites = [];
    window.__sharePayload = null;
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      writable: true,
      value: async (payload) => {
        window.__sharePayload = payload;
        const err = new Error('cancel');
        err.name = 'AbortError';
        throw err;
      }
    });
  });
  await page.locator('#share-btn').click();
  await page.waitForTimeout(80);
  assert.deepEqual(await page.evaluate(() => window.__clipboardWrites), []);
  const sharePayload = await page.evaluate(() => window.__sharePayload);
  assert.equal(sharePayload && sharePayload.url, CANONICAL, width + ' share url');
  assert.equal(typeof sharePayload.text, 'string');
  assert.equal(sharePayload.title, 'Random Poem Generator');

  await page.evaluate(() => {
    window.__clipboardWrites = [];
    Object.defineProperty(navigator, 'share', { configurable: true, value: undefined });
    navigator.clipboard.writeText = async () => {
      const err = new Error('denied');
      err.name = 'NotAllowedError';
      throw err;
    };
    document.execCommand = () => false;
  });
  await page.locator('#copy-btn').click();
  await page.waitForTimeout(80);
  assert.equal(await page.locator('#manual-copy-wrap').isVisible(), true);
  assert.equal(await page.inputValue('#manual-copy'), await currentPoem(page));
  assert.equal(await page.locator('#manual-copy').evaluate((el) => el.hasAttribute('readonly')), true);
  assert.equal(errors.pageErrors.length, 0, width + ' clipboard denial page errors: ' + errors.pageErrors.join('; '));

  const contrast = await contrastRatio(page, '#generate-btn');
  assert.ok(contrast >= 7, width + ' generate contrast ' + contrast);
  await page.locator('#copy-btn').hover();
  const copyHoverContrast = await contrastRatio(page, '#copy-btn');
  assert.ok(copyHoverContrast >= 4.5, width + ' copy hover contrast ' + copyHoverContrast);

  await page.selectOption('#poem-style', 'free');
  await page.selectOption('#poem-length', 'medium');
  await generate(page);
  const eightLineStatus = (await page.locator('#poem-status').textContent()).trim();
  assert.match(eightLineStatus, /Generated an 8-line /, width + ' status ' + eightLineStatus);
  assert.equal(eightLineStatus.includes('a 8-line'), false, width + ' bad article ' + eightLineStatus);
  await page.selectOption('#poem-style', 'haiku');
  await page.selectOption('#poem-length', 'short');
  await generate(page);
  const threeLineStatus = (await page.locator('#poem-status').textContent()).trim();
  assert.match(threeLineStatus, /Generated a 3-line /, width + ' status ' + threeLineStatus);

  await page.locator('body').click({ position: { x: 1, y: 1 } });
  let generateFocused = false;
  for (let i = 0; i < 40; i += 1) {
    await page.keyboard.press('Tab');
    generateFocused = await page.locator('#generate-btn').evaluate((el) => el === document.activeElement);
    if (generateFocused) break;
  }
  assert.equal(generateFocused, true, width + ' tab did not reach generate');
  await page.waitForTimeout(300);
  const outlineWidth = await page.locator('#generate-btn').evaluate((el) => getComputedStyle(el).outlineWidth);
  assert.notEqual(outlineWidth, '0px', width + ' generate focus outline ' + outlineWidth);
  for (const selector of ['#copy-btn', '#share-btn', '#clear-btn']) {
    await page.locator(selector).focus();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    const focused = await page.locator(selector).evaluate((el) => el === document.activeElement);
    assert.equal(focused, true, width + ' keyboard focus ' + selector);
    await page.waitForTimeout(300);
    const buttonOutline = await page.locator(selector).evaluate((el) => getComputedStyle(el).outlineWidth);
    assert.notEqual(buttonOutline, '0px', width + ' ' + selector + ' focus outline ' + buttonOutline);
  }

  const firstFaq = page.locator('.faq-question').first();
  assert.equal(await firstFaq.getAttribute('aria-expanded'), 'false');
  await firstFaq.click();
  assert.equal(await firstFaq.getAttribute('aria-expanded'), 'true');
  assert.equal(await firstFaq.evaluate((el) => el.classList.contains('active')), true);
  await firstFaq.click();
  assert.equal(await firstFaq.getAttribute('aria-expanded'), 'false');

  if (width <= 768) {
    const menuBtn = page.locator('.mobile-menu-btn');
    assert.equal(await menuBtn.getAttribute('aria-expanded'), 'false');
    await menuBtn.click();
    assert.equal(await menuBtn.getAttribute('aria-expanded'), 'true');
    assert.equal(await page.locator('.site-nav').evaluate((el) => el.classList.contains('active')), true);
    await menuBtn.click();
    assert.equal(await menuBtn.getAttribute('aria-expanded'), 'false');
    assert.equal(await page.locator('.site-nav').evaluate((el) => el.classList.contains('active')), false);
  }

  assert.equal(await page.locator('#poem-status').getAttribute('aria-live'), 'polite');
  assert.equal(await page.locator('#poem-text').getAttribute('aria-live'), null);
  await page.keyboard.press('Tab');
  assert.ok(await overflowPx(page) <= 0, width + ' horizontal overflow ' + await overflowPx(page));
  await page.selectOption('#poem-length', 'long');
  await page.selectOption('#poem-style', 'free');
  await generate(page);
  const clipped = await page.locator('#poem-text').evaluate((el) => el.scrollHeight - el.clientHeight);
  assert.ok(clipped <= 1, width + ' poem clipped by ' + clipped);
  assert.equal(errors.pageErrors.length, 0, width + ' page errors ' + errors.pageErrors.join('; '));
  assert.equal(errors.consoleErrors.filter((t) => !/favicon|Download the React DevTools|net::ERR_FAILED|googletagmanager|google-analytics/i.test(t)).length, 0, width + ' console errors ' + errors.consoleErrors.join('; '));
  await context.close();
}

async function main() {
  const { server, base } = await startServer();
  const browser = await chromium.launch({ headless: true });
  try {
    await runViewport(browser, base, 1280, 800);
    await runViewport(browser, base, 360, 780);
    console.log(JSON.stringify({ result: 'pass', sequences: 32, uniqueOutputs: 96 }, null, 2));
  } finally {
    await browser.close();
    server.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
