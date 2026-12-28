/* Loaded before the service in a test: gives it a Buffer like Node 4.4 has,
 * without Buffer.alloc and Buffer.from. Node's own modules keep the real one. */
'use strict';
const Real = Buffer;
function OldBuffer(a, enc) { return typeof a === 'number' ? Real.allocUnsafe(a) : Real.from(a, enc); }
OldBuffer.concat = Real.concat;
OldBuffer.isBuffer = Real.isBuffer;
global.Buffer = OldBuffer;
