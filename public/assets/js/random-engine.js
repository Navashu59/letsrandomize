/* ================================================
   LetsRandomize.com — Unified Randomization Engine
   Uses crypto.getRandomValues() with Math.random() fallback
   ================================================ */

const RandomEngine = (function() {
  'use strict';

  const hasCrypto = typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function';

  /**
   * Get a cryptographically secure random 32-bit unsigned integer
   */
  function secureRandom32() {
    if (hasCrypto) {
      const arr = new Uint32Array(1);
      crypto.getRandomValues(arr);
      return arr[0];
    }
    return Math.floor(Math.random() * 4294967296);
  }

  /**
   * Get a random float [0, 1) using crypto if available
   */
  function secureRandomFloat() {
    return secureRandom32() / 4294967296;
  }

  /**
   * Random integer between min and max (inclusive)
   */
  function randomInt(min, max) {
    min = Math.ceil(min);
    max = Math.floor(max);
    if (min > max) { let t = min; min = max; max = t; }
    if (min === max) return min;
    const range = max - min + 1;
    if (hasCrypto && range <= 4294967296) {
      const limit = Math.floor(4294967296 / range) * range;
      let value;
      do {
        value = secureRandom32();
      } while (value >= limit);
      return min + (value % range);
    }
    return min + Math.floor(secureRandomFloat() * range);
  }

  /**
   * Random float between min and max
   */
  function randomFloat(min, max) {
    if (min > max) { let t = min; min = max; max = t; }
    return min + secureRandomFloat() * (max - min);
  }

  /**
   * Pick a random element from an array
   */
  function randomPick(arr) {
    if (!arr || arr.length === 0) return null;
    return arr[randomInt(0, arr.length - 1)];
  }

  /**
   * Shuffle an array in place (Fisher-Yates) and return it
   */
  function randomShuffle(arr) {
    const shuffled = arr.slice();
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = randomInt(0, i);
      const temp = shuffled[i];
      shuffled[i] = shuffled[j];
      shuffled[j] = temp;
    }
    return shuffled;
  }

  /**
   * Generate a random string of given length from charset
   */
  function randomString(length, charset) {
    charset = charset || 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
    let result = '';
    for (let i = 0; i < length; i++) {
      result += charset[randomInt(0, charset.length - 1)];
    }
    return result;
  }

  // --- Name databases ---
  const NAMES = {
    male_first: ['James','John','Robert','Michael','William','David','Richard','Joseph','Thomas','Charles','Christopher','Daniel','Matthew','Anthony','Mark','Donald','Steven','Andrew','Paul','Joshua','Kenneth','Kevin','Brian','George','Timothy','Ronald','Edward','Jason','Jeffrey','Ryan','Jacob','Gary','Nicholas','Eric','Jonathan','Stephen','Larry','Justin','Scott','Brandon','Benjamin','Samuel','Raymond','Gregory','Frank','Alexander','Patrick','Jack','Dennis','Jerry','Tyler','Aaron','Jose','Nathan','Henry','Peter','Douglas','Adam','Zachary','Walter','Kyle','Harold','Carl','Arthur','Dylan','Lawrence','Jordan','Jesse','Bryan','Billy','Christian','Albert','Joe','Eugene','Russell','Bobby','Philip','Randy','Harry','Vincent','Logan','Ralph','Roy','Bruce','Travis','Gerald','Wayne','Keith','Stanley','Ethan','Roger','Mason','Liam','Noah','Oliver','Lucas','Elijah','Aiden','Owen'],
    female_first: ['Mary','Patricia','Jennifer','Linda','Barbara','Elizabeth','Susan','Jessica','Sarah','Karen','Lisa','Nancy','Betty','Margaret','Sandra','Ashley','Dorothy','Kimberly','Emily','Donna','Michelle','Carol','Amanda','Melissa','Deborah','Stephanie','Rebecca','Sharon','Laura','Cynthia','Kathleen','Amy','Angela','Shirley','Anna','Brenda','Pamela','Emma','Nicole','Helen','Samantha','Katherine','Christine','Debra','Rachel','Carolyn','Janet','Catherine','Maria','Heather','Diane','Ruth','Julie','Olivia','Joyce','Virginia','Victoria','Kelly','Lauren','Christina','Joan','Evelyn','Judith','Megan','Andrea','Cheryl','Hannah','Jacqueline','Martha','Gloria','Teresa','Ann','Sara','Madison','Frances','Kathryn','Janice','Jean','Abigail','Alice','Judy','Sophia','Grace','Denise','Amber','Doris','Marilyn','Danielle','Beverly','Isabella','Theresa','Diana','Natalie','Brittany','Charlotte','Marie','Kayla','Alexis','Lori','Ava','Mia','Ella'],
    last: ['Smith','Johnson','Williams','Brown','Jones','Garcia','Miller','Davis','Rodriguez','Martinez','Hernandez','Lopez','Gonzalez','Wilson','Anderson','Thomas','Taylor','Moore','Jackson','Martin','Lee','Perez','Thompson','White','Harris','Sanchez','Clark','Ramirez','Lewis','Robinson','Walker','Young','Allen','King','Wright','Scott','Torres','Nguyen','Hill','Flores','Green','Adams','Nelson','Baker','Hall','Rivera','Campbell','Mitchell','Carter','Roberts','Gomez','Phillips','Evans','Turner','Diaz','Parker','Cruz','Edwards','Collins','Reyes','Stewart','Morris','Morales','Murphy','Cook','Rogers','Gutierrez','Ortiz','Morgan','Cooper','Peterson','Bailey','Reed','Kelly','Howard','Ramos','Kim','Cox','Ward','Richardson','Watson','Brooks','Chavez','Wood','James','Bennett','Gray','Mendoza','Ruiz','Hughes','Price','Alvarez','Castillo','Sanders','Patel','Myers','Long','Ross','Foster','Jimenez','Powell','Jenkins','Perry','Russell','Sullivan','Bell','Coleman','Butler','Henderson','Barnes','Gonzales','Fisher','Vasquez','Simmons','Graham','Murray','Ford','Hamilton','Shaw','Wallace','Gibson','Holmes','Hunt','Andrews','Chapman','Fox','Stone','Webb','Knight','Burke','Dunn','Carroll','Hudson','Bishop'],
    japanese_male_first: ['Haruto','Yuto','Sota','Riku','Haruki','Itsuki','Ren','Minato','Asahi','Yamato','Kaito','Hayato','Yuma','Kento','Daiki','Shota','Ryota','Takumi','Hiroto','Kosei','Rento','Aoto','Hinata','Sora','Kanata','Yusei','Ritsu','Haruma','Sosuke','Toma','Eita','Yuito','Koki','Ryusei','Taiga','Soma','Kenji','Makoto','Naoki','Sho','Tatsuya','Yuji','Kazuki','Masato','Daisuke','Hiroshi','Takeshi','Satoshi','Koji','Akira'],
    japanese_female_first: ['Yui','Hana','Sakura','Mei','Aoi','Rin','Mio','Yuna','Akari','Koharu','Himari','Riko','Hina','Yua','Ichika','Tsumugi','Honoka','Nanami','Miyu','Sara','Rio','Ema','Noa','Kokoro','Saki','Nana','Airi','Misaki','Ayaka','Yuka','Momoka','Kanna','Suzu','Mana','Kaede','Chihiro','Ayumi','Megumi','Naomi','Keiko','Yoko','Akiko','Mariko','Emiko','Sachiko','Nanako','Miyuki','Asuka','Hotaru','Sayaka'],
    japanese_last: ['Sato','Suzuki','Takahashi','Tanaka','Watanabe','Ito','Yamamoto','Nakamura','Kobayashi','Kato','Yoshida','Yamada','Sasaki','Yamaguchi','Matsumoto','Inoue','Kimura','Hayashi','Shimizu','Yamazaki','Mori','Abe','Ikeda','Hashimoto','Ishikawa','Yamashita','Ogawa','Ishii','Hasegawa','Goto','Okada','Kondo','Maeda','Fujita','Endo','Aoki','Sakamoto','Fukuda','Ota','Nishimura','Fujii','Kaneko','Nakajima','Harada','Tamura','Takeuchi','Nakagawa','Wada','Ishida','Ueda','Morita','Hara','Shibata','Sakai','Kudo','Yokoyama','Miyazaki','Miyamoto','Ueno','Sugiyama'],
    spanish_male_first: ['Santiago','Mateo','Sebastian','Leonardo','Diego','Emiliano','Miguel','Daniel','Alejandro','Carlos','Javier','Luis','Jose','Antonio','Manuel','Francisco','Juan','Pedro','Pablo','Andres','Fernando','Ricardo','Alberto','Raul','Sergio','Jorge','Mario','Adrian','Hugo','Martin','Nicolas','Lucas','Gabriel','Samuel','Benjamin','David','Angel','Rafael','Eduardo','Oscar','Ivan','Marcos','Hector','Victor','Ruben','Jaime','Tomas','Bruno','Enzo','Felipe'],
    spanish_female_first: ['Isabella','Valentina','Camila','Sofia','Lucia','Mariana','Gabriela','Victoria','Martina','Renata','Elena','Maria','Carmen','Ana','Laura','Paula','Andrea','Claudia','Patricia','Daniela','Natalia','Adriana','Fernanda','Jimena','Ximena','Regina','Catalina','Emilia','Julieta','Antonella','Abril','Mia','Emma','Olivia','Sara','Alba','Irene','Alicia','Rosa','Teresa','Pilar','Beatriz','Silvia','Monica','Cristina','Lorena','Veronica','Paloma','Ines','Julia'],
    spanish_last: ['Garcia','Rodriguez','Martinez','Lopez','Gonzalez','Hernandez','Perez','Sanchez','Ramirez','Torres','Flores','Rivera','Gomez','Diaz','Cruz','Morales','Reyes','Gutierrez','Ortiz','Ramos','Alvarez','Romero','Navarro','Ruiz','Jimenez','Moreno','Munoz','Alonso','Dominguez','Vazquez','Gil','Serrano','Blanco','Molina','Suarez','Castro','Ortega','Delgado','Rubio','Marin','Sanz','Iglesias','Medina','Cortes','Garrido','Castillo','Santos','Lozano','Guerrero','Cano','Prieto','Mendez','Calvo','Gallego','Vidal','Leon','Herrera','Marquez','Pena','Cabrera']
  };
  NAMES.japanese_first = NAMES.japanese_male_first.concat(NAMES.japanese_female_first);
  NAMES.spanish_first = NAMES.spanish_male_first.concat(NAMES.spanish_female_first);

  function namePools(gender, nationality) {
    nationality = nationality || 'us';
    gender = gender || 'any';

    let maleFirst, femaleFirst, lastPool;
    if (nationality === 'japanese') {
      maleFirst = NAMES.japanese_male_first;
      femaleFirst = NAMES.japanese_female_first;
      lastPool = NAMES.japanese_last;
    } else if (nationality === 'spanish') {
      maleFirst = NAMES.spanish_male_first;
      femaleFirst = NAMES.spanish_female_first;
      lastPool = NAMES.spanish_last;
    } else {
      maleFirst = NAMES.male_first;
      femaleFirst = NAMES.female_first;
      lastPool = NAMES.last;
    }

    let firstPool;
    if (gender === 'male') firstPool = maleFirst;
    else if (gender === 'female') firstPool = femaleFirst;
    else firstPool = maleFirst.concat(femaleFirst);

    return { firstPool: firstPool, lastPool: lastPool };
  }

  function partialShufflePick(pool, count) {
    const copy = pool.slice();
    const n = Math.min(count, copy.length);
    for (let i = 0; i < n; i++) {
      const j = randomInt(i, copy.length - 1);
      const tmp = copy[i];
      copy[i] = copy[j];
      copy[j] = tmp;
    }
    return copy.slice(0, n);
  }

  function uniqueFullNames(firstPool, lastPool, count) {
    const firstLen = firstPool.length;
    const lastLen = lastPool.length;
    const poolSize = firstLen * lastLen;
    const n = Math.min(count, poolSize);
    const swap = new Map();
    const names = [];
    for (let i = 0; i < n; i++) {
      const j = randomInt(i, poolSize - 1);
      const idxI = swap.has(i) ? swap.get(i) : i;
      const idxJ = swap.has(j) ? swap.get(j) : j;
      swap.set(j, idxI);
      swap.set(i, idxJ);
      const chosen = idxJ;
      names.push(firstPool[chosen % firstLen] + ' ' + lastPool[Math.floor(chosen / firstLen)]);
    }
    return names;
  }

  /**
   * Generate a random name
   * @param {string} type - 'first', 'last', 'full'
   * @param {string} gender - 'male', 'female', 'any'
   * @param {string} nationality - 'us', 'japanese', 'spanish'
   */
  function randomName(type, gender, nationality) {
    type = type || 'full';
    const pools = namePools(gender, nationality);
    if (type === 'first') return randomPick(pools.firstPool);
    if (type === 'last') return randomPick(pools.lastPool);
    return randomPick(pools.firstPool) + ' ' + randomPick(pools.lastPool);
  }

  /**
   * Generate a batch of names with optional uniqueness.
   * @param {{ type?: string, gender?: string, nationality?: string, count?: number, noDuplicates?: boolean }} options
   * @returns {{ names: string[], requestedCount: number, actualCount: number, capped: boolean, poolSize: number }}
   */
  function generateNameBatch(options) {
    options = options || {};
    const type = options.type || 'full';
    const gender = options.gender || 'any';
    const nationality = options.nationality || 'us';
    const noDuplicates = options.noDuplicates === true;
    let requestedCount = Math.floor(Number(options.count));
    if (!isFinite(requestedCount) || requestedCount < 1) requestedCount = 1;

    const pools = namePools(gender, nationality);
    let poolSize;
    if (type === 'last') poolSize = pools.lastPool.length;
    else if (type === 'first') poolSize = pools.firstPool.length;
    else poolSize = pools.firstPool.length * pools.lastPool.length;

    if (!noDuplicates) {
      const names = [];
      for (let i = 0; i < requestedCount; i++) {
        names.push(randomName(type, gender, nationality));
      }
      return {
        names: names,
        requestedCount: requestedCount,
        actualCount: names.length,
        capped: false,
        poolSize: poolSize
      };
    }

    const actualCount = Math.min(requestedCount, poolSize);
    let names;
    if (type === 'last') names = partialShufflePick(pools.lastPool, actualCount);
    else if (type === 'first') names = partialShufflePick(pools.firstPool, actualCount);
    else names = uniqueFullNames(pools.firstPool, pools.lastPool, actualCount);

    return {
      names: names,
      requestedCount: requestedCount,
      actualCount: names.length,
      capped: actualCount < requestedCount,
      poolSize: poolSize
    };
  }

  // --- Word database ---
  const WORDS = {
    nouns: ['time','year','people','way','day','man','woman','child','world','life','hand','part','place','case','week','company','system','program','question','work','government','number','night','point','home','water','room','mother','area','money','story','fact','month','lot','right','study','book','eye','job','word','business','issue','side','kind','head','house','service','friend','father','power','hour','game','line','end','member','law','car','city','community','name','president','team','minute','idea','body','information','back','parent','face','others','level','office','door','health','person','art','war','history','party','result','change','morning','reason','research','girl','guy','moment','air','teacher','force','education','dog','cat','tree','bird','sun','star','moon','fire','ocean','river','mountain','flower','rain','wind','stone','cloud','island','bridge','garden','forest','snow','light','shadow','dream','music','song','dance','food','heart','love','hope','fear','peace','truth','door','window','road','path','field','wave','flame','seed','leaf','root','sky','earth','spirit','voice','sound','color'],
    verbs: ['be','have','do','say','go','get','make','know','think','take','see','come','want','look','use','find','give','tell','work','call','try','ask','need','feel','become','leave','put','mean','keep','let','begin','seem','help','show','hear','play','run','move','live','believe','hold','bring','happen','write','provide','sit','stand','lose','pay','meet','include','continue','set','learn','change','lead','understand','watch','follow','stop','create','speak','read','allow','add','spend','grow','open','walk','win','offer','remember','love','consider','appear','buy','wait','serve','die','send','expect','build','stay','fall','cut','reach','kill','remain','suggest','raise','pass','sell','require','report','decide','pull','develop','eat','draw','fight','carry','sleep','wish','dance','sing','cook','catch','fly','drive','jump','teach','climb','hide','choose','throw','paint','laugh','guess','smile','travel','burn','fix','pour','count','drop','push','drink','miss','fill','plant','swim','lift','spread'],
    adjectives: ['good','new','first','last','long','great','little','own','other','old','right','big','high','different','small','large','next','early','young','important','few','public','bad','same','able','free','strong','sure','true','full','fast','special','easy','clear','warm','cool','dark','bright','soft','hard','smooth','sharp','sweet','bitter','fresh','clean','quiet','loud','deep','wide','narrow','thick','thin','flat','round','straight','empty','dry','wet','hot','cold','rich','poor','happy','sad','angry','calm','brave','gentle','wild','simple','complex','modern','ancient','quick','slow','tall','short','heavy','light','rare','common','famous','secret','safe','lucky','perfect','strange','beautiful','ugly','smart','silly','proud','humble','hungry','tired','busy','lazy']
  };

  /**
   * Random English word
   * @param {string} wordType - 'noun', 'verb', 'adjective', 'any'
   */
  function randomWord(wordType) {
    wordType = wordType || 'any';
    if (wordType === 'noun') return randomPick(WORDS.nouns);
    if (wordType === 'verb') return randomPick(WORDS.verbs);
    if (wordType === 'adjective') return randomPick(WORDS.adjectives);
    const all = WORDS.nouns.concat(WORDS.verbs, WORDS.adjectives);
    return randomPick(all);
  }

  /**
   * Generate a UUID v4
   */
  function randomUUID() {
    if (hasCrypto && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function(c) {
      const r = randomInt(0, 15);
      const v = c === 'x' ? r : (r & 0x3 | 0x8);
      return v.toString(16);
    });
  }

  /**
   * Get word list for external use
   */
  function getWordList(type) {
    if (type && WORDS[type]) return WORDS[type].slice();
    return WORDS.nouns.concat(WORDS.verbs, WORDS.adjectives);
  }

  /**
   * Get name list for external use
   */
  function getNameList(type) {
    if (type && NAMES[type]) return NAMES[type].slice();
    return NAMES;
  }

  // Public API
  return {
    randomInt: randomInt,
    randomFloat: randomFloat,
    randomPick: randomPick,
    randomShuffle: randomShuffle,
    randomString: randomString,
    randomName: randomName,
    generateNameBatch: generateNameBatch,
    randomWord: randomWord,
    randomUUID: randomUUID,
    getWordList: getWordList,
    getNameList: getNameList,
    NAMES: NAMES,
    WORDS: WORDS
  };

})();

// Make available globally
if (typeof window !== 'undefined') {
  window.RandomEngine = RandomEngine;
}
