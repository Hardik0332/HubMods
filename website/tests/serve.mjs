// Serves the built site (out/) on a fixed address, to try it on another device: node tests/serve.mjs [port] [network]
// Without `network`, only this PC can reach it. For an Android emulator or a phone on a cable:
// adb reverse tcp:3211 tcp:3211. With `network`, every device in the same home network can open it too, at the
// second address. The pages of that second address tell this PC, and nobody else, how smoothly they run and on which
// graphics unit (tests/hear.js): the last lines are in tests/shots/phone.txt. It does not listen on other networks of this PC, such as those of virtual machines.
import { createSocket } from 'node:dgram';
import fs from 'node:fs';
import path from 'node:path';
import { serve } from './site.mjs';
const port = Number(process.argv[2] ?? 3211);
console.log((await serve(port)).address);
if (process.argv.includes('network')) {
  // The address this PC has in the network with the way to the internet. Nothing is sent for this.
  const socket = createSocket('udp4');
  const own = await new Promise((done) => socket.connect(53, '192.0.2.1', () => done(socket.address().address)));
  socket.close();
  if (/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(own)) {
    const book = path.join(import.meta.dirname, 'shots/phone.txt');
    fs.mkdirSync(path.dirname(book), { recursive: true });
    console.log((await serve(port, own, (said) => fs.appendFileSync(book, `${new Date().toLocaleTimeString()} ${JSON.stringify(said)}\n`))).address);
  }
  else console.log(`${own} is not an address of a home network, so it stays on this PC.`);
}
