// Bridge to DeepSeek's own sha3 PoW wasm (vendored from the web client build
// mirrored by the deepseek-free-api project). This is the authoritative
// DeepSeekHashV1 solver — the pure sha3-256 loop in pow.mjs is only a
// fallback guess for the legacy 'kdf' algorithm.
//
// Ported from pow_solver.js of that project:
//   prefix = `${salt}_${expire_at}_`
//   wasm_solve(retptr, challenge*, challenge_len, prefix*, prefix_len, difficulty)
//   status = i32@retptr, answer = f64@retptr+8
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const WASM_PATH = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'vendor', 'sha3_wasm_bg.wasm');

let instancePromise = null;

async function getInstance() {
  if (!instancePromise) {
    instancePromise = (async () => {
      const wasmBuffer = await fs.promises.readFile(WASM_PATH);
      const { instance } = await WebAssembly.instantiate(wasmBuffer, {});
      if (!instance.exports.wasm_solve) {
        throw new Error('vendored wasm does not export wasm_solve');
      }
      return instance;
    })();
  }
  return instancePromise;
}

export async function solvePowWasm(challengeInfo) {
  const { algorithm, challenge, salt, signature, target_path } = challengeInfo;
  const difficulty = Number(challengeInfo.difficulty);
  const expireAt = challengeInfo.expire_at;
  if (!Number.isFinite(difficulty) || difficulty <= 0) {
    throw new Error(`Unusable PoW difficulty: ${challengeInfo.difficulty}`);
  }
  const instance = await getInstance();
  const exports = instance.exports;

  function writeString(str) {
    const encoded = Buffer.from(str, 'utf-8');
    const ptr = exports.__wbindgen_export_0(encoded.length, 1);
    new Uint8Array(exports.memory.buffer).set(encoded, ptr);
    return { ptr, length: encoded.length };
  }

  const retptr = exports.__wbindgen_add_to_stack_pointer(-16);
  try {
    const ch = writeString(challenge);
    const pfx = writeString(`${salt}_${expireAt}_`);
    exports.wasm_solve(retptr, ch.ptr, ch.length, pfx.ptr, pfx.length, difficulty);
    // Re-read memory views after the call (wasm may have grown memory).
    const status = new Int32Array(exports.memory.buffer)[retptr / 4];
    if (status === 0) {
      throw new Error('PoW wasm_solve found no solution');
    }
    const answer = Math.floor(new Float64Array(exports.memory.buffer)[(retptr + 8) / 8]);
    const result = { algorithm, challenge, salt, answer, signature, target_path };
    return Buffer.from(JSON.stringify(result), 'utf-8').toString('base64');
  } finally {
    exports.__wbindgen_add_to_stack_pointer(16);
  }
}
