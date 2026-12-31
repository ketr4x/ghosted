import type { DictionaryEngine } from "./dictionary";
import type { Side } from "./protocol";

export const DAILY_GOAL = 5;
export const DAILY_STRIKES = "GHO";

// Each starter has several ways to reach an eight-letter fragment on either side.
const starters = `
ace ach act ada ade age air ala ali all alt amb ame ami ana anc and ani ant
app arc ard arg ari aro art ast ate ath att aud aut avi bal bar bat bed ber
bil bin bio bit bol bor bra bre bri bro cab cal can cap car cat cel cen cer
cha che chi cho cit cla cle cli clu com con cop cor cou cra cre cri cro cul
cur cut dar dea dec def dem den der des det dev dia dic die dis doc dou dow
dra dro eas eat eco edu eff ele eli emo emp end eng ent equ era err est eth
eva eve fac fam fer fig fil fit fli flu fre fri fur gan gar gen geo ger get
gho gin gle gon got gra gre gri gue gui han hem hen her hil hol hor hou hum
ica ide ill imp inc ind inf ini ins int ion ire ish ist lab lag lam lan lap
lar lat lau leg len let lib lic lid lif lig lin lip lis lit log los luc mac
mal man mar mas mat mel men mer met mil mis mod mon mor mos mou mul nam nat
net neu non nor not ocr oli ope opt ora ord ore org our pan par pat ped per
pet pha pho pic pie pla ple plo pol por pos pow pre pri pro put que qui ram
ran rap rat raw rea rec red ref reg rel rem ren rep res ret rev ric rid rig
rin ris rog roc rol rom ron ros rou run sal san sat sch sco sec see sel sen
ser she shi sho sil sin sit sol son sor spa spe spi spo sta ste sto str stu
sum sur tab tag tal tan tar tel ten ter the thi tho thr tic tie til tim tin
tip tom ton tou tra tre tri tro tru tur und uni urb ust val var ven ver vic
vid vin vis vol wor
`
  .trim()
  .split(/\s+/);

export interface DailyPuzzle {
  date: string;
  seed: string;
  words: string[];
}

export function dailySeed(date: string): string {
  const day = Date.parse(date) / 86_400_000;
  return starters[(day * 137) % starters.length];
}

export function makeDailyPuzzle(date: string, dict: DictionaryEngine): DailyPuzzle {
  const seed = dailySeed(date);
  const { words } = dict.getExplorerWords(seed, 4, dict.words.length);
  return { date, seed, words: words.map(({ word }) => word) };
}

// Work backwards from every possible finish. A shorter fragment is safe only
// if it can reach a finish without passing through a complete word.
export function dailyPaths({ seed, words }: DailyPuzzle) {
  const complete = new Set(words);
  const paths = new Map<string, string>();
  const target = seed.length + DAILY_GOAL;
  function visit(fragment: string, word: string) {
    if (!fragment.includes(seed) || complete.has(fragment) || paths.has(fragment)) return;
    paths.set(fragment, word);
    if (fragment.length > seed.length) {
      visit(fragment.slice(1), word);
      visit(fragment.slice(0, -1), word);
    }
  }
  for (const word of words) {
    if (word.length <= target) continue;
    for (let i = 0; i <= word.length - target; i++) {
      visit(word.slice(i, i + target), word);
    }
  }
  return { seed, complete, paths };
}

export type DailyMove = { side: Side; letter: string };

export function playDaily(board: ReturnType<typeof dailyPaths>, moves: DailyMove[]) {
  let fragment = board.seed;
  let strikes = 0;
  const turns = [];
  for (const { side, letter } of moves) {
    if (strikes === DAILY_STRIKES.length || fragment.length === board.seed.length + DAILY_GOAL)
      break;
    const attempt = side === "left" ? letter + fragment : fragment + letter;
    const outcome = board.complete.has(attempt)
      ? "word"
      : board.paths.has(attempt)
        ? "safe"
        : "blocked";
    if (outcome === "safe") fragment = attempt;
    else strikes++;
    turns.push({ side, attempt, outcome });
  }
  const score = fragment.length - board.seed.length;
  const won = score === DAILY_GOAL;
  return { fragment, strikes, turns, score, won, done: won || strikes === DAILY_STRIKES.length };
}

export function dailyShare(date: string, game: ReturnType<typeof playDaily>) {
  const trail = game.turns.map((turn) => (turn.outcome === "safe" ? "🟩" : "🟥")).join("");
  return `GHOSTED Daily · ${date}\n${trail} ${game.score}/${DAILY_GOAL}\n${game.strikes} strike${game.strikes === 1 ? "" : "s"}`;
}
