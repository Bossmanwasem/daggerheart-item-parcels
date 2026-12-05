const MODULE_ID = "daggerheart-item-parcels";
const DEFAULT_CHEST_IMAGE = "icons/containers/chest/chest-reinforced-steel-brown.webp";
const INVENTORY_TYPES = new Set(["weapon", "armor", "consumable", "loot"]);
const CURRENCY_KEYS = ["coins", "handfuls", "bags", "chests"];

function escapeHtml(value) {
  return foundry.utils.escapeHTML(String(value ?? ""));
}

function getEligibleActors() {
  return game.actors.contents.filter(actor =>
    ["character", "party"].includes(actor.type) &&
    actor.metadata?.hasInventory &&
    actor.system?.gold &&
    actor.isOwner
  ).sort((a, b) => {
    const aType = a.type === "party" ? 0 : 1;
    const bType = b.type === "party" ? 0 : 1;
    return aType - bType || a.name.localeCompare(b.name);
  });
}

function getDefaultTarget(actors) {
  const selected = canvas?.tokens?.controlled?.[0]?.actor;
  if (selected && actors.some(actor => actor.id === selected.id)) return selected;
  const assigned = game.user.character;
  if (assigned && actors.some(actor => actor.id === assigned.id)) return assigned;
  return actors.find(actor => actor.type === "party") ?? actors[0] ?? null;
}

function getCurrencies() {
  const configured = game.system.settings.homebrew.currency;
  return CURRENCY_KEYS.map(key => {
    const data = configured[key];
    return {
      key,
      enabled: Boolean(data?.enabled),
      label: game.i18n.localize(data?.label ?? ("DAGGERHEART.SETTINGS.Homebrew.currency." + key + "Name")),
      icon: data?.icon ?? "fa-solid fa-coins"
    };
  }).filter(currency => currency.enabled);
}

function notifyError(message) {
  ui.notifications.error(message);
}

function readForm(root, parcel) {
  const result = {
    name: root.querySelector('[name="parcel-name"]')?.value.trim() || "Item Parcel",
    image: root.querySelector('[name="parcel-image"]')?.value.trim() || DEFAULT_CHEST_IMAGE,
    items: parcel.items.map((item, index) => {
      const copy = foundry.utils.deepClone(item);
      const quantity = Number(root.querySelector('[name="item-quantity-' + index + '"]')?.value);
      if (Number.isFinite(quantity) && quantity > 0 && copy.system?.quantity !== undefined) {
        copy.system.quantity = Math.floor(quantity);
      }
      return copy;
    }),
    currency: {},
    claimed: Boolean(parcel.claimed)
  };
  for (const key of CURRENCY_KEYS) {
    const input = root.querySelector('[name="currency-' + key + '"]');
    result.currency[key] = Math.max(0, Math.floor(Number(input?.value) || 0));
  }
  return result;
}

function renderItems(root, parcel) {
  const list = root.querySelector(".dip-items");
  if (!list) return;
  if (!parcel.items.length) {
    list.innerHTML = '<p class="dip-empty">No items added yet.</p>';
    return;
  }
  list.innerHTML = parcel.items.map((item, index) => {
    const quantity = item.system?.quantity ?? 1;
    const quantityField = item.system?.quantity !== undefined
      ? '<label class="dip-quantity">Qty <input type="number" min="1" step="1" name="item-quantity-' + index + '" value="' + escapeHtml(quantity) + '"></label>'
      : "";
    return '<div class="dip-item" data-index="' + index + '">' +
      '<img src="' + escapeHtml(item.img || "icons/svg/item-bag.svg") + '" alt="">' +
      '<span class="dip-item-name">' + escapeHtml(item.name) + '<small>' + escapeHtml(item.type) + '</small></span>' +
      quantityField +
      '<button type="button" class="dip-remove" data-remove="' + index + '" title="Remove item" aria-label="Remove item"><i class="fa-solid fa-trash"></i></button>' +
      '</div>';
  }).join("");
}

function readDropItem(event) {
  const parser = foundry.applications.ux.TextEditor.implementation.getDragEventData;
  const data = parser(event);
  if (!data?.uuid) throw new Error("Drop an item from the Foundry sidebar or a compendium.");
  return fromUuid(data.uuid);
}

function wireDrop(root, parcel) {
  const dropZone = root.querySelector(".dip-drop-zone");
  if (!dropZone) return;
  dropZone.addEventListener("dragover", event => {
    event.preventDefault();
    dropZone.classList.add("is-over");
  });
  dropZone.addEventListener("dragleave", () => dropZone.classList.remove("is-over"));
  dropZone.addEventListener("drop", async event => {
    event.preventDefault();
    dropZone.classList.remove("is-over");
    try {
      const item = await readDropItem(event);
      if (!item || item.documentName !== "Item") throw new Error("That drop is not an item.");
      if (!INVENTORY_TYPES.has(item.type)) {
        throw new Error("Only Daggerheart inventory items can be placed in a parcel (weapon, armor, consumable, or loot).");
      }
      const data = item.toObject();
      delete data._id;
      delete data.folder;
      parcel.items.push(data);
      renderItems(root, parcel);
    } catch (error) {
      notifyError(error.message || "Could not add that item.");
    }
  });
  root.addEventListener("click", event => {
    const remove = event.target.closest("[data-remove]");
    if (!remove) return;
    parcel.items.splice(Number(remove.dataset.remove), 1);
    renderItems(root, parcel);
  });
}

function buildContent(parcel, actors, defaultTarget) {
  const targetId = defaultTarget?.id ?? "";
  const targets = actors.length
    ? actors.map(actor => '<option value="' + escapeHtml(actor.id) + '"' + (actor.id === targetId ? " selected" : "") + '>' +
      escapeHtml(actor.name) + (actor.type === "party" ? " (Party)" : "") + '</option>').join("")
    : '<option value="">No character or party sheet found</option>';
  const currencyRows = getCurrencies().map(currency =>
    '<label class="dip-currency"><span><i class="' + escapeHtml(currency.icon) + '"></i> ' + escapeHtml(currency.label) +
    '</span><input type="number" name="currency-' + currency.key + '" min="0" step="1" value="' +
    Math.max(0, Math.floor(Number(parcel.currency?.[currency.key]) || 0)) + '"></label>'
  ).join("");
  const claimedNotice = parcel.claimed
    ? '<p class="dip-claimed"><i class="fa-solid fa-check"></i> This parcel has already been opened.</p>'
    : "";
  return '<form class="dip-form">' +
    '<label class="dip-field">Parcel name<input name="parcel-name" type="text" value="' + escapeHtml(parcel.name) + '" required></label>' +
    '<label class="dip-field">Chest image path<input name="parcel-image" type="text" value="' + escapeHtml(parcel.image || DEFAULT_CHEST_IMAGE) + '"></label>' +
    '<label class="dip-field">Give contents to<select name="target-actor">' + targets + '</select></label>' +
    '<section class="dip-section"><h3>Items</h3><div class="dip-drop-zone"><i class="fa-solid fa-box-open"></i><span>Drop Daggerheart items here</span><small>Weapons, armor, consumables, and loot</small></div><div class="dip-items"></div></section>' +
    '<section class="dip-section"><h3>Currency</h3><div class="dip-currencies">' +
    (currencyRows || '<p class="dip-empty">Currency types are disabled in Daggerheart settings.</p>') +
    '</div></section>' + claimedNotice +
    '<p class="dip-help">This chest token is backed by a GM-owned NPC record and opens when you click it.</p>' +
    '</form>';
}

function makeButton(action, label, icon, callback, defaultButton = false) {
  return { action, label, icon, default: defaultButton, callback };
}

async function openParcelEditor({ actor = null, parcel: initialParcel = null } = {}) {
  if (!game.user.isGM) return notifyError("Only the GM can manage item parcels.");
  const actors = getEligibleActors();
  const defaultTarget = getDefaultTarget(actors);
  const parcel = foundry.utils.deepClone(initialParcel ?? {
    name: "New Item Parcel",
    image: DEFAULT_CHEST_IMAGE,
    items: [],
    currency: {},
    claimed: false
  });
  parcel.items ??= [];
  parcel.currency ??= {};
  const existing = Boolean(actor);
  const buttons = [];

  if (existing) {
    buttons.push(makeButton("save", "Save Changes", "fa-solid fa-floppy-disk", async (event, button, dialog) => {
      const next = readForm(dialog.element, parcel);
      await actor.update({ ["flags." + MODULE_ID + ".parcel"]: next, name: next.name, img: next.image });
      ui.notifications.info("Parcel saved.");
      return next;
    }));
    buttons.push(makeButton("grant", parcel.claimed ? "Already Opened" : "Give Contents", "fa-solid fa-gift", async (event, button, dialog) => {
      if (parcel.claimed) return;
      const next = readForm(dialog.element, parcel);
      const targetId = dialog.element.querySelector('[name="target-actor"]')?.value;
      const target = game.actors.get(targetId);
      if (!target || !actors.some(candidate => candidate.id === target.id)) {
        notifyError("Choose a character or party sheet first.");
        return false;
      }
      try {
        await grantContents(target, next);
        next.claimed = true;
        await actor.update({ name: next.name, img: next.image, ["flags." + MODULE_ID + ".parcel"]: next });
        ui.notifications.info("Contents added to " + target.name + ".");
        await dialog.close();
        return next;
      } catch (error) {
        console.error(MODULE_ID, error);
        notifyError("Could not give the parcel contents: " + (error.message || error));
        return false;
      }
    }, true));
  } else {
    buttons.push(makeButton("place", "Create Chest on Map", "fa-solid fa-box-open", async (event, button, dialog) => {
      const next = readForm(dialog.element, parcel);
      try {
        await createMapParcel(next);
        await dialog.close();
        return next;
      } catch (error) {
        console.error(MODULE_ID, error);
        notifyError("Could not create the parcel: " + (error.message || error));
        return false;
      }
    }, true));
  }

  buttons.push({ action: "cancel", label: "Close", icon: "fa-solid fa-xmark", callback: () => undefined });
  const app = new foundry.applications.api.DialogV2({
    window: { title: existing ? "Open Item Parcel: " + parcel.name : "Create Item Parcel", resizable: true },
    position: { width: 520 },
    content: buildContent(parcel, actors, defaultTarget),
    buttons
  });
  await app.render({ force: true });
  renderItems(app.element, parcel);
  wireDrop(app.element, parcel);
  return app;
}

async function grantContents(target, parcel) {
  if (parcel.items.length) {
    const itemData = parcel.items.map(item => {
      const copy = foundry.utils.deepClone(item);
      delete copy._id;
      delete copy.folder;
      delete copy.sort;
      return copy;
    });
    await target.createEmbeddedDocuments("Item", itemData);
  }
  const currencyUpdate = {};
  for (const key of CURRENCY_KEYS) {
    const amount = Math.max(0, Math.floor(Number(parcel.currency?.[key]) || 0));
    if (amount > 0 && target.system.gold?.[key] !== undefined) {
      currencyUpdate["system.gold." + key] = Number(target.system.gold[key] || 0) + amount;
    }
  }
  if (Object.keys(currencyUpdate).length) await target.update(currencyUpdate);
}

async function getParcelFolder() {
  let folder = game.folders.find(candidate => candidate.type === "Actor" && candidate.name === "Item Parcels");
  if (!folder) folder = await Folder.create({ name: "Item Parcels", type: "Actor" });
  return folder;
}

async function createMapParcel(parcel) {
  if (!canvas?.scene) throw new Error("Open a scene before creating a parcel.");
  if (!parcel.items.length && !Object.values(parcel.currency).some(amount => Number(amount) > 0)) {
    throw new Error("Add at least one item or some currency first.");
  }
  const folder = await getParcelFolder();
  const actor = await Actor.create({
    name: parcel.name,
    type: "npc",
    img: parcel.image || DEFAULT_CHEST_IMAGE,
    folder: folder.id,
    ownership: { default: CONST.DOCUMENT_OWNERSHIP_LEVELS.NONE },
    prototypeToken: {
      name: parcel.name,
      texture: { src: parcel.image || DEFAULT_CHEST_IMAGE },
      width: 1,
      height: 1,
      disposition: CONST.TOKEN_DISPOSITIONS.NEUTRAL,
      actorLink: false
    },
    flags: { [MODULE_ID]: { parcel: { ...parcel, claimed: false } } }
  });
  const grid = canvas.scene.grid?.size || 100;
  const x = Math.round((canvas.scene.width / 2) / grid) * grid;
  const y = Math.round((canvas.scene.height / 2) / grid) * grid;
  await canvas.scene.createEmbeddedDocuments("Token", [{
    actorId: actor.id,
    actorLink: false,
    name: parcel.name,
    x,
    y,
    width: 1,
    height: 1,
    hidden: false,
    texture: { src: parcel.image || DEFAULT_CHEST_IMAGE },
    disposition: CONST.TOKEN_DISPOSITIONS.NEUTRAL
  }]);
  ui.notifications.info("Created " + parcel.name + " at the center of the current scene.");
}

Hooks.on("getSceneControlButtons", controls => {
  if (!game.user.isGM || !controls.tokens?.tools) return;
  controls.tokens.tools.itemParcelManager = {
    name: "itemParcelManager",
    title: "Create Item Parcel",
    icon: "fa-solid fa-box-open",
    order: Object.keys(controls.tokens.tools).length,
    button: true,
    visible: true,
    onChange: () => openParcelEditor()
  };
});

Hooks.on("controlToken", (token, controlled) => {
  if (!controlled || !game.user.isGM) return;
  const actor = token.actor;
  const parcel = actor?.getFlag(MODULE_ID, "parcel");
  if (parcel) openParcelEditor({ actor, parcel });
});

Hooks.once("ready", () => {
  game.daggerheartItemParcels = {
    open: () => openParcelEditor(),
    openToken: token => {
      const actor = token?.actor ?? token;
      const parcel = actor?.getFlag?.(MODULE_ID, "parcel");
      if (parcel) return openParcelEditor({ actor, parcel });
      return notifyError("That token is not an item parcel.");
    }
  };
});
