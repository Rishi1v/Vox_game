const express = require("express");
const { createServer } = require("node:http");
const { join } = require("node:path");
const { Server } = require("socket.io");

const app = express();
const server = createServer(app);
const io = new Server(server);
const players = new Map();
const directions = { w: [0, -1], a: [-1, 0], s: [0, 1], d: [1, 0] };
const roundLength = 60_000;
const breakLength = 8_000;
let coin = randomPosition();
let phase = "waiting";
let deadline = 0;

app.use(express.static(join(__dirname, "public")));
app.use("/three", express.static(join(__dirname, "node_modules", "three", "build")));

function randomPosition() {
  return { x: Math.random() * 16 - 8, z: Math.random() * 16 - 8 };
}

function startRound(now) {
  for (const player of players.values()) {
    Object.assign(player, randomPosition(), { score: 0 });
  }
  coin = randomPosition();
  phase = "race";
  deadline = now + roundLength;
}

function clamp(value) {
  return Math.max(-9, Math.min(9, value));
}

io.on("connection", (socket) => {
  const player = { ...randomPosition(), score: 0, name: "Racer", keys: [], lastInput: 0 };
  players.set(socket.id, player);
  socket.on("name", (name) => {
    if (typeof name === "string") {
      player.name = name.replace(/[\p{C}]/gu, "").trim().slice(0, 20) || "Racer";
    }
  });
  socket.on("input", (keys) => {
    if (!Array.isArray(keys) || keys.length > 4) return;
    player.keys = [...new Set(keys.filter((key) => typeof key === "string" && Object.hasOwn(directions, key)))];
    player.lastInput = Date.now();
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
      if (now - player.lastInput > 350 || !player.keys.length) continue;
      let x = 0;
      let z = 0;
      for (const key of player.keys) {
        x += directions[key][0];
        z += directions[key][1];
      }
      const scale = 0.35 / (Math.hypot(x, z) || 1);
      player.x = clamp(player.x + x * scale);
      player.z = clamp(player.z + z * scale);
      if (Math.hypot(player.x - coin.x, player.z - coin.z) < 0.85) {
        player.score++;
        coin = randomPosition();
      }
    }
  }

  const roster = [...players].map(([id, { x, z, name, score }]) => ({ id, x, z, name, score }));
  roster.sort((a, b) => b.score - a.score);
  io.volatile.emit("state", {
    roster, coin, phase, seconds: Math.max(0, Math.ceil((deadline - now) / 1000)),
  });
}, 33);

const port = process.env.PORT || 3000;
server.listen(port, "0.0.0.0", () => console.log(`Open http://localhost:${port}`));
