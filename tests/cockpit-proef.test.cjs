'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { telKwh } = require('../scripts/cockpit-proef.cjs');

test('eis a: telt op en rondt af op 3 decimalen', () => {
  assert.equal(telKwh([1, 2, 3]), 6);
  assert.equal(telKwh([0.1, 0.2]), 0.3);
  assert.equal(telKwh([1.23456, 2]), 3.235);
  assert.equal(telKwh([]), 0);
});

test('eis b: weigert negatieve waarden en niet-eindige getallen', () => {
  assert.throws(() => telKwh([1, -0.5]), RangeError);
  for (const fout of [NaN, Infinity, -Infinity, '1', null, undefined, {}]) {
    assert.throws(() => telKwh([1, fout]), TypeError);
  }
  assert.throws(() => telKwh(new Array(1)), TypeError);
});
