const express = require("express");
const { createServer } = require("node:http");
const { join } = require("node:path");
const { Server } = require("socket.io");

const app = express();
const server = createServer(app);
const io = new Server(server);

app.use(express.static(join(__dirname, "public")));
app.use("/three", express.static(join(__dirname, "node_modules", "three", "build")));

const players = {};
let coin = { x: 0, z: 0 };

const STEP = 0.4;
const PICKUP_RADIUS = 0.85;

const directions = {
  w: [0, -1],
  a: [-1, 0],
  s: [0, 1],
  d: [1, 0],
};

function broadcastState() {
  io.emit("state", { players, coin });
}

function keepInsideArena(value) {
  return Math.max(-9, Math.min(9, value));
}

io.on("connection", (socket) => {
  const player = {
    x: Math.random() * 16 - 8,
    z: Math.random() * 16 - 8,
    score: 0,
  };

  players[socket.id] = player;
  broadcastState();

  socket.on("move", (key) => {
    if (typeof key !== "string" || !Object.hasOwn(directions, key)) return;

    const [dx, dz] = directions[key];
    player.x = keepInsideArena(player.x + dx * STEP);
    player.z = keepInsideArena(player.z + dz * STEP);

    if (Math.hypot(player.x - coin.x, player.z - coin.z) < PICKUP_RADIUS) {
      player.score++;
      coin = {
        x: Math.random() * 16 - 8,
        z: Math.random() * 16 - 8,
      };
    }

    broadcastState();
  });

  socket.on("disconnect", () => {
    delete players[socket.id];
    broadcastState();
  });
});

server.listen(3000, "0.0.0.0", () => {
  console.log("Open http://localhost:3000");
});