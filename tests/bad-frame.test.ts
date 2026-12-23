import { connect as connectTcp } from "node:net";
import { afterEach, expect, it } from "vitest";
import { startTestServer, stopEverything } from "./support";

afterEach(stopEverything);

it("closes only the connection that breaks the protocol and keeps serving", async () => {
  const server = await startTestServer();
  const socket = connectTcp(server.port, "127.0.0.1");
  socket.write("GET /ws HTTP/1.1\r\nHost: localhost\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n"
    + "Sec-WebSocket-Version: 13\r\nSec-WebSocket-Key: AAAAAAAAAAAAAAAAAAAAAA==\r\n\r\n");
  await new Promise((resolve) => socket.once("data", resolve));
  const reply = new Promise<Buffer>((resolve) => socket.once("data", resolve));
  socket.write(Buffer.from([0x81, 0x02, 0x68, 0x69])); // unmasked text frame
  const close = await reply;
  expect([close[0], close.readUInt16BE(2)]).toEqual([0x88, 1002]);
  socket.destroy();
  expect((await server.http("/api/health")).body).toMatchObject({ ok: true });
});
