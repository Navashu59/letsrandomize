const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

function loadEngine(sequence) {
  let calls = 0;
  const context = {
    Uint32Array,
    Math,
    crypto: {
      getRandomValues(array) {
        array[0] = sequence[Math.min(calls, sequence.length - 1)];
        calls += 1;
        return array;
      }
    }
  };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync('public/assets/js/random-engine.js', 'utf8'), context);
  return { engine: vm.runInContext('RandomEngine', context), calls: () => calls };
}

const rejection = loadEngine([4294967295, 5]);
assert.equal(rejection.engine.randomInt(0, 9), 5);
assert.equal(rejection.calls(), 2, 'value above the rejection limit should be retried');

const lowerBound = loadEngine([0]);
assert.equal(lowerBound.engine.randomInt(4, 9), 4);

const upperBound = loadEngine([5]);
assert.equal(upperBound.engine.randomInt(4, 9), 9);

const fixed = loadEngine([123]);
assert.equal(fixed.engine.randomInt(7, 7), 7);

console.log('RandomEngine rejection-sampling tests passed.');
