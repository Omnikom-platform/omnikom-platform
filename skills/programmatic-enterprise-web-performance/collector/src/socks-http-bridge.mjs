import net from 'node:net';
import http from 'node:http';

function socksConnect(socksPort, destHost, destPort) {
  return new Promise((resolve, reject) => {
    const s = net.connect(socksPort, '127.0.0.1');
    let stage = 0; let buf = Buffer.alloc(0);
    const fail = (m) => { s.destroy(); reject(new Error(m)); };
    s.on('error', reject);
    s.on('connect', () => s.write(Buffer.from([0x05, 0x01, 0x00]))); // VER, 1 method, NO-AUTH
    s.on('data', (d) => {
      buf = Buffer.concat([buf, d]);
      if (stage === 0 && buf.length >= 2) {
        if (buf[0] !== 0x05 || buf[1] !== 0x00) return fail('socks: no-auth refused');
        buf = buf.slice(2); stage = 1;
        const host = Buffer.from(destHost);
        s.write(Buffer.concat([Buffer.from([0x05, 0x01, 0x00, 0x03, host.length]), host, Buffer.from([destPort >> 8, destPort & 0xff])]));
      }
      if (stage === 1 && buf.length >= 2) {
        if (buf[0] !== 0x05 || buf[1] !== 0x00) return fail('socks: connect failed, code ' + buf[1]);
        stage = 2; s.removeAllListeners('data'); resolve(s);
      }
    });
  });
}

export function startBridge({ listen = 1080, socksPort = 1081 } = {}) {
  const server = http.createServer((req, res) => { res.writeHead(405); res.end('CONNECT only'); });
  server.on('connect', async (req, client, head) => {
    const [host, portStr] = req.url.split(':');
    try {
      const up = await socksConnect(socksPort, host, parseInt(portStr) || 443);
      client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      if (head && head.length) up.write(head);
      up.pipe(client); client.pipe(up);
      const kill = () => { up.destroy(); client.destroy(); };
      up.on('error', kill); client.on('error', kill); client.on('close', () => up.destroy());
    } catch (e) { try { client.write('HTTP/1.1 502 Bad Gateway\r\n\r\n'); } catch {} client.destroy(); }
  });
  return new Promise((resolve, reject) => {
    // 1080 is our dedicated bridge port. If a bridge from an earlier run already holds it, reuse it
    // instead of dying on an unhandled 'error' event. unref() lets a finished one-shot process exit.
    server.once('error', (e) => { if (e && e.code === 'EADDRINUSE') resolve({ reused: true, port: listen, close() {} }); else reject(e); });
    server.listen(listen, '127.0.0.1', () => { server.unref(); resolve(server); });
  });
}
