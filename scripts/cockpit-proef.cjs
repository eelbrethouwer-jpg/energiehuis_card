'use strict';

// Proef van de reviewroute (cockpitopdracht 35); wordt niet samengevoegd.
function telKwh(waarden) {
  const som = waarden.reduce((totaal, waarde) => totaal + waarde, 0);
  return Math.round(som * 1000) / 1000;
}

module.exports = { telKwh };
