const express = require("express");
const { createServer } = require("node:http");
const { join } = require("node:path");
const { Server } = require("socket.io");

const app = express();
const server = createServer(app);
const io = new Server(server);
const players = new Map();
const { cleanKeys, move, STEP_MS } = require("./public/movement.mjs");
const roundLength = 60_000;
const breakLength = 8_000;
let coin = randomPosition();
let phase = "waiting";
let deadline = 0;
let round = 0;

app.use(express.static(join(__dirname, "public")));
app.use("/three", express.static(join(__dirname, "node_modules", "three", "build")));

function randomPosition() {
  return { x: Math.random() * 16 - 8, z: Math.random() * 16 - 8 };
}

function startRound(now) {
  round++;
  for (const player of players.values()) {
    Object.assign(player, randomPosition(), { score: 0, queue: [], ack: 0, lastSequence: 0 });
  }
  coin = randomPosition();
  phase = "race";
  deadline = now + roundLength;
}

io.on("connection", (socket) => {
  const player = { ...randomPosition(), score: 0, name: "Racer", queue: [], ack: 0, lastSequence: 0 };
  players.set(socket.id, player);
  socket.on("name", (name) => {
    if (typeof name === "string") {
      player.name = name.replace(/[\p{C}]/gu, "").trim().slice(0, 20) || "Racer";
    }
  });
  socket.on("input", (command) => {
    if (phase !== "race" || command?.round !== round) return;
    const { sequence, keys } = command;
    if (!Number.isSafeInteger(sequence) || sequence <= player.lastSequence) return;
    if (!Array.isArray(keys) || keys.length > 4 || player.queue.length >= 24) return;
    player.lastSequence = sequence;
    player.queue.push({ sequence, keys: cleanKeys(keys) });
  });
  socket.on("disconnect", () => {
    players.delete(socket.id);
    if (!players.size) phase = "waiting";
  });
});

setInterval(() => {
  if (!players.size) return;
  const now = Date.now();
  if (phase === "waiting" || (phase === "results" && now >= deadline)) {
    startRound(now);
  } else if (phase === "race" && now >= deadline) {
    phase = "results";
    deadline = now + breakLength;
  }

  if (phase === "race") {
    for (const player of players.values()) {
      const command = player.queue.shift();
      if (!command) continue;
      player.ack = command.sequence;
      move(player, command.keys);
      if (Math.hypot(player.x - coin.x, player.z - coin.z) < 0.85) {
        player.score++;
        coin = randomPosition();
      }
    }
  }

  const roster = [...players].map(([id, { x, z, name, score, ack }]) => ({ id, x, z, name, score, ack }));
  roster.sort((a, b) => b.score - a.score);
  io.volatile.emit("state", {
    roster, coin, phase, round, seconds: Math.max(0, Math.ceil((deadline - now) / 1000)),
  });
}, STEP_MS);

const port = process.env.PORT || 3000;
server.listen(port, "0.0.0.0", () => console.log(`Open http://localhost:${port}`));
