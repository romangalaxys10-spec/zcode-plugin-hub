// DeepSeek web API proof-of-work solver.
// DeepSeekHashV1 (current) is solved by DeepSeek's own vendored wasm
// (pow-wasm.mjs). The legacy 'kdf' scheme has a pure-JS fallback:
//   hash  = sha3-256(challenge + salt + "_" + expire_at + "_" + nonce)
//   valid = readUInt32LE(digest[0..4]) < floor(2**32 / difficulty)
//   header value = base64(JSON{algorithm, challenge, salt, answer, signature, target_path})
import { createHash } from 'node:crypto';
import { solvePowWasm } from './pow-wasm.mjs';

const MAX_NONCE = 10_000_000;

function validateChallenge(challengeInfo) {
  const algorithm = challengeInfo.algorithm;
  const difficulty = Number(challengeInfo.difficulty);
  const expireAt = challengeInfo.expire_at;
  const { challenge, salt, signature } = challengeInfo;
  if (algorithm !== 'kdf' && algorithm !== 'DeepSeekHashV1') {
    throw new Error(`Unsupported PoW algorithm: ${algorithm}`);
  }
  if (!Number.isFinite(difficulty) || difficulty <= 0 || difficulty > 0x100000000) {
    throw new Error(`Unusable PoW difficulty: ${challengeInfo.difficulty}`);
  }
  if (typeof challenge !== 'string' || !challenge ||
      typeof salt !== 'string' || !salt ||
      !Number.isFinite(Number(expireAt)) ||
      typeof signature !== 'string' || !signature) {
    throw new Error('Incomplete PoW challenge (need challenge, salt, expire_at, signature)');
  }
  return algorithm;
}

export async function solvePow(challengeInfo) {
  const algorithm = validateChallenge(challengeInfo);
  if (algorithm === 'DeepSeekHashV1') {
    return solvePowWasm(challengeInfo);
  }
  // Legacy 'kdf' native fallback.
  const { challenge, salt, signature, target_path } = challengeInfo;
  const difficulty = Number(challengeInfo.difficulty);
  const expireAt = challengeInfo.expire_at;
  const threshold = Math.floor(0x100000000 / difficulty);
  for (let nonce = 0; nonce < MAX_NONCE; nonce++) {
    const digest = createHash('sha3-256')
      .update(challenge + salt + '_' + expireAt + '_' + nonce, 'utf8')
      .digest();
    if (digest.readUInt32LE(0) < threshold) {
      const answer = { algorithm, challenge, salt, answer: nonce, signature, target_path };
      return Buffer.from(JSON.stringify(answer), 'utf8').toString('base64');
    }
  }
  throw new Error(`PoW unsolved after ${MAX_NONCE} nonces (difficulty=${difficulty})`);
}
