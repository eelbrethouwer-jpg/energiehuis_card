'use strict';
// Zuivere adviesfunctie. Geen HA-client, servicecalls of opslag.
function assessPracticeThermal({temperature, target, nowMs, maxAgeMs} = {}) {
  const unknown = reason => ({status: 'unknown', advice: null, reason});
  if (!Number.isFinite(nowMs) || !Number.isFinite(maxAgeMs) || maxAgeMs <= 0)
    return unknown('Geldigheidsduur ontbreekt');
  if (!target || !Number.isFinite(target.min) || !Number.isFinite(target.max) || target.min >= target.max)
    return unknown('Comfortband ontbreekt of is ongeldig');
  if (!temperature || temperature.unit !== '°C' || !Number.isFinite(temperature.value) ||
      !Number.isFinite(temperature.measuredAtMs))
    return unknown('Temperatuursensor of eenheid onbekend');
  const age = nowMs - temperature.measuredAtMs;
  if (age < 0 || age > maxAgeMs) return unknown('Meting verouderd of uit de toekomst');
  if (temperature.value < target.min)
    return {status: 'below', advice: 'Controleer comfort en verwarmingsinstellingen in de praktijkruimte.', reason: null};
  if (temperature.value > target.max)
    return {status: 'above', advice: 'Controleer comfort en ventilatiemogelijkheden in de praktijkruimte.', reason: null};
  return {status: 'in_band', advice: null, reason: null};
}
module.exports = {assessPracticeThermal};
