'use strict';

// Proef van de reviewroute (cockpitopdracht 35); wordt niet samengevoegd.
function telKwh(waarden) {
  let som = 0;
  // for...of bezoekt ook gaten in de lijst; reduce zou die overslaan.
  for (const waarde of waarden) {
    if (!Number.isFinite(waarde) || waarde < 0) {
      throw new TypeError(`telKwh: ongeldige waarde ${String(waarde)}`);
    }
    som += waarde;
  }
  return Math.round(som * 1000) / 1000;
}

module.exports = { telKwh };
