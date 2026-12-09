import { move, STEP_MS } from "./movement.mjs";
import * as THREE from "./three/three.module.js";
const arena = document.querySelector("#arena");
const notice = document.querySelector("#notice");
const name = document.querySelector("#name");
const scores = document.querySelector("#scores");
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x171f1b);
const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 150);
camera.position.set(0, 30, 22);
camera.lookAt(0, 0, 0);
scene.add(new THREE.HemisphereLight(0xf3ffe7, 0x405c55, 2));
const sun = new THREE.DirectionalLight(0xc8fff7, 2);
sun.position.set(-8, 14, 10);
scene.add(sun, new THREE.GridHelper(20, 20, 0x9bbc82, 0x415b4d));

function mesh(shape, color) {
  const item = new THREE.Mesh(shape, new THREE.MeshStandardMaterial({ color, flatShading: true }));
  scene.add(item);
  return item;
}
const floor = mesh(new THREE.BoxGeometry(20, 0.4, 20), 0x263c33);
floor.position.y = -0.21;
const coin = mesh(new THREE.IcosahedronGeometry(0.5), 0xffcf40);
coin.visible = false;
const cube = new THREE.BoxGeometry(0.94, 1, 0.94);
const racers = new Map();
const keys = new Set();
const touches = new Map();
const arrows = new Map([["ArrowUp","w"],["ArrowLeft","a"],["ArrowDown","s"],["ArrowRight","d"]]);

function start(renderer) {
  arena.append(renderer.domElement);
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.25));
  new ResizeObserver(() => {
    const { clientWidth: width, clientHeight: height } = arena;
    camera.aspect = width / height;
    camera.zoom = Math.min(1, camera.aspect / 1.12);
    camera.updateProjectionMatrix();
    renderer.setSize(width, height);
  }).observe(arena);

  const socket = window.io({ transports: ["websocket", "polling"], tryAllTransports: true });
  try { name.value = localStorage.getItem("vox-name") || ""; } catch {}
  function sendName() { socket.emit("name", name.value); }
  socket.on("connect", sendName);
  document.querySelector("#profile").addEventListener("submit", (event) => {
    event.preventDefault();
    try { localStorage.setItem("vox-name", name.value); } catch {}
    sendName();
    name.blur();
  });

  const timer = document.querySelector("#timer");
  const label = document.querySelector("#phase");
  let currentRound;
  let racing = false;
  let sequence = 0;
  let pending = [];
  let inputTime = 0;
  let authority;
  const predicted = { x: 0, z: 0 };

  function offline() {
    racing = false;
    currentRound = undefined;
    authority = undefined;
    pending = [];
    inputTime = 0;
    notice.hidden = false;
    notice.textContent = "Arena offline. Reconnecting.";
    label.textContent = "OFFLINE";
    timer.textContent = "--";
  }
  socket.on("disconnect", offline);
  socket.on("connect_error", offline);
  let standings = "";
  socket.on("state", ({ roster, coin: position, phase, round, seconds }) => {
    if (round !== currentRound || phase !== "race") {
      pending = [];
      inputTime = 0;
    }
    currentRound = round;
    racing = phase === "race";
    authority = roster.find((player) => player.id === socket.id);
    if (authority) pending = pending.filter((command) => command.sequence > authority.ack);
    const active = new Set();
    for (const { id, x, z } of roster) {
      active.add(id);
      if (!racers.has(id)) {
        const model = mesh(cube, id === socket.id ? 0xc5f357 : 0xb79bff);
        model.position.set(x, 0.5, z);
        racers.set(id, { model, target: model.position.clone() });
      }
      racers.get(id).target.set(x, 0.5, z);
    }
    for (const [id, { model }] of racers) {
      if (active.has(id)) continue;
      scene.remove(model);
      model.material.dispose();
      racers.delete(id);
    }
    coin.position.x = position.x;
    coin.position.z = position.z;
    coin.visible = phase === "race";
    notice.hidden = phase === "race";
    timer.textContent = String(seconds).padStart(2, "0");
    label.textContent = phase === "race" ? "TIME LEFT" : "NEXT ROUND";
    if (phase === "results") {
      const best = roster[0]?.score;
      const winners = roster.filter((racer) => racer.score === best);
      notice.textContent = !best ? "No coins collected this round."
        : winners.length > 1 ? "Round tied at " + best + " coins"
        : winners[0].name + " wins with " + best + " coins";
    }
    const next = JSON.stringify(roster.map(({ id, name, score }) => [id, name, score, id === socket.id]));
    if (next === standings) return;
    standings = next;
    scores.replaceChildren(...roster.map(({ id, name, score }) => {
      const entry = document.createElement("li");
      const points = document.createElement("strong");
      points.textContent = score;
      entry.classList.toggle("self", id === socket.id);
      entry.append(points, id === socket.id ? name + " (you)" : name);
      return entry;
    }));
  });

  function direction(event) { return arrows.get(event.key) || event.key.toLowerCase(); }
  window.addEventListener("keydown", (event) => {
    if (event.target === name || event.ctrlKey || event.altKey || event.metaKey) return;
    const key = direction(event);
    if (!["w", "a", "s", "d"].includes(key)) return;
    event.preventDefault();
    keys.add(key);
  });
  window.addEventListener("keyup", (event) => keys.delete(direction(event)));
  window.addEventListener("blur", () => { keys.clear(); touches.clear(); });
  name.addEventListener("focus", () => keys.clear());
  for (const button of document.querySelectorAll("[data-key]")) {
    button.addEventListener("pointerdown", (event) => {
      event.preventDefault();
      button.setPointerCapture(event.pointerId);
      touches.set(event.pointerId, button.dataset.key);
    });
    for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) {
      button.addEventListener(type, (event) => touches.delete(event.pointerId));
    }
  }
  let previousFrame;
  renderer.setAnimationLoop((time) => {
    const elapsed = Math.min((time - (previousFrame ?? time)) / 1000, 0.1);
    previousFrame = time;
    const held = [...new Set([...keys, ...touches.values()])];
    const canMove = socket.connected && racing && authority;
    if (canMove && held.length && pending.length < 24) {
      inputTime += Math.min(elapsed * 1000, STEP_MS * 2);
      while (inputTime >= STEP_MS && pending.length < 24) {
        inputTime -= STEP_MS;
        const command = { round: currentRound, sequence: ++sequence, keys: held };
        pending.push(command);
        socket.emit("input", command);
      }
    } else {
      inputTime = 0;
    }
    const blend = 1 - Math.exp(-32 * elapsed);
    coin.rotation.set(time * 0.001, time * 0.002, 0);
    coin.position.y = 0.73 + 0.15 * Math.sin(time * 0.005);
    for (const [id, { model, target }] of racers) {
      if (id === socket.id && canMove) {
        Object.assign(predicted, { x: authority.x, z: authority.z });
        for (const command of pending) move(predicted, command.keys);
        if (held.length && pending.length < 24) move(predicted, held, inputTime / STEP_MS);
        model.position.set(predicted.x, target.y, predicted.z);
        continue;
      }
      if (model.position.distanceToSquared(target) > 9) model.position.copy(target);
      else model.position.lerp(target, blend);
    }
    renderer.render(scene, camera);
  });
}

try {
  start(new THREE.WebGLRenderer({ antialias: false }));
} catch (error) {
  console.error(error);
  notice.textContent = "Could not start the 3D arena. Check that your browser supports WebGL.";
}
