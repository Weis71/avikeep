// passwordGen.ts — makes passwords and passphrases, with the browser's
// cryptographic random numbers. How hard one is to guess: passwordStrength.ts.

// ── Unbiased random helpers ──────────────────────────────────────────────────

// randInt returns a uniform integer in [0, max) using rejection sampling —
// a plain `random % max` would bias low values whenever 2^32 isn't a multiple
// of max, which is exactly the kind of subtle flaw a password generator
// cannot afford.
function randInt(max: number): number {
  if (max <= 0) throw new Error('max must be positive')
  const limit = Math.floor(0x100000000 / max) * max
  const buf = new Uint32Array(1)
  for (;;) {
    crypto.getRandomValues(buf)
    if (buf[0] < limit) return buf[0] % max
  }
}

function shuffle<T>(arr: T[]): T[] {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = randInt(i + 1)
    ;[arr[i], arr[j]] = [arr[j], arr[i]]
  }
  return arr
}

// ── Character passwords ──────────────────────────────────────────────────────

export const PASSWORD_MIN_LENGTH = 8
export const PASSWORD_MAX_LENGTH = 128

const UPPER = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
const LOWER = 'abcdefghijklmnopqrstuvwxyz'
const DIGITS = '0123456789'
const SYMBOLS = '!@#$%^&*()-_=+[]{};:,.<>?/~'

export interface PasswordOptions {
  length: number
  upper: boolean
  lower: boolean
  digits: boolean
  symbols: boolean
}

// generatePassword guarantees at least one character from every enabled
// class (so a 12-char "with symbols" password can't randomly contain none),
// then fills the rest from the combined pool and shuffles.
export function generatePassword(opts: PasswordOptions): string {
  const length = Math.min(PASSWORD_MAX_LENGTH, Math.max(PASSWORD_MIN_LENGTH, Math.floor(opts.length)))
  const classes: string[] = []
  if (opts.upper) classes.push(UPPER)
  if (opts.lower) classes.push(LOWER)
  if (opts.digits) classes.push(DIGITS)
  if (opts.symbols) classes.push(SYMBOLS)
  if (classes.length === 0) classes.push(LOWER) // never emit an empty pool

  const pool = classes.join('')
  const chars: string[] = classes.map((cls) => cls[randInt(cls.length)])
  while (chars.length < length) chars.push(pool[randInt(pool.length)])
  return shuffle(chars).join('')
}

// ── Passphrases ──────────────────────────────────────────────────────────────
// About 1,000 distinct words, so each adds about 10 bits.
export const WORDS = (
  'able acid acorn actor adapt admit adobe adult agent agree ahead aisle alarm album alert alien ' +
  'alley alloy almond aloft alpha altar amber amuse anchor angle ankle annex apex apple april apron ' +
  'arch arena argue arise armor arrow asset atlas atom attic audio august aunt autumn avid awake ' +
  'award axis bacon badge bagel baker balmy bamboo banjo barge basil basin batch beach beacon beam ' +
  'bean bear beast begin belly bench berry bike birch bison black blade blank blaze bleach blend ' +
  'blink bloom blue board boast bolt bonus book boost booth border botany bounce bowl boxer brave ' +
  'bread breeze brick bridge brief brisk broad bronze brook broom brush bubble budge bugle build ' +
  'bulb bunch bundle bunny burst cabin cable cactus camel candle canoe canyon carbon cargo carrot ' +
  'castle catch cedar cello chair chalk charm chart cheese chef cherry chess chill chin choir chop ' +
  'chord cider cinema circle citrus civic clam clap clash clay clean clerk cliff climb cloak clock ' +
  'cloud clover coach coast cobalt cocoa coil comet compass copper coral cotton couch cougar count ' +
  'cousin cove cozy crab craft crane crayon cream creek crew crisp cross crowd crown cruise crumb ' +
  'cubic cure curve cycle daily dairy daisy dance dawn decade decor deer delta denim depth desk ' +
  'dial diary dice diesel dime dine dinghy dizzy dock dolphin dome donor dough dove dozen draft ' +
  'dragon drape dream drift drill drum dune dusk dust eager eagle early earth easel east echo ' +
  'edge eject elbow elder elk elm ember emblem empty engine enjoy entry envy epic equal era ' +
  'essay ethic evening event evoke exact exile exit fable fabric falcon fancy fauna feast fern ' +
  'ferry fever fiber fiddle field fig film final finch fjord flag flame flash fleet flint float ' +
  'flock floral flour flute foam foggy forest forge fossil fox frame fresh frost fruit fudge ' +
  'funnel future gadget galaxy gallon game garden gate gaze gecko gem genre giant gift ginger ' +
  'glacier glad glass gleam glide globe glow goat gold golf goose gourd grace grain grand grape ' +
  'grasp grass gravel green grill groove grove guard guest guide guitar gulf gust habit half ' +
  'hammer happy harbor harp hatch haven hawk hazel heart hedge helm herb heron hill hinge hive ' +
  'hobby holly home honey hood horn horse hotel house hover humid hurry husk hymn icing icon ' +
  'igloo image imply index inlet input iris iron island ivory jacket jade jaguar jazz jelly ' +
  'jewel jigsaw jolly jolt joy judge juice july jumbo june jungle junior kayak kettle key kite ' +
  'kiwi knack knee knight koala lace ladder lagoon lake lamp lance lantern lapel large laser ' +
  'latch launch lava lawn layer leaf ledge legend lemon lens level lever light lilac lily limb ' +
  'lime linen lion lively lizard llama lobby local lodge loft logic lotus loyal lucky lunar ' +
  'lyric machine magnet maize major mango maple marble march marina mask mast match meadow medal ' +
  'melon mentor mercy merge merit metal meteor metro middle mild mimic mint mirth model molar ' +
  'moment month moon moose morning mosaic motor mount mouse mural music mustang narrow native navy ' +
  'nectar nest night noble north nose notch novel nurse nylon oak oasis ocean offer olive onion ' +
  'opera orbit orchid organ osprey otter outfit oval oven owl oxen ozone pact paddle pagoda palm ' +
  'panda panel pansy paper parade park parrot pasta patch path patio pause peach pearl pebble ' +
  'pedal pelican pencil penny peony pepper perch petal phone piano picnic pier pigeon pillow pilot ' +
  'pine pint pixel pizza place plaid planet plank plant plaza plum poem point polar pond poplar ' +
  'poppy porch port posy pouch powder prairie press pride prism prize prompt proof prune pulse ' +
  'puma pump punch pupil puzzle quail quart queen quest quiet quill quilt quota rabbit raccoon ' +
  'radar radio raft rail rain raisin rally ranch range rapid raven rayon reef relay relic rhyme ' +
  'ribbon rice ridge rifle rigid ring rise river roast robin rocket rodeo roof room rooster rose ' +
  'rover royal ruby rugby rustic saddle safari sage sail salad salmon salute sand satin sauce ' +
  'sauna scale scarf scene scoop scout scrub sea sedan seed sequin shade shark shelf shell shine ' +
  'ship shore shrub sierra silk silver siren sketch skill skunk sky slate sled sleek sleet slice ' +
  'slope smile snack snail snow socket sofa solar sonic sound south soy space spark sphere spice ' +
  'spider spiral splash sponge spoon sport spruce squad square squid stable stage stamp star statue ' +
  'steam steel stereo stone stool store storm stove strap straw stream street stripe stroll studio ' +
  'sugar suite summer sunny surf swan sweet swift swirl syrup table tackle tale talon tango tarp ' +
  'taupe taxi tea team tempo tender tennis tent thaw theme thorn thrive thumb thunder tidal tiger ' +
  'tilt timber tinsel toast token tomato torch totem trade trail train tram treat tree trend ' +
  'tribe triple trophy trout truce trunk tulip tunnel turbo turtle tutor tweed twig ultra umpire ' +
  'unify union unique unity upbeat urban usher utensil vacuum valley vanilla vapor vase vast velvet ' +
  'vendor venue verse vessel vest veto video vigor villa vine vinyl violet violin visa vista vivid ' +
  'vocal volume vortex voyage waffle wagon walnut walrus wander warm water wave weave wedge west ' +
  'whale wharf wheat wheel whisk widget willow wind winter wisdom wolf wonder wool word wren yacht ' +
  'yard yarn year yellow yield yogurt young zebra zenith zephyr zesty zinc zone'
).split(/\s+/)

export interface PassphraseOptions {
  words: number // 3–10
  separator: string
  capitalize: boolean
  includeNumber: boolean
}

export function generatePassphrase(opts: PassphraseOptions): string {
  const count = Math.min(10, Math.max(3, Math.floor(opts.words)))
  const parts: string[] = []
  for (let i = 0; i < count; i++) {
    let w = WORDS[randInt(WORDS.length)]
    if (opts.capitalize) w = w[0].toUpperCase() + w.slice(1)
    parts.push(w)
  }
  if (opts.includeNumber) {
    // Append 2 digits to one random word — the convention Bitwarden uses.
    const idx = randInt(parts.length)
    parts[idx] = parts[idx] + String(randInt(100)).padStart(2, '0')
  }
  return parts.join(opts.separator || '-')
}
