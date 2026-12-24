'use strict';
// Wegwerpsleutels, per testrun in het geheugen gemaakt. Er wordt niets opgeslagen.
const crypto=require('node:crypto');
const {createTrust}=require('../../agent/platform/trust.cjs');
const pair=()=>crypto.generateKeyPairSync('ed25519');
const owner=pair(),quality=pair(),codex=pair();
const trust=createTrust({keys:{eigenaar:owner.publicKey,quality:quality.publicKey,codex:codex.publicKey}});
module.exports={owner,quality,codex,pair,trust};
