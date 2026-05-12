const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const root = __dirname;
const port = Number(process.env.PORT || process.argv[2] || 5173);
const rooms = new Map();
const types = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
};

const server = http.createServer((req, res) => {
  const url = new URL(req.url, "http://localhost");
  if (url.pathname === "/health") {
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({ ok: true, rooms: rooms.size }));
    return;
  }
  const relativePath = url.pathname === "/" ? "index.html" : decodeURIComponent(url.pathname).replace(/^\/+/, "");
  const filePath = path.resolve(root, relativePath);

  if (!filePath.startsWith(root)) {
    res.writeHead(403);
    res.end("forbidden");
    return;
  }

  fs.readFile(filePath, (error, buffer) => {
    if (error) {
      res.writeHead(404);
      res.end("not found");
      return;
    }

    res.writeHead(200, { "Content-Type": types[path.extname(filePath)] || "application/octet-stream" });
    res.end(buffer);
  });
});

server.on("upgrade", (req, socket) => {
  const key = req.headers["sec-websocket-key"];
  if (!key) {
    socket.destroy();
    return;
  }

  const accept = crypto
    .createHash("sha1")
    .update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`)
    .digest("base64");

  socket.write(
    [
      "HTTP/1.1 101 Switching Protocols",
      "Upgrade: websocket",
      "Connection: Upgrade",
      `Sec-WebSocket-Accept: ${accept}`,
      "",
      "",
    ].join("\r\n"),
  );

  const peer = { socket, id: crypto.randomUUID(), clientId: "", name: "Игрок", room: "", host: false };
  socket.on("data", (buffer) => readFrames(buffer).forEach((text) => handleMessage(peer, text)));
  socket.on("close", () => removePeer(peer));
  socket.on("error", () => removePeer(peer));
});

function handleMessage(peer, text) {
  let message;
  try {
    message = JSON.parse(text);
  } catch {
    send(peer, { type: "error", message: "Сервер не понял сообщение." });
    return;
  }

  if (message.type === "createRoom") {
    const room = makeRoomCode();
    peer.room = room;
    peer.host = true;
    peer.name = cleanName(message.name);
    peer.clientId = message.clientId || peer.id;
    rooms.set(room, { host: peer, peers: [peer] });
    send(peer, { type: "roomCreated", room, roster: roster(room) });
    broadcastRoster(room);
    return;
  }

  if (message.type === "joinRoom") {
    const room = String(message.room || "").toUpperCase();
    const data = rooms.get(room);
    if (!data) {
      send(peer, { type: "error", message: "Такой комнаты нет. Проверьте код." });
      return;
    }
    if (data.peers.length >= 6) {
      send(peer, { type: "error", message: "На объекте уже 6 человек." });
      return;
    }
    peer.room = room;
    peer.host = false;
    peer.name = cleanName(message.name);
    peer.clientId = message.clientId || peer.id;
    data.peers.push(peer);
    send(peer, { type: "joined", room, playerIndex: data.peers.length - 1, roster: roster(room) });
    broadcastRoster(room);
    return;
  }

  if (message.type === "intent") {
    const data = rooms.get(message.room);
    if (data?.host) send(data.host, { type: "intent", intent: message.intent });
    return;
  }

  if (message.type === "state") {
    const data = rooms.get(message.room);
    if (!data || data.host !== peer) return;
    data.state = message.state;
    data.peers.forEach((target) => {
      const playerIndex = Math.max(0, message.state.players.findIndex((player) => player.clientId === target.clientId));
      send(target, { type: "state", state: message.state, playerIndex });
    });
  }
}

function removePeer(peer) {
  if (!peer.room || !rooms.has(peer.room)) return;
  const data = rooms.get(peer.room);
  data.peers = data.peers.filter((item) => item !== peer);
  if (data.host === peer || data.peers.length === 0) {
    data.peers.forEach((item) => send(item, { type: "error", message: "Хост закрыл комнату." }));
    rooms.delete(peer.room);
    return;
  }
  broadcastRoster(peer.room);
}

function broadcastRoster(room) {
  const data = rooms.get(room);
  if (!data) return;
  data.peers.forEach((peer) => send(peer, { type: "roster", roster: roster(room) }));
}

function roster(room) {
  const data = rooms.get(room);
  return data ? data.peers.map((peer) => ({ name: peer.name, clientId: peer.clientId, host: peer.host })) : [];
}

function makeRoomCode() {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code = "";
  do {
    code = Array.from({ length: 6 }, () => alphabet[Math.floor(Math.random() * alphabet.length)]).join("");
  } while (rooms.has(code));
  return code;
}

function cleanName(name) {
  return String(name || "Игрок").trim().slice(0, 16) || "Игрок";
}

function send(peer, message) {
  if (peer.socket.destroyed) return;
  peer.socket.write(writeFrame(JSON.stringify(message)));
}

function readFrames(buffer) {
  const messages = [];
  let offset = 0;
  while (offset + 2 <= buffer.length) {
    const byte1 = buffer[offset++];
    const byte2 = buffer[offset++];
    let length = byte2 & 0x7f;
    if (length === 126) {
      length = buffer.readUInt16BE(offset);
      offset += 2;
    } else if (length === 127) {
      length = Number(buffer.readBigUInt64BE(offset));
      offset += 8;
    }
    const masked = (byte2 & 0x80) !== 0;
    const mask = masked ? buffer.subarray(offset, offset + 4) : null;
    if (masked) offset += 4;
    const payload = buffer.subarray(offset, offset + length);
    offset += length;
    if ((byte1 & 0x0f) === 8) return messages;
    if ((byte1 & 0x0f) !== 1) continue;
    const decoded = Buffer.alloc(payload.length);
    for (let i = 0; i < payload.length; i += 1) decoded[i] = masked ? payload[i] ^ mask[i % 4] : payload[i];
    messages.push(decoded.toString("utf8"));
  }
  return messages;
}

function writeFrame(text) {
  const payload = Buffer.from(text);
  const length = payload.length;
  let header;
  if (length < 126) {
    header = Buffer.from([0x81, length]);
  } else if (length < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x81;
    header[1] = 126;
    header.writeUInt16BE(length, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x81;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(length), 2);
  }
  return Buffer.concat([header, payload]);
}

server.listen(port, "0.0.0.0", () => {
  console.log(`Унострой: http://localhost:${port}/`);
});
