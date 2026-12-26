'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { telKwh } = require('../scripts/cockpit-proef.cjs');

test('telKwh telt op en rondt af op 3 decimalen', () => {
  assert.equal(telKwh([0.1, 0.2]), 0.3);
  assert.equal(telKwh([1.2344, 2.0002]), 3.235);
  assert.equal(telKwh([]), 0);
});
