const crypto = require('node:crypto');

const runs = 100000;
const size = 10;
const labels = Array.from({ length: size }, (_, index) => String.fromCharCode(65 + index));
const counts = Array.from({ length: size }, () => Array(size).fill(0));

function randomInt(maxExclusive) {
  if (!Number.isInteger(maxExclusive) || maxExclusive < 1) throw new Error('maxExclusive must be a positive integer');
  const range = 0x100000000;
  const limit = Math.floor(range / maxExclusive) * maxExclusive;
  const buffer = Buffer.allocUnsafe(4);
  let value;
  do {
    crypto.randomFillSync(buffer);
    value = buffer.readUInt32LE(0);
  } while (value >= limit);
  return value % maxExclusive;
}

function shuffle(input) {
  const result = input.slice();
  for (let index = result.length - 1; index > 0; index -= 1) {
    const swapIndex = randomInt(index + 1);
    [result[index], result[swapIndex]] = [result[swapIndex], result[index]];
  }
  return result;
}

for (let run = 0; run < runs; run += 1) {
  const result = shuffle(labels);
  result.forEach((label, position) => counts[labels.indexOf(label)][position] += 1);
}

const expected = runs / size;
let maximumAbsoluteDeviation = 0;
for (const row of counts) {
  for (const count of row) maximumAbsoluteDeviation = Math.max(maximumAbsoluteDeviation, Math.abs(count - expected));
}

console.log(JSON.stringify({
  generatedAt: new Date().toISOString(),
  runs,
  listSize: size,
  expectedPerCell: expected,
  maximumAbsoluteDeviation,
  maximumDeviationPercent: Number((maximumAbsoluteDeviation / expected * 100).toFixed(2)),
  labels,
  counts
}, null, 2));
