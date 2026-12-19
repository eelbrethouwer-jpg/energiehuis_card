// Uitsluitend synthetische fixtures.
const test = require('node:test');
const assert = require('node:assert/strict');
const {assessPracticeThermal: assess} = require('../src/engines/practice-thermal-advice.cjs');
const base = {temperature: {value: 20, unit: '°C', measuredAtMs: 1000}, target: {min: 19, max: 22}, nowMs: 2000, maxAgeMs: 1000};
test('comfortband inclusief grenzen', () => {
  for (const value of [19, 20, 22]) assert.equal(assess({...base, temperature: {...base.temperature, value}}).status, 'in_band');
  for (const [value, status] of [[18, 'below'], [23, 'above']]) {
    const result = assess({...base, temperature: {...base.temperature, value}});
    assert.equal(result.status, status);
    assert.ok(result.advice);
  }
});
test('onbekende of ongeldige invoer geeft geen advies', () => {
  for (const input of [{}, {...base, target: {min: 22, max: 19}}, {...base, temperature: null},
    ...[{value: NaN}, {unit: '°F'}, {measuredAtMs: 999}, {measuredAtMs: 2001}].map(change =>
      ({...base, temperature: {...base.temperature, ...change}}))]) {
    const result = assess(input);
    assert.equal(result.status, 'unknown');
    assert.equal(result.advice, null);
  }
});
