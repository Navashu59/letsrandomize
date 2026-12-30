/* Page-scoped Random Sentence Generator.
   Reads RandomEngine.WORDS dynamically and classifies words on this page.
   Unclassified lexicon entries never enter generation pools. */
(function (global) {
  'use strict';

  var ADVERBS = ['quickly', 'slowly', 'carefully', 'eagerly', 'boldly', 'quietly', 'happily', 'bravely', 'gently', 'fiercely', 'suddenly', 'gracefully', 'nervously', 'proudly', 'calmly'];

  var AN_EXCEPTIONS = {
    hour: true, honest: true, honor: true, honour: true, heir: true, heiress: true, homage: true
  };
  var A_EXCEPTIONS = {
    useful: true, user: true, unique: true, university: true, unit: true, united: true,
    usual: true, unicorn: true, uniform: true, union: true, universal: true, use: true,
    european: true, one: true, once: true, utensil: true, utility: true
  };

  function noun(cls, sense, reason) {
    return { class: cls, sense: sense, reason: reason, review: 'classified' };
  }
  function verb(styles, sense, structure, reason, extra) {
    var rec = {
      base: extra && extra.base ? extra.base : undefined,
      styles: styles,
      sense: sense,
      structure: structure,
      reason: reason,
      review: 'classified',
      thirdSingular: extra && extra.thirdSingular ? extra.thirdSingular : null,
      plural: extra && extra.plural ? extra.plural : null
    };
    if (extra && extra.source) rec.source = extra.source;
    if (extra && extra.structural) rec.structural = extra.structural;
    return rec;
  }
  function adj(use, reason, extra) {
    return {
      use: use,
      reason: reason,
      review: 'classified',
      determinerMode: extra && extra.determinerMode ? extra.determinerMode : 'default'
    };
  }

  var NOUNS = {
    time: noun('uncountable', 'duration or clock time as a mass', 'Mass sense: some/the time; not a counted occasion in this generator.'),
    year: noun('singular_countable', 'a calendar year', 'Counted unit.'),
    people: noun('plural', 'persons as a group', 'Plural noun; takes base verbs and Some/The, never This/That.'),
    way: noun('singular_countable', 'a manner or route', 'Counted.'),
    day: noun('singular_countable', 'a calendar day', 'Counted.'),
    man: noun('singular_countable', 'an adult male person', 'Counted.'),
    woman: noun('singular_countable', 'an adult female person', 'Counted.'),
    child: noun('singular_countable', 'a young person', 'Lexicon has child, not children.'),
    world: noun('singular_countable', 'the earth or a domain', 'Counted/definite world sense.'),
    life: noun('singular_countable', 'a living existence', 'A/every life is the sense used here.'),
    hand: noun('singular_countable', 'a body part', 'Counted.'),
    part: noun('singular_countable', 'a piece of a whole', 'Counted.'),
    place: noun('singular_countable', 'a location', 'Counted.'),
    case: noun('singular_countable', 'an instance or container', 'Counted.'),
    week: noun('singular_countable', 'a seven-day period', 'Counted.'),
    company: noun('singular_countable', 'a business firm', 'Counted firm sense.'),
    system: noun('singular_countable', 'an organized set', 'Counted.'),
    program: noun('singular_countable', 'a plan or software program', 'Counted.'),
    question: noun('singular_countable', 'an inquiry', 'Counted.'),
    work: noun('uncountable', 'labor or effort', 'Mass labor sense; not a counted artwork.'),
    government: noun('singular_countable', 'a governing body', 'Counted institution.'),
    number: noun('singular_countable', 'a numeral or quantity label', 'Counted.'),
    night: noun('singular_countable', 'a night-time period', 'Counted.'),
    point: noun('singular_countable', 'a detail or location', 'Counted.'),
    home: noun('singular_countable', 'a dwelling', 'Counted.'),
    water: noun('uncountable', 'the liquid', 'Mass noun.'),
    room: noun('singular_countable', 'an indoor space', 'Counted.'),
    mother: noun('singular_countable', 'a female parent', 'Counted.'),
    area: noun('singular_countable', 'a region', 'Counted.'),
    money: noun('uncountable', 'currency as a mass', 'Mass noun.'),
    story: noun('singular_countable', 'a narrative', 'Counted.'),
    fact: noun('singular_countable', 'a true piece of information', 'Counted.'),
    month: noun('singular_countable', 'a calendar month', 'Counted.'),
    lot: noun('singular_countable', 'a set or plot', 'Counted lot sense, not the quantifier a lot of.'),
    right: noun('singular_countable', 'a moral or legal entitlement', 'Counted right, not the adjective.'),
    study: noun('singular_countable', 'a research project or room', 'Counted.'),
    book: noun('singular_countable', 'a written volume', 'Counted.'),
    eye: noun('singular_countable', 'an organ of sight', 'Counted.'),
    job: noun('singular_countable', 'a paid role or task', 'Counted.'),
    word: noun('singular_countable', 'a lexical item', 'Counted.'),
    business: noun('singular_countable', 'a commercial firm', 'Counted firm sense.'),
    issue: noun('singular_countable', 'a problem or edition', 'Counted.'),
    side: noun('singular_countable', 'a face or faction', 'Counted.'),
    kind: noun('singular_countable', 'a type', 'Counted kind, not the adjective.'),
    head: noun('singular_countable', 'a body part or leader', 'Counted.'),
    house: noun('singular_countable', 'a building', 'Counted.'),
    service: noun('singular_countable', 'a helpful act or public service', 'Counted.'),
    friend: noun('singular_countable', 'a companion', 'Counted.'),
    father: noun('singular_countable', 'a male parent', 'Counted.'),
    power: noun('uncountable', 'strength or authority as a mass', 'Mass sense used here.'),
    hour: noun('singular_countable', 'a 60-minute period', 'Counted; silent h so an hour.'),
    game: noun('singular_countable', 'a contest or pastime', 'Counted.'),
    line: noun('singular_countable', 'a mark or row', 'Counted.'),
    end: noun('singular_countable', 'a finish or extremity', 'Counted.'),
    member: noun('singular_countable', 'a person in a group', 'Counted.'),
    law: noun('singular_countable', 'a rule', 'Counted statute sense.'),
    car: noun('singular_countable', 'a vehicle', 'Counted.'),
    city: noun('singular_countable', 'a large town', 'Counted.'),
    community: noun('singular_countable', 'a group of people', 'Counted group, grammatically singular.'),
    name: noun('singular_countable', 'a label for a person or thing', 'Counted.'),
    president: noun('singular_countable', 'a head of state or organization', 'Counted.'),
    team: noun('singular_countable', 'a group acting as one', 'Counted; singular agreement in this generator.'),
    minute: noun('singular_countable', 'a 60-second period', 'Counted.'),
    idea: noun('singular_countable', 'a thought', 'Counted.'),
    body: noun('singular_countable', 'a physical body', 'Counted.'),
    information: noun('uncountable', 'facts as a mass', 'Mass noun.'),
    back: noun('singular_countable', 'the rear body part or reverse side', 'Counted noun sense.'),
    parent: noun('singular_countable', 'a mother or father', 'Counted.'),
    face: noun('singular_countable', 'the front of the head', 'Counted.'),
    others: noun('excluded', 'other people', 'Pronoun-like plural; excluded from this page.'),
    level: noun('singular_countable', 'a stage or height', 'Counted.'),
    office: noun('singular_countable', 'a workplace room or bureau', 'Counted.'),
    door: noun('singular_countable', 'a hinged barrier', 'Counted. Shared lexicon lists door twice; pools unique it.'),
    health: noun('uncountable', 'wellbeing as a mass', 'Mass noun.'),
    person: noun('singular_countable', 'a human being', 'Counted; plural people is a separate lemma.'),
    art: noun('uncountable', 'creative work as a mass', 'Mass sense used here.'),
    war: noun('singular_countable', 'an armed conflict', 'Counted.'),
    history: noun('uncountable', 'the past as a field', 'Mass/academic sense.'),
    party: noun('singular_countable', 'a gathering or political group', 'Counted.'),
    result: noun('singular_countable', 'an outcome', 'Counted.'),
    change: noun('singular_countable', 'an alteration', 'Counted noun sense.'),
    morning: noun('singular_countable', 'the early day', 'Counted.'),
    reason: noun('singular_countable', 'a cause or justification', 'Counted.'),
    research: noun('uncountable', 'investigation as a mass', 'Mass noun.'),
    girl: noun('singular_countable', 'a female child', 'Counted.'),
    guy: noun('singular_countable', 'a man, informal', 'Counted.'),
    moment: noun('singular_countable', 'a short time', 'Counted.'),
    air: noun('uncountable', 'the atmosphere as a mass', 'Mass noun.'),
    teacher: noun('singular_countable', 'an educator', 'Counted.'),
    force: noun('singular_countable', 'a power or organized group', 'Counted force sense.'),
    education: noun('uncountable', 'learning as a mass', 'Mass noun.'),
    dog: noun('singular_countable', 'the animal', 'Counted.'),
    cat: noun('singular_countable', 'the animal', 'Counted.'),
    tree: noun('singular_countable', 'the plant', 'Counted.'),
    bird: noun('singular_countable', 'the animal', 'Counted.'),
    sun: noun('singular_countable', 'the star', 'Counted/definite sun sense.'),
    star: noun('singular_countable', 'a celestial body', 'Counted.'),
    moon: noun('singular_countable', 'the natural satellite', 'Counted.'),
    fire: noun('singular_countable', 'a burning event', 'Counted fire sense.'),
    ocean: noun('singular_countable', 'a large sea', 'Counted.'),
    river: noun('singular_countable', 'a flowing watercourse', 'Counted.'),
    mountain: noun('singular_countable', 'a large landform', 'Counted.'),
    flower: noun('singular_countable', 'a bloom', 'Counted.'),
    rain: noun('uncountable', 'falling water as a mass', 'Mass noun.'),
    wind: noun('uncountable', 'moving air as a mass', 'Mass sense used here.'),
    stone: noun('singular_countable', 'a small rock', 'Counted.'),
    cloud: noun('singular_countable', 'a visible vapor mass', 'Counted.'),
    island: noun('singular_countable', 'land surrounded by water', 'Counted.'),
    bridge: noun('singular_countable', 'a crossing structure', 'Counted.'),
    garden: noun('singular_countable', 'a cultivated plot', 'Counted.'),
    forest: noun('singular_countable', 'a large wooded area', 'Counted.'),
    snow: noun('uncountable', 'frozen precipitation as a mass', 'Mass noun.'),
    light: noun('singular_countable', 'a lamp or beam', 'Counted noun sense.'),
    shadow: noun('singular_countable', 'a dark shape from blocked light', 'Counted.'),
    dream: noun('singular_countable', 'a sleep vision or hope', 'Counted.'),
    music: noun('uncountable', 'organized sound as a mass', 'Mass noun.'),
    song: noun('singular_countable', 'a musical piece', 'Counted.'),
    dance: noun('singular_countable', 'a dance event or form', 'Counted noun sense.'),
    food: noun('uncountable', 'nourishment as a mass', 'Mass noun.'),
    heart: noun('singular_countable', 'the organ or center', 'Counted.'),
    love: noun('uncountable', 'affection as a mass', 'Mass noun sense.'),
    hope: noun('uncountable', 'expectation as a mass', 'Mass noun.'),
    fear: noun('uncountable', 'the emotion as a mass', 'Mass emotion sense.'),
    peace: noun('uncountable', 'calm or absence of war', 'Mass noun.'),
    truth: noun('uncountable', 'that which is true, as a mass', 'Mass noun.'),
    window: noun('singular_countable', 'an opening in a wall', 'Counted.'),
    road: noun('singular_countable', 'a route for vehicles', 'Counted.'),
    path: noun('singular_countable', 'a track', 'Counted.'),
    field: noun('singular_countable', 'an open area or domain', 'Counted.'),
    wave: noun('singular_countable', 'a moving ridge of water or a gesture', 'Counted.'),
    flame: noun('singular_countable', 'a tongue of fire', 'Counted.'),
    seed: noun('singular_countable', 'a plant seed', 'Counted.'),
    leaf: noun('singular_countable', 'a plant leaf', 'Counted.'),
    root: noun('singular_countable', 'an underground plant part', 'Counted.'),
    sky: noun('singular_countable', 'the atmosphere overhead', 'Counted/definite sky sense.'),
    earth: noun('singular_countable', 'the planet or soil', 'Counted/definite earth sense.'),
    spirit: noun('singular_countable', 'a soul or mood', 'Counted.'),
    voice: noun('singular_countable', 'speaking sound', 'Counted.'),
    sound: noun('singular_countable', 'an audible event', 'Counted.'),
    color: noun('singular_countable', 'a hue', 'Counted.')
  };

  var VERBS = {
    be: verb([], 'copula', 'linking; needs a complement', 'Not used in SV/SVO templates. Inflection is/are is still defined. Keep out of Simple.', { thirdSingular: 'is', plural: 'are' }),
    have: verb(['standard', 'extended'], 'possess or hold', 'transitive object', 'Needs an object in this generator; not a Simple SV verb.', { thirdSingular: 'has' }),
    do: verb(['standard', 'extended'], 'perform', 'transitive object', 'Simple "does" is incomplete; takes an object.', { thirdSingular: 'does' }),
    say: verb(['standard', 'extended'], 'utter words', 'transitive object', 'Typically needs said content as object.'),
    go: verb(['simple'], 'move, travel, or leave', 'intransitive SV', 'Restored to Simple. A destination is optional, not a required argument of the common intransitive sense. Odd random subjects are semantic, not a missing object.', { thirdSingular: 'goes', source: 'Wiktionary go, verb sense 1: intransitive “To move through space”; Merriam-Webster go, intransitive sense 2a: “to move out of or away from a place expressed or implied : leave, depart”, example “It\'s late. We need to go.”', structural: 'complete intransitive clause; no required object, complement, or locative' }),
    get: verb(['standard', 'extended'], 'obtain', 'transitive object', 'Needs an object in the common obtain sense.'),
    make: verb(['standard', 'extended'], 'create or cause', 'transitive object', 'Needs an object.'),
    know: verb(['standard', 'extended'], 'have knowledge of', 'transitive object', 'Needs an object.'),
    think: verb(['simple'], 'use the mind', 'intransitive SV', 'Simple "thinks" can stand; "thinks a noun" is not the common pattern.'),
    take: verb(['standard', 'extended'], 'grab or accept', 'transitive object', 'Needs an object.'),
    see: verb(['standard', 'extended'], 'perceive with the eyes', 'transitive object', 'Common sense takes an object; Simple "sees" is too incomplete.'),
    come: verb(['simple'], 'move nearer or arrive', 'intransitive SV', 'Restored to Simple. Come can stand without a destination in the common arrive/move-nearer sense. A missing place phrase is optional, not a structural gap.', { source: 'Wiktionary come, verb: intransitive “To move nearer to the point of perspective” and intransitive “To arrive.”', structural: 'complete intransitive clause; destination is not required' }),
    want: verb(['standard', 'extended'], 'desire', 'transitive object', 'Needs an object.'),
    look: verb([], 'direct the eyes', 'needs a complement or particle', 'Simple "looks" is incomplete; "looks a noun" is not English. Excluded.'),
    use: verb(['standard', 'extended'], 'employ', 'transitive object', 'Needs an object.'),
    find: verb(['standard', 'extended'], 'discover', 'transitive object', 'Needs an object.'),
    give: verb([], 'transfer to a recipient', 'ditransitive / two-object', 'Cambridge: typically two objects or to-recipient. One object is incomplete here.'),
    tell: verb(['standard', 'extended'], 'narrate or inform of', 'transitive object', 'Can take a single object such as a story or fact.'),
    work: verb(['simple'], 'perform labor', 'intransitive SV', 'Simple "works" stands; transitive "work the land" is a different sense.'),
    call: verb(['standard', 'extended'], 'name or phone', 'transitive object', 'Needs an object.'),
    try: verb(['simple', 'standard', 'extended'], 'attempt; sample', 'SV or transitive object', 'Simple attempt sense and Standard sample/attempt-object sense reviewed separately.'),
    ask: verb(['simple', 'standard', 'extended'], 'pose a question', 'SV or transitive object', 'Simple "asks" can stand; Standard takes a question/person object.'),
    need: verb(['standard', 'extended'], 'require', 'transitive object', 'Needs an object.'),
    feel: verb(['standard', 'extended'], 'experience by touch or emotion', 'transitive object', 'Simple "feels" needs a complement; object sense is used in Standard.'),
    become: verb([], 'come to be', 'linking; needs complement', 'Requires a complement, not a bare object or Simple SV.'),
    leave: verb(['simple', 'standard', 'extended'], 'depart; go away from', 'SV or transitive object', 'Simple depart and Standard leave-a-place senses reviewed separately.'),
    put: verb([], 'place somewhere', 'object + location', 'Needs a locative complement; "puts a book" is incomplete.'),
    mean: verb([], 'signify', 'typically clausal or specific complement', 'Random noun objects are usually unnatural; excluded rather than force SVO.'),
    keep: verb(['standard', 'extended'], 'retain', 'transitive object', 'Needs an object.'),
    let: verb([], 'allow', 'object + verb', 'Needs a following verb/object pattern this generator does not build.'),
    begin: verb(['simple', 'standard', 'extended'], 'start', 'SV or transitive object', 'Events can begin alone; Standard can begin an activity noun.'),
    seem: verb([], 'appear to be', 'linking; needs complement', 'Requires a complement.'),
    help: verb(['simple', 'standard', 'extended'], 'assist', 'SV or transitive object', 'Can stand alone or take an object.'),
    show: verb(['standard', 'extended'], 'display', 'transitive object', 'Needs an object in this generator.'),
    hear: verb(['simple', 'standard', 'extended'], 'perceive sound', 'SV or transitive object', 'Can stand or take a sound/object.'),
    play: verb(['simple', 'standard', 'extended'], 'engage in play; perform', 'SV or transitive object', 'Simple play and Standard play-a-game reviewed separately.'),
    run: verb(['simple', 'standard', 'extended'], 'move fast; operate', 'SV or transitive object', 'Simple run and Standard run-a-company/system reviewed separately.'),
    move: verb(['simple', 'standard', 'extended'], 'change position', 'SV or transitive object', 'Can stand or take an object.'),
    live: verb(['simple'], 'be alive or reside', 'intransitive SV', 'Simple "lives" stands; "live a life" is a cognate object, not used.'),
    believe: verb(['simple', 'standard', 'extended'], 'accept as true', 'SV or transitive object', 'Can stand or take an object.'),
    hold: verb(['standard', 'extended'], 'grasp', 'transitive object', 'Needs an object.'),
    bring: verb(['standard', 'extended'], 'carry to a place', 'transitive object', 'Takes a direct object; location can be omitted more readily than with put.'),
    happen: verb(['simple'], 'occur or take place', 'intransitive SV', 'Restored to Simple. The common sense is intransitive “occur”. A time or circumstance is optional. Random subjects can sound odd; that is not a missing argument.', { source: 'Wiktionary happen, verb sense 1: intransitive “To occur or take place.” Example: “I hear there\'re fireworks happening tonight.”', structural: 'complete intransitive clause; no required object or complement' }),
    write: verb(['simple', 'standard', 'extended'], 'form words', 'SV or transitive object', 'Can stand or take a text object.'),
    provide: verb(['standard', 'extended'], 'supply', 'transitive object', 'Needs an object.'),
    sit: verb(['simple'], 'be seated', 'intransitive SV', 'Completes a Simple sentence.'),
    stand: verb(['simple'], 'be upright', 'intransitive SV', 'Completes a Simple sentence.'),
    lose: verb(['simple', 'standard', 'extended'], 'fail to win; misplace', 'SV or transitive object', 'Team can lose alone; Standard can lose an object.'),
    pay: verb(['simple', 'standard', 'extended'], 'give money', 'SV or transitive object', 'Can stand or take a payment/object.'),
    meet: verb(['standard', 'extended'], 'encounter', 'transitive object', 'Typically needs an object.'),
    include: verb(['standard', 'extended'], 'contain as a part', 'transitive object', 'Needs an object.'),
    continue: verb(['simple', 'standard', 'extended'], 'keep going', 'SV or transitive object', 'Can stand or take an activity object.'),
    set: verb(['standard', 'extended'], 'put in place or assign', 'transitive object', 'Needs an object in the common sense.'),
    learn: verb(['simple', 'standard', 'extended'], 'gain knowledge', 'SV or transitive object', 'Can stand or take a subject/skill object.'),
    change: verb(['simple', 'standard', 'extended'], 'become different; alter', 'SV or transitive object', 'Simple change-of-state and Standard alter-object reviewed separately.'),
    lead: verb(['standard', 'extended'], 'guide', 'transitive object', 'Typically needs an object or path; object sense used here.'),
    understand: verb(['simple', 'standard', 'extended'], 'grasp meaning', 'SV or transitive object', 'Can stand or take an object.'),
    watch: verb(['simple', 'standard', 'extended'], 'observe', 'SV or transitive object', 'Can stand or take an object.'),
    follow: verb(['standard', 'extended'], 'go after', 'transitive object', 'Typically needs an object.'),
    stop: verb(['simple', 'standard', 'extended'], 'cease; halt', 'SV or transitive object', 'Can stand or take an object.'),
    create: verb(['standard', 'extended'], 'bring into being', 'transitive object', 'Needs an object.'),
    speak: verb(['simple', 'standard', 'extended'], 'talk; use a language', 'SV or transitive object', 'Simple speak and Standard speak-a-language/word reviewed separately.'),
    read: verb(['simple', 'standard', 'extended'], 'interpret writing', 'SV or transitive object', 'Can stand or take a text object.'),
    allow: verb(['standard', 'extended'], 'permit', 'transitive object', 'Needs an object.'),
    add: verb(['standard', 'extended'], 'combine or include', 'transitive object', 'Needs an object.'),
    spend: verb(['standard', 'extended'], 'use up time or money', 'transitive object', 'Needs an object.'),
    grow: verb(['simple', 'standard', 'extended'], 'increase; cultivate', 'SV or transitive object', 'Simple grow and Standard grow-food reviewed separately.'),
    open: verb(['simple', 'standard', 'extended'], 'become or make unshut', 'SV or transitive object', 'Door can open; person can open an object.'),
    walk: verb(['simple'], 'go on foot', 'intransitive SV', 'Simple "walks" stands; "walk the dog" is a narrower sense not used.'),
    win: verb(['simple', 'standard', 'extended'], 'be victorious', 'SV or transitive object', 'Can stand or take a prize/game object.'),
    offer: verb(['standard', 'extended'], 'present for acceptance', 'transitive object', 'Needs an object.'),
    remember: verb(['simple', 'standard', 'extended'], 'keep in mind', 'SV or transitive object', 'Can stand or take an object.'),
    love: verb(['standard', 'extended'], 'feel deep affection', 'transitive object', 'Typically needs an object.'),
    consider: verb(['standard', 'extended'], 'think about', 'transitive object', 'Needs an object.'),
    appear: verb(['simple'], 'become visible', 'intransitive SV', 'Restored to Simple. The common become-visible sense is intransitive and does not need a complement. The separate copulative “appear happy” sense is unused here.', { source: 'Wiktionary appear, verb sense 1: intransitive “To come or be in sight; to be in view; to become visible.” Copulative sense 5, “To seem”, is a different sense.', structural: 'complete intransitive clause in the become-visible sense; complement belongs to the unused seem sense' }),
    buy: verb(['standard', 'extended'], 'purchase', 'transitive object', 'Needs an object.'),
    wait: verb(['simple'], 'stay until something happens', 'intransitive SV', 'Completes a Simple sentence; "wait for" is not this template.'),
    serve: verb(['simple', 'standard', 'extended'], 'perform duty; provide', 'SV or transitive object', 'Can stand or take an object.'),
    die: verb(['simple'], 'stop living', 'intransitive SV', 'Wiktionary: primarily intransitive. Cognate "die a death" is not used. Never Standard object.'),
    send: verb(['standard', 'extended'], 'cause to go', 'transitive object', 'Takes a direct object.'),
    expect: verb(['standard', 'extended'], 'anticipate', 'transitive object', 'Needs an object.'),
    build: verb(['standard', 'extended'], 'construct', 'transitive object', 'Needs an object.'),
    stay: verb(['simple'], 'remain in a place', 'intransitive SV', 'Restored to Simple. The first intransitive sense is “remain in a particular place”. A place phrase is common but not required to complete the clause. The copulative “stay calm” sense is unused here.', { source: 'Wiktionary stay, verb sense 1: intransitive “To remain in a particular place, especially for a definite or short period of time”. Example: “Stay, I command you”.', structural: 'complete intransitive clause; locative is optional, not required' }),
    fall: verb(['simple'], 'drop downward', 'intransitive SV', 'Completes a Simple sentence.'),
    cut: verb(['standard', 'extended'], 'divide with a blade', 'transitive object', 'Needs an object.'),
    reach: verb(['standard', 'extended'], 'arrive at or stretch to', 'transitive object', 'Needs an object in the common sense.'),
    kill: verb(['standard', 'extended'], 'cause death', 'transitive object', 'Needs an object.'),
    remain: verb(['simple'], 'stay behind or continue to exist', 'intransitive SV', 'Restored to Simple. The intransitive “continue to exist / be left” sense forms a complete clause. The copulative “remain hungry” sense is a separate sense and is unused here.', { source: 'Wiktionary remain, verb sense 1: “To stay after others or other parts have been removed”, example “only 5 candidates remained.” Oxford Advanced Learner\'s: intransitive “Only about half of the original workforce remains.” Cambridge: B2 [I] “Only a few hundred of these animals remain today.”', structural: 'complete intransitive clause in the continue-to-exist sense; complement belongs to the unused copulative sense' }),
    suggest: verb(['standard', 'extended'], 'propose', 'transitive object', 'Takes an idea/plan object.'),
    raise: verb(['standard', 'extended'], 'lift or increase', 'transitive object', 'Needs an object.'),
    pass: verb(['simple', 'standard', 'extended'], 'go by; hand over', 'SV or transitive object', 'Time can pass; Standard can pass an object.'),
    sell: verb(['simple', 'standard', 'extended'], 'exchange for money; be sold', 'SV or transitive object', 'Restored to Simple. Wiktionary marks the common exchange sense as transitive, ditransitive, and intransitive, and lists a separate ergative “be sold” sense. Standard/Extended keep the object sense.', { source: 'Wiktionary sell, verb sense 1: “(transitive, ditransitive, intransitive) To transfer goods or provide services in exchange for money”, example “Sorry, I\'m not prepared to sell.” Sense 2 ergative: “This old stock will never sell.”', structural: 'complete intransitive clause in the absolute and ergative senses; object is optional, not required' }),
    require: verb(['standard', 'extended'], 'need', 'transitive object', 'Needs an object.'),
    report: verb(['simple', 'standard', 'extended'], 'give an account; write news', 'SV or transitive object', 'Restored to Simple. The first sense is marked transitive and intransitive, and the journalism sense is ambitransitive. Standard/Extended keep the object sense. “Report to” needs a complement and is unused here.', { source: 'Wiktionary report, verb sense 1: “(transitive, intransitive) To relate details of (an event or incident)”. Sense 7: “(ambitransitive) To write news reports”, example “Andrew Marr reports now on more in-fighting at Westminster.”', structural: 'complete intransitive clause in the relate/news senses; object is optional in those senses' }),
    decide: verb(['simple', 'standard', 'extended'], 'make a choice', 'SV or transitive object', 'Can stand or take an issue object.'),
    pull: verb(['standard', 'extended'], 'draw toward oneself', 'transitive object', 'Needs an object.'),
    develop: verb(['simple', 'standard', 'extended'], 'grow or create', 'SV or transitive object', 'Can stand or take an object.'),
    eat: verb(['simple', 'standard', 'extended'], 'consume food', 'SV or transitive object', 'Can stand or take a food object.'),
    draw: verb(['simple', 'standard', 'extended'], 'make a picture; pull', 'SV or transitive object', 'Can stand or take an object.'),
    fight: verb(['simple', 'standard', 'extended'], 'struggle', 'SV or transitive object', 'Can stand or take an opponent/object.'),
    carry: verb(['standard', 'extended'], 'transport in the hands', 'transitive object', 'Needs an object.'),
    sleep: verb(['simple'], 'rest in sleep', 'intransitive SV', 'Completes a Simple sentence.'),
    wish: verb([], 'want something to happen', 'typically clausal or for-phrase', 'Simple "wishes" is incomplete; random noun objects are the wrong pattern.'),
    dance: verb(['simple'], 'move rhythmically', 'intransitive SV', 'Simple "dances" stands; cognate "dance a dance" is not used.'),
    sing: verb(['simple', 'standard', 'extended'], 'produce song', 'SV or transitive object', 'Can stand or take a song object.'),
    cook: verb(['simple', 'standard', 'extended'], 'prepare food', 'SV or transitive object', 'Can stand or take a food object.'),
    catch: verb(['standard', 'extended'], 'capture', 'transitive object', 'Needs an object.'),
    fly: verb(['simple'], 'move through air', 'intransitive SV', 'Simple "flies" stands; "fly a plane" is a narrower sense not used.'),
    drive: verb(['simple', 'standard', 'extended'], 'operate a vehicle', 'SV or transitive object', 'Can stand or take a vehicle object.'),
    jump: verb(['simple'], 'spring upward', 'intransitive SV', 'Simple "jumps" stands.'),
    teach: verb(['simple', 'standard', 'extended'], 'instruct', 'SV or transitive object', 'Can stand or take a person/subject object.'),
    climb: verb(['simple', 'standard', 'extended'], 'go upward', 'SV or transitive object', 'Can stand or take a mountain/object.'),
    hide: verb(['simple', 'standard', 'extended'], 'conceal oneself or something', 'SV or transitive object', 'Can stand or take an object.'),
    choose: verb(['standard', 'extended'], 'select', 'transitive object', 'Typically needs an object.'),
    throw: verb(['standard', 'extended'], 'propel through the air', 'transitive object', 'Needs an object.'),
    paint: verb(['simple', 'standard', 'extended'], 'apply paint', 'SV or transitive object', 'Can stand or take an object.'),
    laugh: verb(['simple'], 'express amusement', 'intransitive SV', 'Completes a Simple sentence.'),
    guess: verb(['simple', 'standard', 'extended'], 'estimate without certainty', 'SV or transitive object', 'Can stand or take an object.'),
    smile: verb(['simple'], 'form a smile', 'intransitive SV', 'Completes a Simple sentence.'),
    travel: verb(['simple'], 'go from place to place', 'intransitive SV', 'Completes a Simple sentence.'),
    burn: verb(['simple', 'standard', 'extended'], 'be on fire; destroy by fire', 'SV or transitive object', 'Fire can burn; Standard can burn an object.'),
    fix: verb(['standard', 'extended'], 'repair', 'transitive object', 'Needs an object.'),
    pour: verb(['standard', 'extended'], 'cause to flow', 'transitive object', 'Needs an object.'),
    count: verb(['simple', 'standard', 'extended'], 'enumerate', 'SV or transitive object', 'Can stand or take an object.'),
    drop: verb(['simple', 'standard', 'extended'], 'fall; let fall', 'SV or transitive object', 'Can stand or take an object.'),
    push: verb(['standard', 'extended'], 'press forward', 'transitive object', 'Needs an object in the common sense.'),
    drink: verb(['simple', 'standard', 'extended'], 'consume liquid', 'SV or transitive object', 'Can stand or take a drink object.'),
    miss: verb(['standard', 'extended'], 'fail to hit or feel absence', 'transitive object', 'Needs an object.'),
    fill: verb(['standard', 'extended'], 'make full', 'transitive object', 'Needs an object.'),
    plant: verb(['standard', 'extended'], 'put in the ground', 'transitive object', 'Needs an object.'),
    swim: verb(['simple'], 'move through water', 'intransitive SV', 'Completes a Simple sentence.'),
    lift: verb(['standard', 'extended'], 'raise', 'transitive object', 'Needs an object.'),
    spread: verb(['simple', 'standard', 'extended'], 'extend over an area', 'SV or transitive object', 'Can stand or take an object.')
  };

  var RESTORED_SIMPLE_VERBS = {
    go: true, come: true, remain: true, stay: true, sell: true, happen: true, appear: true, report: true
  };

  Object.keys(VERBS).forEach(function (base) {
    VERBS[base].base = base;
    if (!VERBS[base].thirdSingular) VERBS[base].thirdSingular = thirdPersonSingular(base);
    if (!VERBS[base].plural) VERBS[base].plural = base === 'be' ? 'are' : base;
    if (RESTORED_SIMPLE_VERBS[base]) {
      VERBS[base].review = 'agree: grok-4.6 second-check worker accepted Simple membership. A later blanket removal was not approved. Restored after a dictionary rejudgment by the implementing agent grok-4.7, not by a new independent model review.';
    } else {
      VERBS[base].review = 'agree: grok-4.6 second-check worker accepted this verb classification; later acceptance review left the Simple/Standard pools unchanged.';
    }
  });

  var ADJECTIVES = {};
  [
    'good','new','first','last','long','great','little','old','right','big','high','different','small','large','early','young','important','public','bad','able','free','strong','sure','true','full','fast','special','easy','clear','warm','cool','dark','bright','soft','hard','smooth','sharp','sweet','bitter','fresh','clean','quiet','loud','deep','wide','narrow','thick','thin','flat','round','straight','empty','dry','wet','hot','cold','rich','poor','happy','sad','angry','calm','brave','gentle','wild','simple','complex','modern','ancient','quick','slow','tall','short','heavy','light','rare','common','famous','secret','safe','lucky','perfect','strange','beautiful','ugly','smart','silly','proud','humble','hungry','tired','busy','lazy'
  ].forEach(function (word) {
    ADJECTIVES[word] = adj(true, 'Attributive adjective compatible with Art+adj+noun in this generator.');
  });
  ADJECTIVES.own = adj(false, 'Excluded from this page: own is not used as a free attributive adjective here.');
  ADJECTIVES.few = adj(false, 'Quantifier that does not fit Art+adj+noun; "a few" is outside this determiner set.');
  ADJECTIVES.other = adj(true, 'Kept, with determiner limits: no A/An other and no Each other + noun.', { determinerMode: 'other' });
  ADJECTIVES.same = adj(true, 'Usually needs the/this/that; a/every/each same is ungrammatical in this template.', { determinerMode: 'definite' });
  ADJECTIVES.next = adj(true, 'Usually needs the/this/that; a next + noun is ungrammatical in this template.', { determinerMode: 'definite' });

  function unique(list) {
    var seen = {};
    var out = [];
    (list || []).forEach(function (word) {
      if (!seen[word]) {
        seen[word] = true;
        out.push(word);
      }
    });
    return out;
  }

  function thirdPersonSingular(base) {
    if (base === 'be') return 'is';
    if (base === 'have') return 'has';
    if (base === 'do') return 'does';
    if (base === 'go') return 'goes';
    if (/[^aeiou]y$/i.test(base)) return base.slice(0, -1) + 'ies';
    if (/(s|sh|ch|x|z|o)$/i.test(base)) return base + 'es';
    return base + 's';
  }

  function startsWithVowelSound(word) {
    var w = String(word || '').toLowerCase();
    if (!w) return false;
    if (AN_EXCEPTIONS[w]) return true;
    if (A_EXCEPTIONS[w]) return false;
    if (/^(hour|honest|honor|honour|heir)/.test(w)) return true;
    if (/^(uni([^n]|$)|use|usu|eu)/.test(w)) return false;
    return /^[aeiou]/.test(w);
  }

  function indefiniteArticle(nextWord, capitalize) {
    var article = startsWithVowelSound(nextWord) ? 'an' : 'a';
    return capitalize ? article.charAt(0).toUpperCase() + article.slice(1) : article;
  }

  function classifyLexicon(words) {
    words = words || {};
    var unclassified = { nouns: [], verbs: [], adjectives: [] };
    var nouns = [];
    unique(words.nouns).forEach(function (word) {
      var rec = NOUNS[word];
      if (!rec) unclassified.nouns.push(word);
      else if (rec.class !== 'excluded') nouns.push(word);
    });
    var verbs = [];
    unique(words.verbs).forEach(function (word) {
      if (!VERBS[word]) unclassified.verbs.push(word);
      else verbs.push(word);
    });
    var adjectives = [];
    unique(words.adjectives).forEach(function (word) {
      var rec = ADJECTIVES[word];
      if (!rec) unclassified.adjectives.push(word);
      else if (rec.use) adjectives.push(word);
    });
    return {
      nouns: nouns,
      verbs: verbs,
      adjectives: adjectives,
      unclassified: unclassified,
      unclassifiedCount: unclassified.nouns.length + unclassified.verbs.length + unclassified.adjectives.length
    };
  }

  function nounRecord(word) { return NOUNS[word] || null; }
  function verbRecord(word) { return VERBS[word] || null; }
  function adjectiveRecord(word) { return ADJECTIVES[word] || null; }

  function subjectDeterminers(nounClass, adjective) {
    var adjRec = adjectiveRecord(adjective) || { determinerMode: 'default' };
    var mode = adjRec.determinerMode || 'default';
    if (nounClass === 'plural') {
      if (mode === 'definite') return ['The'];
      return ['Some', 'The'];
    }
    if (nounClass === 'uncountable') {
      if (mode === 'other') return ['Some', 'The', 'This', 'That'];
      if (mode === 'definite') return ['The', 'This', 'That'];
      return ['Some', 'The', 'This', 'That'];
    }
    if (mode === 'other') return ['Another', 'One', 'The', 'Every', 'This', 'That'];
    if (mode === 'definite') return ['The', 'This', 'That'];
    return ['A', 'One', 'Every', 'Each', 'This', 'That', 'The'];
  }

  function objectDeterminers(nounClass, adjective) {
    return subjectDeterminers(nounClass, adjective).map(function (det) {
      if (det === 'A') return 'a';
      return det.toLowerCase();
    });
  }

  function renderDeterminer(det, nextWord, capitalize) {
    if (det === 'A' || det === 'a') return indefiniteArticle(nextWord, det === 'A' || capitalize);
    if (!capitalize) return det;
    return det.charAt(0).toUpperCase() + det.slice(1);
  }

  function inflectVerb(base, nounClass) {
    var rec = verbRecord(base);
    if (nounClass === 'plural') return rec && rec.plural ? rec.plural : base;
    return rec && rec.thirdSingular ? rec.thirdSingular : thirdPersonSingular(base);
  }

  function verbsForStyle(style, classified) {
    return classified.verbs.filter(function (word) {
      var rec = verbRecord(word);
      return rec && rec.styles.indexOf(style) !== -1;
    });
  }

  function pick(arr) {
    if (global.RandomEngine && typeof global.RandomEngine.randomPick === 'function') {
      return global.RandomEngine.randomPick(arr);
    }
    return arr[Math.floor(Math.random() * arr.length)];
  }

  function buildNounPhrase(classified, role) {
    var nounWord = pick(classified.nouns);
    var nounRec = nounRecord(nounWord);
    var adjectives = classified.adjectives.filter(function (adjective) {
      return subjectDeterminers(nounRec.class, adjective).length > 0;
    });
    var adjective = pick(adjectives);
    var dets = role === 'object' ? objectDeterminers(nounRec.class, adjective) : subjectDeterminers(nounRec.class, adjective);
    var det = pick(dets);
    var rendered = renderDeterminer(det, adjective === 'other' && String(det).toLowerCase() === 'another' ? nounWord : adjective, role !== 'object');
    var phrase;
    if (adjective === 'other' && String(det).toLowerCase() === 'another') {
      phrase = rendered + ' ' + nounWord;
    } else {
      phrase = rendered + ' ' + adjective + ' ' + nounWord;
    }
    return {
      text: phrase,
      noun: nounWord,
      adjective: adjective,
      determiner: det,
      nounClass: nounRec.class
    };
  }

  function makeSentence(style, words) {
    var classified = classifyLexicon(words || (global.RandomEngine && global.RandomEngine.WORDS) || {});
    if (!classified.nouns.length || !classified.adjectives.length) {
      throw new Error('Random Sentence Generator has no classified noun/adjective pools.');
    }
    var subject = buildNounPhrase(classified, 'subject');
    var pool = verbsForStyle(style, classified);
    if (!pool.length) throw new Error('No classified verbs for style ' + style);
    var base = pick(pool);
    var verbForm = inflectVerb(base, subject.nounClass);
    if (style === 'simple') {
      return subject.text + ' ' + verbForm + '.';
    }
    var object = buildNounPhrase(classified, 'object');
    if (style === 'extended') {
      return subject.text + ' ' + pick(ADVERBS) + ' ' + verbForm + ' ' + object.text + '.';
    }
    return subject.text + ' ' + verbForm + ' ' + object.text + '.';
  }

  function countPhraseCombos(classified, role) {
    var total = 0;
    classified.nouns.forEach(function (nounWord) {
      var nounRec = nounRecord(nounWord);
      classified.adjectives.forEach(function (adjective) {
        var dets = role === 'object' ? objectDeterminers(nounRec.class, adjective) : subjectDeterminers(nounRec.class, adjective);
        total += dets.length;
      });
    });
    return total;
  }

  function combinationStats(words) {
    var classified = classifyLexicon(words);
    var simpleVerbs = verbsForStyle('simple', classified);
    var standardVerbs = verbsForStyle('standard', classified);
    var subjectCombos = countPhraseCombos(classified, 'subject');
    var objectCombos = countPhraseCombos(classified, 'object');
    return {
      classified: classified,
      usableNouns: classified.nouns.length,
      usableAdjectives: classified.adjectives.length,
      simpleVerbs: simpleVerbs.length,
      standardVerbs: standardVerbs.length,
      extendedVerbs: standardVerbs.length,
      subjectCombos: subjectCombos,
      objectCombos: objectCombos,
      simple: subjectCombos * simpleVerbs.length,
      standard: subjectCombos * standardVerbs.length * objectCombos,
      extended: subjectCombos * standardVerbs.length * objectCombos * ADVERBS.length
    };
  }

  function classificationTable() {
    return { nouns: NOUNS, verbs: VERBS, adjectives: ADJECTIVES };
  }

  global.RandomSentenceGenerator = {
    ADVERBS: ADVERBS,
    classifyLexicon: classifyLexicon,
    classificationTable: classificationTable,
    thirdPersonSingular: thirdPersonSingular,
    inflectVerb: inflectVerb,
    indefiniteArticle: indefiniteArticle,
    startsWithVowelSound: startsWithVowelSound,
    subjectDeterminers: subjectDeterminers,
    makeSentence: makeSentence,
    combinationStats: combinationStats,
    nounRecord: nounRecord,
    verbRecord: verbRecord,
    adjectiveRecord: adjectiveRecord
  };
})(typeof window !== 'undefined' ? window : globalThis);
