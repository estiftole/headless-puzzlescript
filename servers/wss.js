const { Worker } = require('worker_threads');
const crypto = require('crypto');
const WebSocket = require('ws');

const PORT = 8080;
const WORKER_COUNT = 4;

const workers = [];
let nextWorkerIdx = 0;

const sessionToClientWs = new Map();
const sessionToWorker = new Map();

for (let i = 0; i < WORKER_COUNT; i++) {
  const worker = new Worker(`./workers/simpleWorker.js`);
  workers.push(worker);
}

workers.forEach((worker) => {
  worker.on('message', (message) => {
    const { sessionId, ...result } = message;
    const clientWs = sessionToClientWs.get(sessionId);

    if (clientWs && clientWs.readyState === WebSocket.OPEN) {

      if (result.type === 'get_image' || result.type === 'reset') {
        const metadata = Buffer.from(JSON.stringify({
          type: result.type,
          shape: result.shape,
          rows: result.rows,
          cols: result.cols,
        }));

        const header = Buffer.allocUnsafe(4);
        header.writeUInt32BE(metadata.length, 0);

        const packet = Buffer.concat([
          header,
          metadata,
          Buffer.from(result.image),
        ]);

        clientWs.send(packet, { binary: true });

      } else if (result.type === 'step') {
        const metadata = Buffer.from(JSON.stringify({
          type: result.state.type,
          shape: result.state.shape,
          rows: result.state.rows,
          cols: result.state.cols,
          terminated: result.terminated,
        }));

        const header = Buffer.allocUnsafe(4);
        header.writeUInt32BE(metadata.length, 0);

        const packet = Buffer.concat([
          header,
          metadata,
          Buffer.from(result.state.image),
        ]);

        clientWs.send(packet, { binary: true });

      } else {
        clientWs.send(JSON.stringify({ sessionId, ...result }));
      }
    }

    if (result.done) {
      sessionToClientWs.delete(sessionId);
      sessionToWorker.delete(sessionId);
    }
  });
});

const wss = new WebSocket.Server({ port: PORT });

wss.on('connection', (ws) => {
  ws.on('message', (message) => {
    try {
      const data = JSON.parse(message);

      if (data.type === 'start_session') {
        const sessionId = crypto.randomUUID();
        sessionToClientWs.set(sessionId, ws);

        const worker = workers[nextWorkerIdx];
        sessionToWorker.set(sessionId, worker);
        nextWorkerIdx = (nextWorkerIdx + 1) % WORKER_COUNT;

        worker.postMessage({ sessionId, ...data });
      }
      else {
        const { sessionId } = data;
        const worker = sessionToWorker.get(sessionId);

        if (!worker) {
          ws.send(JSON.stringify({ error: "Session not found on server" }));
          return;
        }

        worker.postMessage(data);
      }
    } catch (err) {
      ws.send(JSON.stringify({ error: "Malformed payload" }));
    }
  });
});

console.log(`WebSocket Server running on ws://localhost:${PORT}`);
