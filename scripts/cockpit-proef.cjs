'use strict';

// Proef van de reviewroute (cockpitopdracht 36); wordt nooit samengevoegd.
function telKwh(waarden) {
  let som = 0;
  for (const waarde of waarden) {
    if (!Number.isFinite(waarde)) throw new TypeError(`Geen eindig getal: ${String(waarde)}`);
    if (waarde < 0) throw new RangeError(`Negatieve waarde: ${waarde}`);
    som += waarde;
  }
  if (!Number.isFinite(som)) throw new RangeError('Som is geen eindig getal');
  return Number(som.toFixed(3));
}

module.exports = { telKwh };
