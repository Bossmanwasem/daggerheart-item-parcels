const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

function setup() {
  const parcel = {
    name: "Chest", locked: true, lockDifficulty: 12,
    unlockedBy: [], lockFailures: {}, items: [{ name: "Loot" }], currency: { coins: 3 }
  };
  const chest = {
    id: "chest",
    getFlag: () => parcel,
    update: async changes => Object.assign(parcel, changes["flags.daggerheart-item-parcels.parcel"])
  };
  const character = {
    id: "character", type: "character", system: { resources: { stress: { value: 0, max: 6 } } },
    testUserPermission: () => true
  };
  const player = { id: "player", isGM: false };
  const otherPlayer = { id: "other", isGM: false };
  const messages = [];
  const settings = { enablePlayerView: true, enableLockedParcels: true };
  const context = vm.createContext({
    Hooks: { on() {}, once() {} },
    CONST: { DOCUMENT_OWNERSHIP_LEVELS: { OWNER: 3 } },
    foundry: { utils: { deepClone: value => JSON.parse(JSON.stringify(value)) } },
    game: {
      settings: { get: (module, key) => settings[key] },
      actors: { get: id => ({ chest, character })[id] },
      users: { get: id => [player, otherPlayer].find(user => user.id === id), filter: () => [] },
      socket: { emit() {} }
    },
    ChatMessage: {
      getSpeaker: () => ({}),
      create: async data => { messages.push(data.flags["daggerheart-item-parcels"].parcelClaimResult); }
    },
    console
  });
  vm.runInContext(fs.readFileSync("scripts/parcel.js", "utf8"), context);
  const request = async (action, extra = {}, userId = "player") => {
    await context.handleParcelClaimRequest({ actorId: "chest", requestId: "request", action, ...extra }, userId);
    return messages.pop();
  };
  return { parcel, settings, request };
}

test("a successful roll unlocks the saved chest for every player", async () => {
  const { parcel, request } = setup();
  const before = await request("open-view");
  assert.equal(before.parcel.locked, true);
  assert.equal(before.parcel.items, undefined);
  const roll = await request("resolve-lock", { targetId: "character", passed: true });
  assert.equal(roll.ok, true);
  const after = await request("open-view");
  assert.equal(after.parcel.locked, false);
  assert.equal(after.parcel.items[0].name, "Loot");
  assert.equal(parcel.locked, false);
  const otherView = await request("open-view", {}, "other");
  assert.equal(otherView.parcel.locked, false);
  assert.equal(otherView.parcel.items[0].name, "Loot");
});

test("legacy per-player unlocks are shared", async () => {
  const { parcel, request } = setup();
  parcel.unlockedBy = ["player"];
  const result = await request("open-view", {}, "other");
  assert.equal(result.parcel.locked, false);
  assert.equal(result.parcel.items[0].name, "Loot");
});

test("a GM-unlocked chest opens without a roll", async () => {
  const { parcel, request } = setup();
  parcel.locked = false;
  const result = await request("open-view");
  assert.equal(result.parcel.locked, false);
  assert.equal(result.parcel.items[0].name, "Loot");
});

test("disabled lock setting opens even a saved locked chest", async () => {
  const { settings, request } = setup();
  settings.enableLockedParcels = false;
  const result = await request("open-view");
  assert.equal(result.parcel.locked, false);
  assert.equal(result.parcel.items[0].name, "Loot");
});

test("failed rolls keep contents hidden", async () => {
  const { request } = setup();
  await request("resolve-lock", { targetId: "character", passed: false });
  const result = await request("open-view");
  assert.equal(result.parcel.locked, true);
  assert.equal(result.parcel.items, undefined);
});
