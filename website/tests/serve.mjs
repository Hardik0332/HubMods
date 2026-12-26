// Serves the built site (out/) on a fixed address, to try it on another device: node tests/serve.mjs [port]
// Only this PC can reach it. For an Android emulator or a phone on a cable: adb reverse tcp:3211 tcp:3211
import { serve } from './site.mjs';
const { address } = await serve(Number(process.argv[2] ?? 3211));
console.log(address);
