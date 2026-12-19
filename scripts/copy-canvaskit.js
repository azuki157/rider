// Copies the CanvasKit WASM used by React Native Skia on web into /public.
const fs = require('fs');
const path = require('path');
const src = require.resolve('canvaskit-wasm/bin/full/canvaskit.wasm');
const dst = path.join(__dirname, '..', 'public', 'canvaskit.wasm');
fs.mkdirSync(path.dirname(dst), { recursive: true });
fs.copyFileSync(src, dst);
console.log('canvaskit.wasm ->', path.relative(process.cwd(), dst));
