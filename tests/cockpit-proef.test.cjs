'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { telKwh } = require('../scripts/cockpit-proef.cjs');

test('telKwh telt op en rondt af op 3 decimalen', () => {
  assert.equal(telKwh([0.1, 0.2]), 0.3);
  assert.equal(telKwh([1.2344, 2.0002]), 3.235);
  assert.equal(telKwh([]), 0);
});

test('telKwh geeft een fout bij ongeldige waarden', () => {
  const ongeldig = [[2, -1], [-0.001], [1, '2'], [null], [undefined], [NaN], [Infinity], [-Infinity], new Array(1)];
  for (const waarden of ongeldig) {
    assert.throws(() => telKwh(waarden), TypeError);
  }
});
