'use strict';

// Proef van de reviewroute (cockpitopdracht 36); wordt nooit samengevoegd.
const SCHAAL = 340; // meer decimalen dan de kortste schrijfwijze van een getal kan hebben

// Telt in gehele getallen op basis van de decimale schrijfwijze, zodat binaire
// afwijkingen grenswaarden zoals 1.0005 niet verkeerd afronden.
function naarGeheel(waarde) {
  const [mantisse, exponent = '0'] = String(waarde).split('e');
  const [heel, breuk = ''] = mantisse.split('.');
  return BigInt(heel + breuk) * 10n ** BigInt(SCHAAL + Number(exponent) - breuk.length);
}

function telKwh(waarden) {
  let som = 0n;
  for (const waarde of waarden) {
    if (!Number.isFinite(waarde)) throw new TypeError(`Geen eindig getal: ${String(waarde)}`);
    if (waarde < 0) throw new RangeError(`Negatieve waarde: ${waarde}`);
    som += naarGeheel(waarde);
  }
  const stap = 10n ** BigInt(SCHAAL - 3);
  const totaal = Number(`${(som + stap / 2n) / stap}e-3`);
  if (!Number.isFinite(totaal)) throw new RangeError('Som is geen eindig getal');
  return totaal;
}

module.exports = { telKwh };
