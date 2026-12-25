import '@fontsource/cormorant-garamond/300.css';
import '@fontsource/cormorant-garamond/400.css';
import '@fontsource/cormorant-garamond/400-italic.css';
import '@fontsource/lato/400.css';
import '@fontsource/lato/700.css';
import './style.css';
import './lake.css';

import { beginPage } from './begin';
import { type AudioLike, Bell } from './bell';
import { bluetoothOf, bluetoothState, connectStrap, isBrave } from './bluetooth';
import { BrowserStore } from './browser-store';
import { cameFromSibling } from './came-from';
import { readChoices, type SitChoices, saveChoices } from './choices';
import { browserClock } from './clock';
import { el, prose } from './dom';
import { downloadName, type Kind, saveFile, sealPng } from './downloads';
import { FirstVisit } from './first-visit';
import { HomeView } from './home';
import { UpgradeBlocked } from './idb';
import { Journals } from './journal';
import { dismissKeepNote, keepNote, needsKeepNote } from './keeping';
import { exampleId, exampleSeals } from './lake/examples';
import { Floating } from './lake/floating';
import { Heron } from './lake/heron';
import { createLake, type Lake } from './lake/lake';
import { SitOnWater } from './lake/sit-on-water';
import { LEGEND_FONT, LEGEND_FONT_SIZE } from './legend';
import { browserLocks, type Locks } from './locks';
import { LookView } from './look';
import { MinutePage } from './minute';
import { prefCookie, readPref } from './prefs';
import { exposureSeals, type Practice, practicePage, practiceRow, practices } from './practices';
import { recoverSit, type Unfinished, unfinishedSits } from './recovery';
import { recoveredText, recoveryNotes } from './recovery-notes';
import { parseRoute } from './routes';
import { guessHemisphere, type Hemisphere, HEMISPHERE_KEY } from './season';
import { holdControl, pageFooter, pageHeader, readPageBell, savePageBell } from './shell';
import { legendText, metaLine, sitPage } from './sit';
import { browserScreen, type FlowDeps, runSit } from './sit-flow';
import { browserFrames } from './sit-screen';
import { exampleWords, lookWords } from './sit-words';
import { Song } from './song';
import { cantKeep, cantStart, cantUpgrade, chooseStore, servedByPulseOpen } from './start';
import type { Stretch } from './stretch';
import type { SessionStore } from './store';
import { simulatedStrap, type Strap } from './strap';
import { chosenTheme, otherTheme, PAPER, TEXT, type Theme, THEME_KEY } from './theme';
import { captureToken } from './token';
import { acceptDrops, couldntImport, exportAll, importFiles, type Show, transferControls } from './transfer';
import { type Feedback, trashWithUndo } from './trash';
import type { ImportReport, Listing, Opened } from './types';
import { KeptWall, wallPage } from './wall';
import {
  analysisVersion,
  assembleJournal,
  braidPicture,
  cloudPicture,
  exampleSit,
  hankoPicture,
  inkOf,
  inkScrollPicture,
  loadCore,
  open,
  openExample,
  plotterPicture,
  portraitOf,
  practiceSealPixels,
  readJournal,
  readSit,
  sealPicture,
  simulator,
  weeksOf,
} from './wasm';
import { wordsPng } from './words';

const TOAST_MS = 8000;
const ROW_SEAL_PX = 120;
const LARGE_SEAL_PX = 320;
const APP_PADDING_PX = 48;
const CHART_PX = { least: 300, most: 860 };

/** A page over the lake that follows it, from when it is put up until it is taken down. */
interface LakeView {
  element: HTMLElement;
  /** Whether it rings the page's bell, so the header offers one. */
  rings?: boolean;
  /** Whether it holds pictures in the theme's colors, so a new theme needs it built again. */
  themed?: boolean;
  enter(): void;
  leave(): void;
}

interface Page {
  store: SessionStore;
  lake: Lake;
  sitOnWater: SitOnWater;
  floating: Floating;
  /** The example seals of a first visit, afloat. */
  examples: Floating;
  heron: Heron;
  /** The sit just kept, until the lake has welcomed it. */
  joined: string | null;
  view: LakeView | null;
  /** How many times the page has been drawn: a drawing still loading gives way to a later one. */
  drawings: number;
  /** Whether this visit followed a link from a sibling site to the first page. */
  arriving: boolean;
  story: FirstVisit | null;
  /** The bowl the lake's own pages ring, once someone has turned it on. */
  bell: Bell;
  bellOn: boolean;
  song: Song;
  theme: Theme;
  hemisphere: Hemisphere;
  kept: KeptWall<LakeView>;
  showing: { view: LakeView; look: string } | null;
  sit: OpenedSit | null;
  /** The example last looked into, kept so its song goes on when the page is built again. */
  example: { n: number; opened: Opened } | null;
  practiceSeals: Map<string, HTMLCanvasElement>;
  /** Files the last import couldn't read, shown once on the home page. */
  importProblems: ImportReport['invalid'];
  /** Whether the home page says this browser may clear its sits. */
  keepNote: boolean;
  /** What recording needs, when sits are kept in this browser. */
  browser: Browser | null;
  /** While a sit is on the screen, the page draws nothing else. */
  sitting: boolean;
  /** Why the strap last failed to connect, said once on Begin a sit. */
  beginProblem: string | null;
}

interface Browser {
  store: BrowserStore;
  journals: Journals;
  locks: Locks;
}

/** The sit on the page, kept so a new theme or stretch never analyzes it again. */
interface OpenedSit {
  file: string;
  session: string;
  opened: Opened;
  reading: string;
  stretch: Stretch | null;
}

/** Where this page's sits live, as far as is known yet; a page that can't start says what to try by it. */
let kind: SessionStore['kind'] = 'browser';

async function boot(): Promise<void> {
  const { token, route } = captureToken(location.hash, () => localStorage);
  if (token) kind = 'folder';
  if (location.hash !== route) history.replaceState(null, '', route);
  await loadCore();
  let store: SessionStore;
  try {
    store = await chooseStore(
      token,
      () => servedByPulseOpen(),
      () => BrowserStore.open(indexedDB, { readSit, analysisVersion }),
    );
  } catch (err) {
    const app = document.getElementById('app')!;
    if (err instanceof UpgradeBlocked) cantUpgrade(app);
    else cantKeep(app, err);
    return;
  }
  kind = store.kind;
  const browser = store instanceof BrowserStore ? { store, journals: await Journals.open(indexedDB), locks: browserLocks(navigator) } : null;
  const system = matchMedia('(prefers-color-scheme: dark)');
  const saved = readPref(document.cookie, HEMISPHERE_KEY);
  const lake = createLake({ reduced: reducedMotion() });
  lake.rest(true);
  document.body.prepend(lake.element);
  const page: Page = {
    store,
    lake,
    sitOnWater: new SitOnWater(inkOf),
    floating: new Floating(inkOf),
    examples: examplesAfloat(),
    heron: new Heron(),
    joined: null,
    view: null,
    drawings: 0,
    arriving: route === '#/' && followedALink() && cameFromSibling(document.referrer, location.origin),
    story: null,
    bell: new Bell(audioContext, 'bowl'),
    bellOn: readPageBell(() => localStorage),
    song: new Song(audioContext),
    theme: chosenTheme(readPref(document.cookie, THEME_KEY), system.matches),
    hemisphere:
      saved === 'north' || saved === 'south'
        ? saved
        : guessHemisphere(Intl.DateTimeFormat().resolvedOptions().timeZone),
    kept: new KeptWall(),
    showing: null,
    sit: null,
    example: null,
    practiceSeals: new Map(),
    importProblems: [],
    keepNote: store.kind === 'browser' && (await needsKeepNote(navigator.storage, localStorage, false)),
    browser,
    sitting: false,
    beginProblem: null,
  };
  document.documentElement.dataset.theme = page.theme;
  addEventListener('hashchange', () => void render(page));
  for (const gesture of ['pointerdown', 'keydown']) {
    const unlock = () => {
      if (page.bellOn) page.bell.unlock();
    };
    addEventListener(gesture, unlock, { capture: true });
  }
  acceptDrops(window, (files, folders) => {
    if (parseRoute(location.hash).page === 'wall') void importInto(page, files, folders);
  });
  system.addEventListener('change', () => {
    const theme = chosenTheme(readPref(document.cookie, THEME_KEY), system.matches);
    if (theme !== page.theme) changeTheme(page, theme);
  });
  await render(page);
}

async function render(page: Page): Promise<void> {
  if (page.sitting) return;
  page.drawings += 1;
  const drawing = page.drawings;
  if (page.joined === null) page.sitOnWater.show(null);
  page.view?.leave();
  page.view = null;
  if (page.showing) {
    page.kept.keep(page.showing.view, page.showing.look, scrollY);
    page.showing = null;
  }
  document.documentElement.dataset.theme = page.theme;
  const app = document.getElementById('app')!;
  const [before, wasOnLake, scrolled] = [app.querySelector('main'), document.body.dataset.ground === 'lake', scrollY];
  const main = el('main', {});
  const route = parseRoute(location.hash);
  const onLake = route.page !== 'practice';
  document.body.dataset.ground = onLake ? 'lake' : 'paper';
  page.lake.look(page.theme, page.hemisphere);
  if (!onLake) page.lake.rest(true);
  const wholeScreen = route.page === 'begin' || route.page === 'minute' || route.page === 'example';
  app.replaceChildren(header(page), main, ...(wholeScreen ? [] : [footer(page)]));
  const again = app.dataset.showing === location.hash;
  app.dataset.showing = location.hash;
  if (!again) page.song.stop();
  if (again) main.className = 'again';
  else if (before && wasOnLake && onLake) fadeOut(app, before, scrolled);
  try {
    if (route.page === 'begin' && page.browser) {
      page.sit = null;
      mount(page, main, choosing(page, page.browser));
    } else if (route.page === 'minute') {
      page.sit = null;
      mount(page, main, minute(page));
    } else if (route.page === 'example') {
      page.sit = null;
      scrollTo(0, 0);
      mount(page, main, lookAtExample(page, route.n, wasOnLake, again));
    } else if (route.page !== 'sit') {
      page.sit = null;
      const look = `${page.theme}|${page.hemisphere}|${route.page === 'practice' ? route.name : ''}`;
      const kept = page.kept.take(look);
      const listing = kept ? null : await page.store.list();
      const cutShort = listing && route.page !== 'practice' ? await unfinished(page) : [];
      if (drawing !== page.drawings) return;
      if (listing && route.page !== 'practice' && isFirstVisit(page, listing)) {
        mount(page, main, story(page, cutShort));
        return;
      }
      const built =
        listing && (route.page === 'practice' ? practiceView(page, listing, route.name) : home(page, listing, cutShort));
      const view = kept?.page ?? built!.view;
      mount(page, main, view);
      page.showing = { view, look };
      scrollTo(0, kept?.scrollY ?? 0);
      if (built) setTimeout(() => void built.paint(), 0);
    } else {
      if (page.sit?.file !== route.file) scrollTo(0, 0);
      const sit = await openedSit(page, route.file);
      await document.fonts.load(`italic 100px ${LEGEND_FONT}`);
      if (drawing !== page.drawings) return;
      mount(page, main, look(page, sit, wasOnLake, again));
    }
  } catch (err) {
    if (drawing !== page.drawings) return;
    document.body.dataset.ground = 'paper';
    app.querySelector('.fading')?.remove();
    page.lake.rest(true);
    main.append(el('p', { class: 'notice' }, ...prose(message(err))));
    if (route.page === 'sit') main.append(el('a', { class: 'back', href: '#/' }, '← all sits'));
  }
}

/** A sit looked into over the lake, with its cover and all that can be read of it on paper below. */
function look(page: Page, sit: OpenedSit, glides: boolean, opened: boolean): LookView {
  const { file } = sit;
  return new LookView(sit.opened, {
    lake: page.lake,
    floating: page.floating,
    song: page.song,
    inkOf,
    id: file,
    words: lookWords(sit.opened, new Date()),
    seated: false,
    glides,
    opened,
    below: [paperOf(page, sit)],
    home: () => (location.hash = '#/'),
  });
}

/** One of the first visit's examples, looked into as any sit is. */
function lookAtExample(page: Page, n: number, glides: boolean, opened: boolean): LookView {
  if (page.example?.n !== n) page.example = { n, opened: openExample(n) };
  const example = page.example.opened;
  return new LookView(example, {
    lake: page.lake,
    floating: page.examples,
    song: page.song,
    inkOf,
    id: exampleId(n),
    words: exampleWords(example),
    seated: true,
    glides,
    opened,
    below: [],
    home: () => (location.hash = '#/'),
  });
}

function examplesAfloat(): Floating {
  const floating = new Floating(inkOf);
  floating.set(exampleSeals());
  return floating;
}

function paperOf(page: Page, sit: OpenedSit): HTMLElement {
  const { file, session, opened } = sit;
  const { practice } = opened.summary;
  const { theme } = page;
  const measure = measurer();
  return sitPage(
    opened,
    {
      theme,
      draw: (o, t) => sealPicture(o.seal, t),
      measure,
      closely: {
        draw: {
          inkScroll: () => inkScrollPicture(sit.reading, practice, theme),
          braid: (stretch) => braidPicture(sit.reading, practice, theme, stretch),
          cloud: (stretch) => cloudPicture(sit.reading, practice, theme, stretch),
        },
        stretch: sit.stretch,
        chose: (stretch) => (sit.stretch = stretch),
      },
    },
    {
      download: (kind) => void download(kind, opened, theme, measure).catch(failed),
      downloadSession: () => saveFile(new Blob([session], { type: 'application/json' }), file),
      remove: () => trashWithUndo(page.store, file, feedback(page)),
    },
  );
}

/** Lets the words of a page that was over the lake fade while the camera leaves them. */
function fadeOut(app: HTMLElement, words: HTMLElement, scrolled: number): void {
  if (reducedMotion()) return;
  words.inert = true;
  words.className = 'fading';
  words.style.top = `${-scrolled}px`;
  words.addEventListener('animationend', (event) => {
    if (event.target === words) words.remove();
  });
  app.append(words);
}

/** Whether this page was opened anew, not reloaded or come back to. */
function followedALink(): boolean {
  const [visit] = performance.getEntriesByType('navigation');
  return visit instanceof PerformanceNavigationTiming && visit.type === 'navigate';
}

function reducedMotion(): boolean {
  return matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** Puts up a page that follows the lake, under a header with a bell for it. */
function mount(page: Page, main: HTMLElement, view: LakeView): void {
  page.view = view;
  if (document.body.dataset.ground === 'lake') page.lake.rest(false);
  main.append(view.element);
  dress(page);
  view.enter();
}

function changeTheme(page: Page, theme: Theme): void {
  page.theme = theme;
  if (page.sitting || (page.view && !page.view.themed)) dress(page);
  else void redraw(page);
}

/** Gives what is up the page's theme without building it again, so a story or a minute goes on where it was. */
function dress(page: Page): void {
  document.documentElement.dataset.theme = page.theme;
  page.lake.look(page.theme, page.hemisphere);
  const giveBack = holdControl(document);
  document.querySelector('header.top')?.replaceWith(header(page));
  giveBack();
}

function isFirstVisit(page: Page, listing: Listing): boolean {
  return page.store.kind === 'browser' && listing.sits.length === 0 && listing.problems.length === 0;
}

/** The first visit, kept for the life of the page so that coming back to it lands where the scroll was. */
function story(page: Page, cutShort: Unfinished[]): FirstVisit {
  page.story ??= new FirstVisit(exampleSit(), {
    lake: page.lake,
    inkOf,
    bell: () => ringPageBell(page),
    song: page.song,
    floating: page.examples,
    heron: page.heron,
    reduced: reducedMotion(),
    today: new Date(),
    onImport: (files) => void importInto(page, files),
    arriving: page.arriving,
  });
  page.story.say(recoveryNotesFor(page, cutShort), couldntImport(page.importProblems));
  page.importProblems = [];
  return page.story;
}

function minute(page: Page): MinutePage {
  return new MinutePage({
    lake: page.lake,
    ink: (theme) => inkOf('breath', theme),
    bell: () => ringPageBell(page),
    keyboard: matchMedia('(hover: hover)').matches,
    home: () => (location.hash = '#/'),
    now: () => performance.now() / 1000,
    today: () => new Date(),
  });
}

function ringPageBell(page: Page): void {
  if (page.bellOn) page.bell.ring();
}

function home(page: Page, listing: Listing, cutShort: Unfinished[]): { view: LakeView; paint: () => void } {
  const row = practiceRow(practices(listing), (practice) => practiceCanvas(page, practice, ROW_SEAL_PX));
  const wall = wallPage(listing, {
    theme: page.theme,
    hemisphere: page.hemisphere,
    draw: (sit, theme) => sealPicture(sit.seal, theme),
  });
  const controls = transferControls(
    () => void exportAll(page.store, saveFile, progress),
    (files) => void importInto(page, files),
  );
  const view = new HomeView(listing, {
    lake: page.lake,
    floating: page.floating,
    beneath: [page.sitOnWater],
    heron: page.heron,
    handOver: () => page.sitOnWater.handOver(),
    canBegin: page.browser !== null,
    joined: page.joined,
    today: new Date(),
    notes: [recoveryNotesFor(page, cutShort), couldntImport(page.importProblems), keepNoteFor(page, listing)],
    below: [row.element, wall, controls],
  });
  page.joined = null;
  page.importProblems = [];
  return { view, paint: row.paint };
}

function recoveryNotesFor(page: Page, cutShort: Unfinished[]): HTMLElement | null {
  return recoveryNotes(cutShort, {
    recover: (found) => void recover(page, found),
    discard: (id) => void discard(page, id),
  });
}

/** The sits cut short in this browser that no tab is still sitting. */
async function unfinished(page: Page): Promise<Unfinished[]> {
  if (!page.browser) return [];
  return unfinishedSits(page.browser.journals, page.browser.locks, { readJournal, assembleJournal });
}

async function recover(page: Page, found: Extract<Unfinished, { text: string }>): Promise<void> {
  const browser = page.browser;
  if (!browser) return;
  try {
    await recoverSit(found, browser.journals, (session) => browser.store.keepSit(session), { readJournal, assembleJournal });
    toast(recoveredText(found.summary));
  } catch (err) {
    toast(message(err));
  }
  void redraw(page);
}

async function discard(page: Page, id: string): Promise<void> {
  await page.browser?.journals.remove(id);
  void redraw(page);
}

/** Builds what is up again, with the scroll and the header's focus where they were. */
async function redraw(page: Page): Promise<void> {
  const [scrolled, giveBack] = [scrollY, holdControl(document)];
  page.kept.forget();
  page.showing = null;
  await render(page);
  scrollTo(0, scrolled);
  giveBack();
}

/**
 * Begin a sit, once the browser has said whether it can reach a strap, with
 * any sits cut short below: a tab reopened after a crash comes back here.
 */
function choosing(page: Page, browser: Browser): LakeView {
  const choices = readChoices(localStorage);
  const notes = el('div', { class: 'notes' });
  const holder = el('div', {});
  const problem = page.beginProblem;
  page.beginProblem = null;
  void unfinished(page).then((cutShort) => notes.replaceChildren(...[recoveryNotesFor(page, cutShort)].filter((n) => n !== null)));
  void bluetoothState(bluetoothOf(navigator), isBrave(navigator)).then((state) =>
    holder.replaceChildren(
      beginPage(
        choices,
        state,
        {
          connect: (made) => connect(page, browser, made),
          simulate: (made) =>
            startSit(page, browser, simulatedStrap(simulator(Math.floor(Math.random() * 2 ** 32)), browserClock), made),
        },
        problem,
      ),
    ),
  );
  const element = el('div', { class: 'choosing', tabindex: '-1' }, holder, notes);
  const escape = (event: KeyboardEvent) => {
    if (event.key === 'Escape') location.hash = '#/';
  };
  return {
    element,
    enter: () => {
      page.lake.show(page.sitOnWater, page.heron);
      void page.lake.go('choose');
      void page.store.list().then(({ sits }) => {
        if (page.view?.element === element) page.lake.seat(sits.length === 0);
      });
      addEventListener('keydown', escape);
      element.focus({ preventScroll: true });
    },
    leave: () => removeEventListener('keydown', escape),
  };
}

/** Opens the browser's strap picker on the click, and begins the sit once a strap is connected. */
async function connect(page: Page, browser: Browser, choices: SitChoices): Promise<void> {
  const bluetooth = bluetoothOf(navigator);
  if (!bluetooth) return;
  saveChoices(localStorage, choices);
  let strap: Strap | null;
  const stillWanted = () => parseRoute(location.hash).page === 'begin';
  try {
    strap = await connectStrap(bluetooth, browserClock);
  } catch (err) {
    if (!stillWanted()) return;
    page.beginProblem = message(err);
    void render(page);
    return;
  }
  if (strap && !stillWanted()) strap.close();
  else if (strap) await startSit(page, browser, strap, choices);
}

async function startSit(page: Page, browser: Browser, strap: Strap, choices: SitChoices): Promise<void> {
  if (page.sitting) {
    strap.close();
    return;
  }
  page.sitting = true;
  page.showing = null;
  page.view?.leave();
  page.view = null;
  page.lake.show(page.sitOnWater);
  const deps = flowDeps(page, browser, document.getElementById('app')!);
  try {
    await runSit(strap, choices, deps);
  } catch (err) {
    page.beginProblem = message(err);
    deps.goTo('#/begin');
  } finally {
    page.sitting = false;
  }
}

function flowDeps(page: Page, browser: Browser, app: HTMLElement): FlowDeps {
  return {
    show: (element) => {
      const before = app.querySelector('main');
      app.replaceChildren(element);
      if (before) fadeOut(app, before, scrollY);
    },
    clock: browserClock,
    keep: (session) => browser.store.keepSit(session),
    journals: browser.journals,
    locks: browser.locks,
    screen: browserScreen(document, navigator),
    bell: (mode) => new Bell(audioContext, mode),
    frames: browserFrames,
    lake: {
      go: (place, secs) => page.lake.go(place, secs),
      show: (picture) => page.sitOnWater.show(picture),
      beat: () => {
        page.lake.seat(true);
        page.lake.beat();
      },
      join: (file) => (page.joined = file),
    },
    readSession: (session) => readSit(new TextEncoder().encode(session)),
    savePng: (seal) =>
      void sealPng(sealPicture(seal, page.theme), 2048, PAPER[page.theme])
        .then((png) => saveFile(png, downloadName(seal.caption.startedAt, seal.practice, 'seal', 'png')))
        .catch(failed),
    saveSession: (session, name) => saveFile(new Blob([session], { type: 'application/json' }), name),
    goTo: (hash) => {
      page.sitting = false;
      page.kept.forget();
      if (location.hash === hash) void render(page);
      else location.hash = hash;
    },
    newId: () => crypto.randomUUID(),
    reduced: reducedMotion(),
    touch: matchMedia('(pointer: coarse)').matches,
    log: (line) => console.debug(`pulse: ${line}`),
  };
}

/** One audio context for the page's bells, made on the first click that needs one. */
let audio: AudioLike | null = null;

function audioContext(): AudioLike | null {
  try {
    audio ??= new AudioContext();
  } catch {
    audio = null;
  }
  return audio;
}

/** The note that this browser may clear its sits, while there are sits to lose and it hasn't been dismissed. */
function keepNoteFor(page: Page, listing: Listing): HTMLElement | null {
  if (!page.keepNote || listing.sits.length === 0) return null;
  const note = keepNote(
    () => void exportAll(page.store, saveFile, progress),
    () => {
      dismissKeepNote(localStorage);
      page.keepNote = false;
      note.remove();
    },
  );
  return note;
}

/** Imports the files, then draws the home page again from a fresh listing. */
async function importInto(page: Page, files: File[], folders: string[] = []): Promise<void> {
  const totals = await importFiles(page.store, files, progress, folders);
  page.importProblems = totals.invalid;
  if (totals.added > 0 && page.store.kind === 'browser') void askToKeep(page);
  page.kept.forget();
  page.showing = null;
  if (parseRoute(location.hash).page === 'wall') void render(page);
  else location.hash = '#/';
}

/** Asks the browser to keep its sits for good. Some ask the sitter in turn, so nothing waits for the answer. */
async function askToKeep(page: Page): Promise<void> {
  page.keepNote = await needsKeepNote(navigator.storage, localStorage, true);
  if (!page.keepNote) document.querySelector('.keep-note')?.remove();
}

function practiceView(page: Page, listing: Listing, name: string): { view: LakeView; paint: () => void } {
  const view = practicePage(
    practices(listing),
    name,
    {
      theme: page.theme,
      hemisphere: page.hemisphere,
      draw: (sit, theme) => sealPicture(sit.seal, theme),
      seal: (practice) => practiceCanvas(page, practice, LARGE_SEAL_PX),
      numbers: { weeks: weeksOf, portrait: portraitOf, ink: (practice) => inkOf(practice, page.theme) },
      chartWidth: chartWidth(),
    },
  );
  const element = el('div', {}, el('a', { class: 'back', href: '#/' }, '← all sits'), view.element);
  return { view: { element, themed: true, enter: () => {}, leave: () => {} }, paint: view.paint };
}

/** The width the page's charts are drawn at: the page's own, so their text stays readable on a phone. */
function chartWidth(): number {
  const room = (document.getElementById('app')?.clientWidth ?? CHART_PX.most) - APP_PADDING_PX;
  return Math.round(Math.min(CHART_PX.most, Math.max(CHART_PX.least, room)));
}

/** A practice's long exposure, drawn at twice its size and kept for this theme until its sits change. */
function practiceCanvas(page: Page, practice: Practice, cssSize: number): HTMLCanvasElement {
  const key = [page.theme, cssSize, practice.name, practice.sits.length, practice.sits[0]?.file].join('|');
  const kept = page.practiceSeals.get(key);
  if (kept) return kept;
  const size = cssSize * 2;
  const pixels = practiceSealPixels(exposureSeals(practice), size, page.theme);
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  canvas.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(pixels), size, size), 0, 0);
  page.practiceSeals.set(key, canvas);
  return canvas;
}

async function openedSit(page: Page, file: string): Promise<OpenedSit> {
  if (page.sit?.file === file) return page.sit;
  const session = await page.store.get(file);
  const opened = open(session);
  page.sit = { file, session, opened, reading: JSON.stringify(opened.reading), stretch: null };
  return page.sit;
}

function measurer(): (text: string) => number {
  const context = document.createElement('canvas').getContext('2d')!;
  context.font = `italic 100px ${LEGEND_FONT}`;
  return (text) => (context.measureText(text).width / 100) * LEGEND_FONT_SIZE;
}

async function download(kind: Kind, opened: Opened, theme: Theme, measure: (text: string) => number): Promise<void> {
  const { summary, seal } = opened;
  const name = (extension: string) => downloadName(summary.startedAt, summary.practice, kind, extension);
  if (kind === 'seal') {
    saveFile(await sealPng(sealPicture(seal, theme), 2048, PAPER[theme]), name('png'));
  } else if (kind === 'hanko') {
    saveFile(await sealPng(hankoPicture(seal), 1024, null), name('png'));
  } else if (kind === 'plotter') {
    saveFile(new Blob([plotterPicture(seal)], { type: 'image/svg+xml' }), name('svg'));
  } else {
    await document.fonts.load('700 30px Lato');
    const svg = sealPicture(seal, theme);
    const words = await wordsPng({
      seal: svg,
      legend: opened.legend,
      legendText: legendText(opened, measure),
      meta: metaLine(summary.startedAt, summary.practice, summary.durationSecs),
      note: seal.caption.note ?? '',
      paper: PAPER[theme],
      ink: svg.match(/stroke="(#[0-9a-f]{6})"/)?.[1] ?? TEXT[theme],
      text: TEXT[theme],
    });
    saveFile(words, name('png'));
  }
}

function feedback(page: Page): Feedback {
  return {
    show: toast,
    goTo: (hash) => {
      page.kept.forget();
      page.showing = null;
      if (location.hash === hash) void render(page);
      else location.hash = hash;
    },
  };
}

function toast(text: string, undo?: () => Promise<void>, waiting = false): void {
  document.querySelector('.toast')?.remove();
  const note = el('div', { class: 'toast', role: 'status' }, ...prose(text));
  if (undo) {
    const button = el('button', { class: 'link', type: 'button' }, 'undo');
    button.addEventListener('click', () => {
      note.remove();
      void undo();
    });
    note.append(' · ', button);
  }
  document.body.append(note);
  if (!waiting) setTimeout(() => note.remove(), TOAST_MS);
}

const progress: Show = (text, waiting) => toast(text, undefined, waiting);

function failed(err: unknown): void {
  toast(message(err));
}

function message(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function header(page: Page): HTMLElement {
  return pageHeader({
    theme: page.theme,
    changeTheme: () => {
      changeTheme(page, otherTheme(page.theme));
      document.cookie = prefCookie(THEME_KEY, page.theme);
    },
    bell: !page.view?.rings ? null : {
      on: page.bellOn,
      turn: (on) => {
        page.bellOn = on;
        savePageBell(() => localStorage, on);
        if (on) {
          page.bell.unlock();
          page.bell.ring();
        }
      },
    },
  });
}

function footer(page: Page): HTMLElement {
  return pageFooter({
    hemisphere: page.hemisphere,
    changeHemisphere: () => {
      page.hemisphere = page.hemisphere === 'north' ? 'south' : 'north';
      document.cookie = prefCookie(HEMISPHERE_KEY, page.hemisphere);
      void redraw(page);
    },
  });
}

boot().catch((err) => cantStart(document.getElementById('app')!, err, kind));
