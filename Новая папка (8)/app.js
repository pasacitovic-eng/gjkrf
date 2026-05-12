const categories = [
  { id: "brick", name: "Кирпичи", icon: "▧", color: "#e5483f", item: "кирпича" },
  { id: "concrete", name: "Бетон", icon: "▰", color: "#3d7ee8", item: "бетон" },
  { id: "electric", name: "Электрика", icon: "⚡", color: "#f5c542", item: "электрика" },
  { id: "plumb", name: "Сантехника", icon: "◌", color: "#25ad66", item: "сантехника" },
];

const specials = {
  draw2: { name: "Подвези материалы", short: "+2", icon: "+2" },
  reverse: { name: "Смена бригады", short: "↻", icon: "↻" },
  skip: { name: "Техника сломалась", short: "×", icon: "⛔" },
  wild: { name: "Прораб", short: "П", icon: "★" },
  wild4: { name: "Срочная закупка", short: "+4", icon: "+4" },
};

const phrases = {
  number: ["Нормально кладем!", "Ровно по уровню!", "Смета пока держится!"],
  draw2: ["Подвези материалы!", "Где цемент?! Две позиции на склад!"],
  reverse: ["Смена бригады! Разворачиваемся!", "Теперь работаем в другую сторону!"],
  skip: ["Техника сломалась!", "Перекур вне графика!"],
  wild: ["Прораб недоволен!", "Прораб сказал: меняем категорию!"],
  wild4: ["Объект горит!", "Срочная закупка! Четыре накладные сверху!"],
  draw: ["Иду на склад.", "Берем со склада, без паники."],
  win: ["Объект сдан!", "Каски вверх, смена закрыта!"],
};

let state;
let soundOn = true;
let pendingWildCard = null;
let pendingWildPlayer = null;
let audioContext = null;
let localPlayerIndex = 0;
let lastEventId = null;

const net = {
  mode: "offline",
  socket: null,
  room: "",
  clientId: localStorage.getItem("unostroyClientId") || crypto.randomUUID(),
  roster: [],
};
localStorage.setItem("unostroyClientId", net.clientId);

const el = {
  startScreen: document.querySelector("#startScreen"),
  gameScreen: document.querySelector("#gameScreen"),
  winScreen: document.querySelector("#winScreen"),
  startGame: document.querySelector("#startGame"),
  restartGame: document.querySelector("#restartGame"),
  playAgain: document.querySelector("#playAgain"),
  playerCount: document.querySelector("#playerCount"),
  playerName: document.querySelector("#playerName"),
  offlineMode: document.querySelector("#offlineMode"),
  onlineMode: document.querySelector("#onlineMode"),
  onlinePanel: document.querySelector("#onlinePanel"),
  createRoom: document.querySelector("#createRoom"),
  joinRoom: document.querySelector("#joinRoom"),
  roomCode: document.querySelector("#roomCode"),
  onlineStatus: document.querySelector("#onlineStatus"),
  inviteBox: document.querySelector("#inviteBox"),
  inviteLink: document.querySelector("#inviteLink"),
  copyInvite: document.querySelector("#copyInvite"),
  onlineRoster: document.querySelector("#onlineRoster"),
  roomBadge: document.querySelector("#roomBadge"),
  players: document.querySelector("#players"),
  hand: document.querySelector("#hand"),
  discardCard: document.querySelector("#discardCard"),
  currentCategory: document.querySelector("#currentCategory"),
  turnTitle: document.querySelector("#turnTitle"),
  deckCount: document.querySelector("#deckCount"),
  drawCard: document.querySelector("#drawCard"),
  log: document.querySelector("#log"),
  hintText: document.querySelector("#hintText"),
  handHelp: document.querySelector("#handHelp"),
  rulesToggle: document.querySelector("#rulesToggle"),
  rulesDrawer: document.querySelector("#rulesDrawer"),
  soundToggle: document.querySelector("#soundToggle"),
  effectLayer: document.querySelector("#effectLayer"),
  categoryDialog: document.querySelector("#categoryDialog"),
  categoryChoices: document.querySelector("#categoryChoices"),
  winnerTitle: document.querySelector("#winnerTitle"),
  winnerText: document.querySelector("#winnerText"),
};

function createDeck() {
  const deck = [];
  for (const category of categories) {
    for (let n = 0; n <= 9; n += 1) {
      deck.push(makeCard("number", category.id, n));
      if (n !== 0) deck.push(makeCard("number", category.id, n));
    }
    ["draw2", "reverse", "skip"].forEach((type) => {
      deck.push(makeCard(type, category.id));
      deck.push(makeCard(type, category.id));
    });
  }
  for (let i = 0; i < 4; i += 1) {
    deck.push(makeCard("wild"));
    deck.push(makeCard("wild4"));
  }
  return shuffle(deck);
}

function makeCard(type, category = "wild", value = null) {
  return { id: crypto.randomUUID(), type, category, value };
}

function shuffle(cards) {
  const copy = [...cards];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function setMode(mode) {
  net.mode = mode;
  el.offlineMode.classList.toggle("active", mode === "offline");
  el.onlineMode.classList.toggle("active", mode !== "offline");
  el.onlinePanel.classList.toggle("hidden", mode === "offline");
  el.startGame.textContent = mode === "host" ? "Начать онлайн-смену" : "Начать смену";
}

function connectSocket() {
  if (net.socket && net.socket.readyState <= 1) return net.socket;
  const protocol = location.protocol === "https:" ? "wss:" : "ws:";
  const host = location.host || "localhost:5173";
  net.socket = new WebSocket(`${protocol}//${host}`);

  net.socket.addEventListener("message", (event) => {
    const message = JSON.parse(event.data);
    if (message.type === "roomCreated") {
      net.mode = "host";
      net.room = message.room;
      net.roster = message.roster;
      localPlayerIndex = 0;
      el.roomCode.value = message.room;
      updateInviteLink(message.room);
      setOnlineStatus(`Комната ${message.room} создана. Отправьте друзьям ссылку ниже.`);
      renderRoster();
    }
    if (message.type === "joined") {
      net.mode = "client";
      net.room = message.room;
      net.roster = message.roster;
      localPlayerIndex = message.playerIndex;
      updateInviteLink(message.room);
      setOnlineStatus(`Вы в комнате ${message.room}. Ждем старт от хоста.`);
      renderRoster();
    }
    if (message.type === "roster") {
      net.roster = message.roster;
      renderRoster();
    }
    if (message.type === "state") {
      state = message.state;
      localPlayerIndex = message.playerIndex;
      showGame();
      render();
      consumeRemoteEvent();
    }
    if (message.type === "intent" && net.mode === "host") {
      handleRemoteIntent(message.intent);
    }
    if (message.type === "error") setOnlineStatus(message.message);
  });

  net.socket.addEventListener("close", () => setOnlineStatus("Связь с комнатой потеряна. Сервер нужно запустить заново."));
  return net.socket;
}

function send(message) {
  if (!net.socket || net.socket.readyState !== WebSocket.OPEN) return false;
  net.socket.send(JSON.stringify(message));
  return true;
}

function createRoom() {
  setMode("host");
  const socket = connectSocket();
  socket.addEventListener("open", () => send({ type: "createRoom", name: getPlayerName(), clientId: net.clientId }), { once: true });
  if (socket.readyState === WebSocket.OPEN) send({ type: "createRoom", name: getPlayerName(), clientId: net.clientId });
}

function joinRoom() {
  setMode("client");
  const room = normalizeRoom(el.roomCode.value);
  if (!room) {
    setOnlineStatus("Введите код комнаты.");
    return;
  }
  const socket = connectSocket();
  const payload = { type: "joinRoom", room, name: getPlayerName(), clientId: net.clientId };
  socket.addEventListener("open", () => send(payload), { once: true });
  if (socket.readyState === WebSocket.OPEN) send(payload);
}

function normalizeRoom(value) {
  return value.trim().toUpperCase().replace(/[^A-Z0-9А-Я]/g, "").slice(0, 8);
}

function getPlayerName() {
  return el.playerName.value.trim() || "Бригадир";
}

function setOnlineStatus(text) {
  el.onlineStatus.textContent = text;
}

function updateInviteLink(room) {
  const url = new URL(location.href);
  url.searchParams.set("room", room);
  el.inviteBox.classList.remove("hidden");
  el.inviteLink.value = url.toString();
}

async function copyInviteLink() {
  if (!el.inviteLink.value) return;
  try {
    await navigator.clipboard.writeText(el.inviteLink.value);
    setOnlineStatus("Ссылка скопирована. Можно кидать в чат.");
  } catch {
    el.inviteLink.select();
    setOnlineStatus("Скопируйте ссылку из поля вручную.");
  }
}

function renderRoster() {
  el.onlineRoster.innerHTML = "";
  net.roster.forEach((player, index) => {
    const row = document.createElement("div");
    row.className = "online-player";
    row.innerHTML = `<b>${index + 1}. ${player.name}</b><span>${player.host ? "хост" : "онлайн"}</span>`;
    el.onlineRoster.append(row);
  });
}

function startGame() {
  if (net.mode === "client") {
    setOnlineStatus("Партию запускает создатель комнаты.");
    return;
  }
  const onlinePlayers = net.mode === "host" ? net.roster : [];
  buildGame(onlinePlayers);
  showGame();
  addLog("Началась смена. На столе первая заявка.");
  broadcastState();
  render();
  maybeBotTurn();
}

function buildGame(onlinePlayers = []) {
  const count = Number(el.playerCount.value);
  const names = onlinePlayers.length ? onlinePlayers.map((player) => player.name) : [getPlayerName()];
  for (let i = names.length + 1; i <= count; i += 1) names.push(`Бригада ${i}`);

  state = {
    deck: createDeck(),
    discard: [],
    players: names.map((name, index) => ({
      name,
      hand: [],
      bot: onlinePlayers.length ? index >= onlinePlayers.length : index !== 0,
      clientId: onlinePlayers[index]?.clientId || null,
      connected: onlinePlayers.length ? Boolean(onlinePlayers[index]) : index === 0,
    })),
    current: 0,
    direction: 1,
    currentCategory: null,
    locked: false,
    gameOver: false,
    logs: [],
    event: null,
    room: net.room,
  };

  localPlayerIndex = 0;
  for (let round = 0; round < 7; round += 1) {
    state.players.forEach((player) => player.hand.push(drawFromDeck()));
  }

  let first = drawFromDeck();
  while (!first || first.type !== "number") {
    state.deck.unshift(first);
    state.deck = shuffle(state.deck);
    first = drawFromDeck();
  }
  state.discard.push(first);
  state.currentCategory = first.category;
}

function showGame() {
  el.startScreen.classList.add("hidden");
  el.winScreen.classList.add("hidden");
  el.gameScreen.classList.remove("hidden");
}

function drawFromDeck() {
  if (state.deck.length === 0) recycleDiscard();
  return state.deck.pop();
}

function recycleDiscard() {
  const top = state.discard.pop();
  state.deck = shuffle(state.discard);
  state.discard = [top];
  addLog("Склад перетасован из старых накладных.");
}

function topCard() {
  return state.discard[state.discard.length - 1];
}

function isPlayable(card) {
  const top = topCard();
  return (
    card.category === "wild" ||
    card.category === state.currentCategory ||
    card.type === top.type ||
    (card.type === "number" && top.type === "number" && card.value === top.value)
  );
}

function requestPlay(playerIndex, cardId, chosenCategory = null) {
  const player = state.players[playerIndex];
  const card = player?.hand.find((item) => item.id === cardId);
  if (card && (card.type === "wild" || card.type === "wild4") && !chosenCategory) {
    pendingWildCard = cardId;
    pendingWildPlayer = playerIndex;
    openCategoryDialog();
    return;
  }
  if (net.mode === "client") {
    send({ type: "intent", room: net.room, intent: { action: "play", playerIndex, cardId, chosenCategory } });
    return;
  }
  playCard(playerIndex, cardId, chosenCategory);
}

function playCard(playerIndex, cardId, chosenCategory = null) {
  if (state.locked || state.gameOver || playerIndex !== state.current) return;
  const player = state.players[playerIndex];
  const cardIndex = player.hand.findIndex((card) => card.id === cardId);
  if (cardIndex < 0) return;
  const card = player.hand[cardIndex];
  if (!isPlayable(card)) {
    thud();
    setHint("Эта карта не подходит к текущей заявке.");
    return;
  }

  if ((card.type === "wild" || card.type === "wild4") && !chosenCategory) {
    pendingWildCard = cardId;
    pendingWildPlayer = playerIndex;
    openCategoryDialog();
    return;
  }

  player.hand.splice(cardIndex, 1);
  state.discard.push(card);
  state.currentCategory = chosenCategory || card.category;
  setEvent("play", { card, player: player.name });
  speak(card.type);
  triggerEffects(card);
  addLog(`${player.name}: ${cardLabel(card)}.`);

  if (player.hand.length === 0) {
    win(player);
    broadcastState();
    return;
  }

  applyCardEffect(card);
  broadcastState();
  render();
  maybeBotTurn();
}

function applyCardEffect(card) {
  if (card.type === "reverse") {
    state.direction *= -1;
    addLog("Очередь развернулась. Смена бригады!");
    advance(1);
    return;
  }

  if (card.type === "skip") {
    const skipped = nextIndex(1);
    addLog(`${state.players[skipped].name} чинит технику и пропускает ход.`);
    advance(2);
    return;
  }

  if (card.type === "draw2" || card.type === "wild4") {
    const target = nextIndex(1);
    const amount = card.type === "draw2" ? 2 : 4;
    for (let i = 0; i < amount; i += 1) state.players[target].hand.push(drawFromDeck());
    addLog(`${state.players[target].name} берет ${amount} со склада и пропускает ход.`);
    advance(2);
    return;
  }

  advance(1);
}

function nextIndex(steps) {
  const total = state.players.length;
  return (state.current + state.direction * steps + total * 10) % total;
}

function advance(steps) {
  state.current = nextIndex(steps);
}

function requestDraw() {
  if (net.mode === "client") {
    send({ type: "intent", room: net.room, intent: { action: "draw", playerIndex: localPlayerIndex } });
    return;
  }
  drawForCurrent();
}

function drawForCurrent() {
  if (state.locked || state.gameOver) return;
  const player = state.players[state.current];
  const card = drawFromDeck();
  player.hand.push(card);
  setEvent("draw", { player: player.name });
  speak("draw");
  addLog(`${player.name} берет карту со склада.`);
  triggerBricks(4);
  triggerDust(8);
  if (!isPlayable(card) || player.bot) {
    advance(1);
  } else {
    setHint("Повезло: новую карту можно сразу сыграть.");
  }
  broadcastState();
  render();
  maybeBotTurn();
}

function maybeBotTurn() {
  if (net.mode === "client") return;
  const player = state.players[state.current];
  if (!player || !player.bot || state.gameOver) return;
  state.locked = true;
  render();
  window.setTimeout(() => {
    const playable = player.hand.filter(isPlayable);
    if (playable.length) {
      const card = playable[Math.floor(Math.random() * playable.length)];
      const chosen = card.category === "wild" ? randomCategory().id : null;
      state.locked = false;
      playCard(state.current, card.id, chosen);
    } else {
      state.locked = false;
      drawForCurrent();
    }
  }, 760);
}

function randomCategory() {
  return categories[Math.floor(Math.random() * categories.length)];
}

function openCategoryDialog() {
  el.categoryChoices.innerHTML = "";
  categories.forEach((category) => {
    const button = document.createElement("button");
    button.className = "category-choice";
    button.style.background = category.color;
    button.value = category.id;
    button.textContent = category.name;
    button.addEventListener("click", () => {
      const cardId = pendingWildCard;
      const playerIndex = pendingWildPlayer;
      pendingWildCard = null;
      pendingWildPlayer = null;
      requestPlay(playerIndex, cardId, category.id);
    });
    el.categoryChoices.append(button);
  });
  el.categoryDialog.showModal();
}

function render() {
  if (!state) return;
  const current = state.players[state.current];
  const localPlayer = state.players[localPlayerIndex] || state.players[0];
  const category = categories.find((item) => item.id === state.currentCategory);
  const myTurn = state.current === localPlayerIndex && !state.locked && !state.gameOver;

  el.turnTitle.textContent = `Ходит: ${current.name}`;
  el.deckCount.textContent = state.deck.length;
  el.currentCategory.textContent = category ? category.name : "Любая категория";
  el.currentCategory.style.setProperty("--active-color", category?.color || "#252a35");
  el.drawCard.disabled = !myTurn || current.bot;
  el.roomBadge.classList.toggle("hidden", !state.room);
  el.roomBadge.textContent = state.room ? `Онлайн-комната: ${state.room} • вы: ${localPlayer.name}` : "";
  el.handHelp.textContent = myTurn ? "Ваш ход: сыграйте карту или берите со склада" : current.bot ? "Бот думает над сметой" : `Ждем ход: ${current.name}`;

  renderLogs();
  el.players.innerHTML = "";
  state.players.forEach((player, index) => {
    const chip = document.createElement("div");
    chip.className = `player-chip ${index === state.current ? "active" : ""} ${index === localPlayerIndex ? "local" : ""}`;
    const marker = player.bot ? "авто" : player.connected ? "онлайн" : "офлайн";
    chip.innerHTML = `<b>${player.name}</b><span>${player.hand.length} карт • ${marker}</span>`;
    el.players.append(chip);
  });

  el.discardCard.replaceWith(renderCard(topCard(), { big: true }));
  el.discardCard = document.querySelector("#discardCard");

  el.hand.innerHTML = "";
  localPlayer.hand.forEach((card) => {
    const playable = myTurn && isPlayable(card);
    const cardEl = renderCard(card, { playable });
    if (!playable) cardEl.classList.add("disabled");
    cardEl.addEventListener("click", () => requestPlay(localPlayerIndex, card.id));
    el.hand.append(cardEl);
  });
}

function renderCard(card, options = {}) {
  const category = categories.find((item) => item.id === card.category);
  const meta = specials[card.type];
  const div = document.createElement("button");
  div.type = "button";
  div.id = options.big ? "discardCard" : "";
  div.className = `card ${card.category} ${options.big ? "big-card" : ""} ${options.playable ? "playable" : ""}`;
  div.style.setProperty("--card-color", category?.color || "#252a35");
  div.setAttribute("aria-label", cardLabel(card));

  const top = card.type === "number" ? card.value : meta.short;
  const icon = card.type === "number" ? category.icon : meta.icon;
  const name = card.type === "number" ? `${card.value} ${category.item}` : meta.name;
  const catName = category ? category.name : "Любая";

  div.innerHTML = `
    <span class="card-face">
      <span class="card-top"><span>${top}</span><span>${catName}</span></span>
      <span class="card-main"><span class="card-symbol">${icon}</span><span class="card-name">${name}</span></span>
      <span class="card-bottom"><span>${catName}</span><span>${top}</span></span>
    </span>
  `;
  return div;
}

function cardLabel(card) {
  if (card.type === "number") {
    const category = categories.find((item) => item.id === card.category);
    return `${card.value} ${category.item}`;
  }
  return specials[card.type].name;
}

function addLog(text) {
  if (!state.logs) state.logs = [];
  state.logs.unshift(text);
  state.logs = state.logs.slice(0, 18);
  renderLogs();
}

function renderLogs() {
  el.log.innerHTML = "";
  (state.logs || []).forEach((text) => {
    const entry = document.createElement("div");
    entry.className = "log-entry";
    entry.textContent = text;
    el.log.append(entry);
  });
}

function setHint(text) {
  el.hintText.textContent = text;
  window.setTimeout(() => {
    if (!state?.gameOver) el.hintText.textContent = "Подберите карту по категории или типу.";
  }, 1800);
}

function speak(type) {
  const list = phrases[type] || phrases.number;
  const phrase = list[Math.floor(Math.random() * list.length)];
  addLog(`Рация: «${phrase}»`);
  playToolSound(type);
  if (!soundOn || !window.speechSynthesis) return;
  const utterance = new SpeechSynthesisUtterance(phrase);
  utterance.lang = "ru-RU";
  utterance.rate = type === "wild4" ? 1.18 : 1.04;
  utterance.pitch = type === "skip" ? 0.82 : 1.06;
  window.speechSynthesis.cancel();
  window.speechSynthesis.speak(utterance);
}

function getAudioContext() {
  if (!audioContext) audioContext = new (window.AudioContext || window.webkitAudioContext)();
  return audioContext;
}

function tone(freq, duration, type = "square", gain = 0.05, delay = 0) {
  if (!soundOn || !window.AudioContext && !window.webkitAudioContext) return;
  const ctx = getAudioContext();
  const osc = ctx.createOscillator();
  const volume = ctx.createGain();
  osc.type = type;
  osc.frequency.value = freq;
  volume.gain.setValueAtTime(0.0001, ctx.currentTime + delay);
  volume.gain.exponentialRampToValueAtTime(gain, ctx.currentTime + delay + 0.015);
  volume.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + delay + duration);
  osc.connect(volume);
  volume.connect(ctx.destination);
  osc.start(ctx.currentTime + delay);
  osc.stop(ctx.currentTime + delay + duration + 0.02);
}

function noise(duration = 0.16, gain = 0.035) {
  if (!soundOn || !window.AudioContext && !window.webkitAudioContext) return;
  const ctx = getAudioContext();
  const buffer = ctx.createBuffer(1, ctx.sampleRate * duration, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1;
  const source = ctx.createBufferSource();
  const volume = ctx.createGain();
  volume.gain.value = gain;
  source.buffer = buffer;
  source.connect(volume);
  volume.connect(ctx.destination);
  source.start();
}

function playToolSound(type) {
  if (type === "electric" || type === "wild4") {
    tone(880, 0.08, "sawtooth", 0.04);
    tone(1320, 0.09, "sawtooth", 0.03, 0.06);
    noise(0.12, 0.025);
    return;
  }
  if (type === "draw2" || type === "draw") {
    tone(120, 0.08, "triangle", 0.06);
    tone(95, 0.12, "triangle", 0.05, 0.07);
    noise(0.08, 0.03);
    return;
  }
  if (type === "reverse") {
    tone(320, 0.08, "square", 0.04);
    tone(440, 0.08, "square", 0.04, 0.08);
    tone(320, 0.08, "square", 0.04, 0.16);
    return;
  }
  if (type === "win") {
    [523, 659, 784, 1046].forEach((freq, index) => tone(freq, 0.16, "triangle", 0.05, index * 0.09));
    return;
  }
  tone(240, 0.06, "square", 0.035);
  noise(0.05, 0.018);
}

function thud() {
  playToolSound("draw2");
  document.body.classList.add("shake");
  window.setTimeout(() => document.body.classList.remove("shake"), 300);
}

function triggerEffects(card) {
  triggerFlyingCard(card);
  if (card.category === "brick" || card.type === "draw2") triggerBricks(9);
  if (card.category === "electric" || card.type === "wild4") {
    triggerSparks(24);
    triggerWeldingArc();
  }
  if (card.category === "concrete") triggerDust(12);
  if (card.category === "plumb") triggerSparks(8);
  if (card.type === "skip") thud();
}

function triggerFlyingCard(card) {
  const category = categories.find((item) => item.id === card.category);
  const flying = document.createElement("span");
  flying.className = "flying-card";
  flying.style.setProperty("--card-color", category?.color || "#252a35");
  flying.style.top = `${38 + Math.random() * 18}%`;
  el.effectLayer.append(flying);
  window.setTimeout(() => flying.remove(), 800);
}

function triggerBricks(count) {
  for (let i = 0; i < count; i += 1) {
    const brick = document.createElement("span");
    brick.className = "falling-brick";
    brick.style.left = `${10 + Math.random() * 80}%`;
    brick.style.animationDelay = `${Math.random() * 0.18}s`;
    el.effectLayer.append(brick);
    window.setTimeout(() => brick.remove(), 1100);
  }
}

function triggerSparks(count) {
  for (let i = 0; i < count; i += 1) {
    const spark = document.createElement("span");
    spark.className = "spark";
    spark.style.left = `${44 + Math.random() * 20}%`;
    spark.style.top = `${32 + Math.random() * 28}%`;
    spark.style.setProperty("--dx", `${-110 + Math.random() * 220}px`);
    spark.style.setProperty("--dy", `${-90 + Math.random() * 150}px`);
    el.effectLayer.append(spark);
    window.setTimeout(() => spark.remove(), 900);
  }
}

function triggerDust(count) {
  for (let i = 0; i < count; i += 1) {
    const puff = document.createElement("span");
    puff.className = "dust-puff";
    puff.style.left = `${34 + Math.random() * 34}%`;
    puff.style.top = `${48 + Math.random() * 24}%`;
    puff.style.setProperty("--dx", `${-80 + Math.random() * 160}px`);
    puff.style.setProperty("--dy", `${-40 + Math.random() * 60}px`);
    el.effectLayer.append(puff);
    window.setTimeout(() => puff.remove(), 950);
  }
}

function triggerWeldingArc() {
  const arc = document.createElement("span");
  arc.className = "welding-arc";
  arc.style.left = `${46 + Math.random() * 8}%`;
  arc.style.top = `${38 + Math.random() * 12}%`;
  el.effectLayer.append(arc);
  window.setTimeout(() => arc.remove(), 650);
}

function win(player) {
  state.gameOver = true;
  setEvent("win", { player: player.name });
  el.gameScreen.classList.add("hidden");
  el.winScreen.classList.remove("hidden");
  el.winnerTitle.textContent = `${player.name} сдал объект!`;
  el.winnerText.textContent = player.bot ? "Бригада ушла пить чай, а вы остались со сметой." : "Каска блестит, прораб улыбается, объект принят.";
  speak("win");
  triggerSparks(36);
  triggerBricks(12);
}

function setEvent(kind, data = {}) {
  state.event = { id: crypto.randomUUID(), kind, data };
}

function consumeRemoteEvent() {
  if (!state?.event || state.event.id === lastEventId) return;
  lastEventId = state.event.id;
  if (state.event.kind === "play" && state.event.data.card) triggerEffects(state.event.data.card);
  if (state.event.kind === "draw") {
    triggerBricks(4);
    triggerDust(8);
  }
  if (state.event.kind === "win") {
    playToolSound("win");
    triggerSparks(30);
  }
}

function broadcastState() {
  if (net.mode !== "host") return;
  send({ type: "state", room: net.room, state });
}

function handleRemoteIntent(intent) {
  if (!state || state.gameOver) return;
  if (intent.action === "play") playCard(intent.playerIndex, intent.cardId, intent.chosenCategory);
  if (intent.action === "draw") drawForCurrent();
}

el.offlineMode.addEventListener("click", () => setMode("offline"));
el.onlineMode.addEventListener("click", () => setMode("client"));
el.createRoom.addEventListener("click", createRoom);
el.joinRoom.addEventListener("click", joinRoom);
el.copyInvite.addEventListener("click", copyInviteLink);
el.startGame.addEventListener("click", startGame);
el.restartGame.addEventListener("click", startGame);
el.playAgain.addEventListener("click", () => {
  el.winScreen.classList.add("hidden");
  el.startScreen.classList.remove("hidden");
});
el.drawCard.addEventListener("click", requestDraw);
el.rulesToggle.addEventListener("click", () => el.rulesDrawer.classList.toggle("hidden"));
el.soundToggle.addEventListener("click", () => {
  soundOn = !soundOn;
  el.soundToggle.textContent = soundOn ? "♪" : "×";
});

const initialRoom = new URLSearchParams(location.search).get("room");
if (initialRoom) {
  setMode("client");
  el.roomCode.value = normalizeRoom(initialRoom);
  setOnlineStatus("Введите имя и нажмите «Войти», чтобы залететь в комнату.");
  updateInviteLink(el.roomCode.value);
}
