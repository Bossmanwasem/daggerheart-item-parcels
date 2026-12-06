const MODULE_ID = "daggerheart-item-parcels";
const PLAYER_VIEW_SETTING = "enablePlayerView";
const DEFAULT_CHEST_IMAGE = "icons/containers/chest/chest-reinforced-steel-brown.webp";
const SOCKET_NAME = "module." + MODULE_ID;
const INVENTORY_TYPES = new Set(["weapon", "armor", "consumable", "loot"]);
const CURRENCY_KEYS = ["coins", "handfuls", "bags", "chests"];
const pendingParcelRequests = new Map();
const processingParcelClaims = new Set();
const activePlayerParcelViews = new Map();

function isPlayerViewEnabled() {
  return game.settings.get(MODULE_ID, PLAYER_VIEW_SETTING) !== false;
}

function closeActivePlayerParcelViews() {
  const apps = [...activePlayerParcelViews.values()].flatMap(views =>
    [...views].map(view => view.app));
  activePlayerParcelViews.clear();
  for (const app of apps) {
    Promise.resolve(app.close()).catch(error => console.warn(MODULE_ID, error));
  }
}

function escapeHtml(value) {
  return foundry.utils.escapeHTML(String(value ?? ""));
}

function getEligibleActors() {
  return game.actors.contents.filter(actor =>
    ["character", "party"].includes(actor.type) &&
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
    itemIds: [...(parcel.itemIds ?? [])],
    claimedItems: [...(parcel.claimedItems ?? [])],
    claimedCurrency: { ...(parcel.claimedCurrency ?? {}) },
    currency: {},
    claimed: Boolean(parcel.claimed)
  };
  for (const key of CURRENCY_KEYS) {
    const input = root.querySelector('[name="currency-' + key + '"]');
    result.currency[key] = Math.max(0, Math.floor(Number(input?.value) || 0));
  }
  return result;
}

function ensureParcelItemIds(parcel) {
  parcel.itemIds ??= [];
  parcel.items.forEach((item, index) => {
    if (!parcel.itemIds[index]) parcel.itemIds[index] = "legacy-" + index;
  });
  parcel.itemIds.length = parcel.items.length;
  parcel.claimedItems ??= [];
  parcel.claimedCurrency ??= {};
  return parcel;
}

function mergeCurrentClaimState(actor, parcel) {
  ensureParcelItemIds(parcel);
  const current = actor.getFlag(MODULE_ID, "parcel");
  const currentClaims = current?.claimedItems ?? [];
  parcel.claimedItems = [...new Set([...parcel.claimedItems, ...currentClaims])];
  for (const key of CURRENCY_KEYS) {
    parcel.claimedCurrency[key] = Math.max(
      Number(parcel.claimedCurrency[key]) || 0,
      Number(current?.claimedCurrency?.[key]) || 0
    );
  }
  return parcel;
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
      parcel.itemIds ??= [];
      parcel.itemIds.push(foundry.utils.randomID());
      renderItems(root, parcel);
    } catch (error) {
      notifyError(error.message || "Could not add that item.");
    }
  });
  root.addEventListener("click", event => {
    const remove = event.target.closest("[data-remove]");
    if (!remove) return;
    const index = Number(remove.dataset.remove);
    parcel.items.splice(index, 1);
    parcel.itemIds?.splice(index, 1);
    renderItems(root, parcel);
  });
}

function wireImagePicker(root) {
  root.addEventListener("click", event => {
    const button = event.target.closest("[data-pick-image]");
    if (!button) return;
    const input = root.querySelector('[name="parcel-image"]');
    if (!input) return;

    new FilePicker({
      type: "image",
      current: input.value || DEFAULT_CHEST_IMAGE,
      callback: path => { input.value = path; }
    }).render(true);
  });
}

function getPlayerCharacter() {
  const canReceive = actor => actor?.type === "character" && actor.isOwner &&
    actor.metadata?.hasInventory && actor.system?.gold;
  if (canReceive(game.user.character)) return game.user.character;
  return game.actors.contents.find(canReceive) ?? null;
}

function getPartyActor() {
  return game.actors.contents.find(actor => actor.type === "party" && actor.system?.gold) ?? null;
}

function getPlayerCharacters() {
  return game.actors.contents.filter(actor => actor.type === "character" &&
    actor.metadata?.hasInventory && actor.system?.gold &&
    game.users.contents.some(user => !user.isGM &&
      actor.testUserPermission?.(user, CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER)));
}

function buildCurrencyUpdate(actor, amounts) {
  const update = { _id: actor.id };
  for (const key of CURRENCY_KEYS) {
    const amount = Math.max(0, Math.floor(Number(amounts?.[key]) || 0));
    if (!amount) continue;
    if (actor.system.gold?.[key] === undefined) {
      throw new Error("The " + key + " currency type is not available on " + actor.name + ".");
    }
    update["system.gold." + key] = Number(actor.system.gold[key] || 0) + amount;
  }
  return Object.keys(update).length > 1 ? update : null;
}

async function grantCurrency(target, amounts) {
  const update = buildCurrencyUpdate(target, amounts);
  if (update) {
    delete update._id;
    await target.update(update);
  }
}

function getCurrencyLabel(key) {
  return getCurrencies().find(currency => currency.key === key)?.label ??
    game.i18n.localize("DAGGERHEART.SETTINGS.Homebrew.currency." + key + "Name");
}

function getAvailableCurrency(parcel, key) {
  if (parcel.claimed) return 0;
  return Math.max(0, Math.floor(Number(parcel.currency?.[key]) || 0) -
    Math.floor(Number(parcel.claimedCurrency?.[key]) || 0));
}

function renderPlayerItems(root, parcel, character, party) {
  ensureParcelItemIds(parcel);
  const list = root.querySelector(".dip-player-items");
  if (!list) return;
  if (!parcel.items.length) {
    list.innerHTML = '<p class="dip-empty">This parcel has no items.</p>';
  } else {
    list.innerHTML = parcel.items.map((item, index) => {
      const claimed = parcel.claimed || parcel.claimedItems.includes(parcel.itemIds[index]);
      const quantity = item.system?.quantity > 1 ? " x " + escapeHtml(item.system.quantity) : "";
      return '<div class="dip-player-item"><img src="' + escapeHtml(item.img || "icons/svg/item-bag.svg") + '" alt="">' +
        '<span class="dip-item-name">' + escapeHtml(item.name) + quantity + '<small>' + escapeHtml(item.type) + '</small></span>' +
        '<button type="button" class="dip-player-claim" data-claim-item="' + index + '"' +
        (claimed || !character ? " disabled" : "") + '>' + (claimed ? "Claimed" : "Claim") + '</button></div>';
    }).join("");
  }
  const partyButton = root.querySelector("[data-claim-party]");
  if (partyButton) {
    const allClaimed = parcel.claimed || parcel.items.every((item, index) =>
      parcel.claimedItems.includes(parcel.itemIds[index]));
    partyButton.hidden = !party;
    partyButton.disabled = allClaimed || !parcel.items.length;
    partyButton.textContent = allClaimed ? "All Items Claimed" : "Claim Remaining Items to Party";
  }
  const currencyButton = root.querySelector("[data-claim-currency]");
  if (currencyButton) {
    currencyButton.disabled = !character || !CURRENCY_KEYS.some(key => getAvailableCurrency(parcel, key) > 0);
  }
  const splitButton = root.querySelector("[data-split-currency]");
  if (splitButton) {
    const hasCurrency = CURRENCY_KEYS.some(key => getAvailableCurrency(parcel, key) > 0);
    splitButton.hidden = !party;
    splitButton.disabled = !hasCurrency || !getPlayerCharacters().length;
  }
  const currencyList = root.querySelector(".dip-player-currencies");
  if (currencyList) {
    const available = CURRENCY_KEYS.map(key => ({ key, amount: getAvailableCurrency(parcel, key) }))
      .filter(currency => currency.amount > 0);
    currencyList.innerHTML = available.length
      ? available.map(currency => '<div class="dip-player-currency"><span>' + escapeHtml(getCurrencyLabel(currency.key)) +
        '</span><strong>' + currency.amount + '</strong></div>').join("")
      : '<p class="dip-empty">No currency remains in this parcel.</p>';
  }
}

function requestParcelAction(request) {
  const requestId = foundry.utils.randomID();
  return new Promise(resolve => {
    const timeout = setTimeout(() => {
      pendingParcelRequests.delete(requestId);
      resolve({ ok: false, error: "The GM did not respond. Try again in a moment." });
    }, 20000);
    pendingParcelRequests.set(requestId, result => {
      clearTimeout(timeout);
      resolve(result);
    });
    ChatMessage.create({
      speaker: ChatMessage.getSpeaker(),
      content: "Parcel claim request",
      whisper: game.users.filter(user => user.isGM).map(user => user.id),
      flags: { [MODULE_ID]: { parcelClaimRequest: { ...request, requestId } } }
    }).catch(error => {
      const finish = pendingParcelRequests.get(requestId);
      pendingParcelRequests.delete(requestId);
      finish?.({ ok: false, error: error.message || "Could not send the claim request." });
    });
  });
}

async function openCurrencyClaimDialog(actor, view) {
  const rows = CURRENCY_KEYS.map(key => {
    const amount = getAvailableCurrency(view.parcel, key);
    if (!amount) return "";
    return '<label class="dip-currency"><span>' + escapeHtml(getCurrencyLabel(key)) +
      ' (available: ' + amount + ')</span><input type="number" name="currency-' + key + '" min="0" max="' + amount +
      '" step="1" value="0"></label>';
  }).join("");
  const dialog = new foundry.applications.api.DialogV2({
    window: { title: "Claim Parcel Currency", resizable: true },
    position: { width: 420 },
    content: '<form class="dip-currency-claim-form"><p>Choose how much of each available currency to claim.</p>' + rows + '</form>',
    buttons: [
      makeButton("claim", "Claim Selected Currency", "fa-solid fa-coins", async (event, button, app) => {
        const amounts = {};
        for (const key of CURRENCY_KEYS) {
          const value = Number(app.element.querySelector('[name="currency-' + key + '"]')?.value) || 0;
          amounts[key] = Math.max(0, Math.floor(value));
        }
        if (!Object.values(amounts).some(amount => amount > 0)) {
          ui.notifications.warn("Choose at least one currency to claim.");
          return false;
        }
        const result = await requestParcelAction({
          actorId: actor.id,
          action: "claim-currency",
          targetId: view.character.id,
          amounts
        });
        if (!result.ok) {
          if (result.parcel) {
            Object.assign(view.parcel, result.parcel);
            renderPlayerItems(view.root, view.parcel, view.character, view.party);
          }
          ui.notifications.warn(result.error || "Could not claim that currency.");
          return false;
        }
        ui.notifications.info(result.message);
        return result;
      }, true),
      { action: "cancel", label: "Cancel", icon: "fa-solid fa-xmark", callback: () => undefined }
    ]
  });
  await dialog.render({ force: true });
  return dialog;
}

async function openPlayerParcel({ actor, parcel: initialParcel }) {
  if (!isPlayerViewEnabled()) {
    notifyError("Player parcel views are disabled by the GM.");
    return null;
  }
  const authorization = await requestParcelAction({ actorId: actor.id, action: "open-view" });
  if (!authorization.ok || !initialParcel) {
    notifyError(authorization.error || "The GM could not authorize opening this parcel.");
    return null;
  }
  const parcel = ensureParcelItemIds(foundry.utils.deepClone(initialParcel));
  const character = getPlayerCharacter();
  const party = getPartyActor();
  const content = '<div class="dip-player-view"><p class="dip-player-recipient">' +
    (character ? 'Claimed items go to <strong>' + escapeHtml(character.name) + '</strong>.' :
      'You do not have an owned character sheet with a Daggerheart inventory.') + '</p>' +
    (parcel.claimed ? '<p class="dip-claimed">This parcel has already been opened.</p>' : "") +
    '<section class="dip-player-section"><h3>Items</h3><div class="dip-player-items"></div>' +
    '<button type="button" class="dip-party-claim" data-claim-party>Claim Remaining Items to Party</button></section>' +
    '<section class="dip-player-section"><h3>Currency</h3><div class="dip-player-currencies"></div>' +
    '<div class="dip-player-currency-actions"><button type="button" data-claim-currency>Claim Currency</button>' +
    '<button type="button" data-split-currency>Split Currency Evenly</button></div></section></div>';
  const app = new foundry.applications.api.DialogV2({
    window: { title: parcel.name, resizable: true },
    position: { width: 520 },
    content,
    buttons: [{ action: "close", label: "Close", icon: "fa-solid fa-xmark", callback: () => undefined }]
  });
  await app.render({ force: true });
  if (!isPlayerViewEnabled()) {
    await app.close();
    return null;
  }
  const view = { app, root: app.element, parcel, character, party };
  const views = activePlayerParcelViews.get(actor.id) ?? new Set();
  views.add(view);
  activePlayerParcelViews.set(actor.id, views);
  renderPlayerItems(view.root, view.parcel, view.character, view.party);
  app.element.addEventListener("click", async event => {
    if (!isPlayerViewEnabled()) {
      await app.close();
      return;
    }
    const itemButton = event.target.closest("[data-claim-item]");
    const partyButton = event.target.closest("[data-claim-party]");
    const currencyButton = event.target.closest("[data-claim-currency]");
    const splitButton = event.target.closest("[data-split-currency]");
    if (!itemButton && !partyButton && !currencyButton && !splitButton) return;
    if (currencyButton) {
      if (!currencyButton.disabled) await openCurrencyClaimDialog(actor, view);
      return;
    }
    const button = itemButton || partyButton || splitButton;
    if (button.disabled) return;
    button.disabled = true;
    const result = itemButton
      ? await requestParcelAction({
        actorId: actor.id,
        itemId: view.parcel.itemIds[Number(itemButton.dataset.claimItem)],
        targetId: character?.id
      })
      : splitButton
        ? await requestParcelAction({ actorId: actor.id, action: "split-currency", targetId: party?.id })
        : await requestParcelAction({ actorId: actor.id, targetId: party?.id });
    if (!result.ok) {
      ui.notifications.warn(result.error || "Could not claim that item.");
      button.disabled = false;
      return;
    }
    Object.assign(view.parcel, result.parcel);
    renderPlayerItems(view.root, view.parcel, character, party);
    ui.notifications.info(result.message);
  });
  return app;
}

async function handleParcelClaimRequest(request, sender) {
  const authenticatedUserId = typeof sender === "string" ? sender :
    (sender?.userId ?? sender?.user?.id ?? sender?.id);
  const respond = (ok, error, parcel, message) => game.socket.emit(SOCKET_NAME, {
    type: "parcel-claim-result",
    requestId: request.requestId,
    userId: authenticatedUserId,
    actorId: request.actorId,
    ok,
    error,
    parcel,
    message
  });
  const lockKey = request.actorId;
  if (processingParcelClaims.has(lockKey)) {
    return respond(false, "A claim is already being processed for this parcel. Try again.");
  }
  processingParcelClaims.add(lockKey);
  let parcel;
  try {
    const user = game.users.get(authenticatedUserId);
    if (!authenticatedUserId) throw new Error("Foundry could not verify who sent the claim request.");
    const actor = game.actors.get(request.actorId);
    parcel = actor?.getFlag(MODULE_ID, "parcel");
    if (!user || user.isGM || !actor || !parcel) throw new Error("That parcel is no longer available.");
    ensureParcelItemIds(parcel);
    if (!isPlayerViewEnabled()) throw new Error("Player parcel views are disabled by the GM.");
    if (request.action === "open-view") {
      respond(true, null, null, "Parcel view authorized.");
      return;
    }
    if (parcel.claimed) throw new Error("This parcel has already been opened.");

    if (request.action === "claim-currency") {
      const target = game.actors.get(request.targetId);
      const ownsTarget = target?.testUserPermission?.(user, CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER);
      if (target?.type !== "character" || !target.metadata?.hasInventory || !target.system?.gold || !ownsTarget) {
        throw new Error("Choose a character sheet you own.");
      }
      const amounts = {};
      for (const key of CURRENCY_KEYS) {
        const rawAmount = Number(request.amounts?.[key]) || 0;
        const available = getAvailableCurrency(parcel, key);
        if (!Number.isInteger(rawAmount) || rawAmount < 0 || rawAmount > available) {
          throw new Error("Only " + available + " " + getCurrencyLabel(key) + " remain available in this parcel.");
        }
        amounts[key] = rawAmount;
      }
      if (!Object.values(amounts).some(amount => amount > 0)) throw new Error("Choose some currency to claim.");
      const previousCurrency = { ...parcel.claimedCurrency };
      for (const key of CURRENCY_KEYS) parcel.claimedCurrency[key] =
        (Number(parcel.claimedCurrency[key]) || 0) + amounts[key];
      await actor.update({ ["flags." + MODULE_ID + ".parcel"]: parcel });
      try {
        await grantCurrency(target, amounts);
      } catch (error) {
        parcel.claimedCurrency = previousCurrency;
        await actor.update({ ["flags." + MODULE_ID + ".parcel"]: parcel });
        throw error;
      }
      respond(true, null, parcel, "Currency added to " + target.name + ".");
      return;
    }

    if (request.action === "split-currency") {
      const party = game.actors.get(request.targetId);
      if (party?.type !== "party" || !party.system?.gold) {
        throw new Error("The party sheet is no longer available.");
      }
      const characters = getPlayerCharacters();
      if (!characters.length) throw new Error("No player-owned character sheets are available to split currency among.");
      const available = Object.fromEntries(CURRENCY_KEYS.map(key => [key, getAvailableCurrency(parcel, key)]));
      if (!Object.values(available).some(amount => amount > 0)) throw new Error("No currency remains in this parcel.");
      const shares = characters.map(() => ({}));
      const partyRemainder = {};
      for (const key of CURRENCY_KEYS) {
        const amount = available[key];
        const share = Math.floor(amount / characters.length);
        partyRemainder[key] = amount % characters.length;
        for (const amounts of shares) amounts[key] = share;
      }
      const updates = characters.map((character, index) => buildCurrencyUpdate(character, shares[index])).filter(Boolean);
      const partyUpdate = buildCurrencyUpdate(party, partyRemainder);
      if (partyUpdate) updates.push(partyUpdate);
      const previousCurrency = { ...parcel.claimedCurrency };
      for (const key of CURRENCY_KEYS) parcel.claimedCurrency[key] =
        (Number(parcel.claimedCurrency[key]) || 0) + available[key];
      await actor.update({ ["flags." + MODULE_ID + ".parcel"]: parcel });
      try {
        if (updates.length) await Actor.updateDocuments(updates);
      } catch (error) {
        parcel.claimedCurrency = previousCurrency;
        await actor.update({ ["flags." + MODULE_ID + ".parcel"]: parcel });
        throw error;
      }
      respond(true, null, parcel,
        "Currency split among " + characters.length + " characters; remainders added to " + party.name + ".");
      return;
    }

    let target;
    let itemIndexes;
    if (request.targetId && request.itemId) {
      target = game.actors.get(request.targetId);
      const ownsTarget = target?.testUserPermission?.(user, CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER);
      if (target?.type !== "character" || !target.metadata?.hasInventory || !target.system?.gold || !ownsTarget) {
        throw new Error("Choose a character sheet you own.");
      }
      const index = parcel.itemIds.indexOf(request.itemId);
      if (index < 0) throw new Error("That item is no longer in the parcel.");
      if (parcel.claimedItems.includes(request.itemId)) throw new Error("That item has already been claimed.");
      itemIndexes = [index];
    } else {
      target = game.actors.get(request.targetId);
      if (target?.type !== "party" || !target.metadata?.hasInventory || !target.system?.gold) {
        throw new Error("The party sheet is no longer available.");
      }
      itemIndexes = parcel.items.map((item, index) => index)
        .filter(index => !parcel.claimedItems.includes(parcel.itemIds[index]));
      if (!itemIndexes.length) throw new Error("There are no unclaimed items left in this parcel.");
    }

    const itemIds = itemIndexes.map(index => parcel.itemIds[index]);
    const previousClaims = [...parcel.claimedItems];
    parcel.claimedItems = [...new Set([...parcel.claimedItems, ...itemIds])];
    await actor.update({ ["flags." + MODULE_ID + ".parcel"]: parcel });
    try {
      const itemData = itemIndexes.map(index => {
        const copy = foundry.utils.deepClone(parcel.items[index]);
        delete copy._id;
        delete copy.folder;
        delete copy.sort;
        return copy;
      });
      await target.createEmbeddedDocuments("Item", itemData);
    } catch (error) {
      parcel.claimedItems = previousClaims;
      await actor.update({ ["flags." + MODULE_ID + ".parcel"]: parcel });
      throw error;
    }
    respond(true, null, parcel, itemIndexes.length === 1
      ? "Item added to " + target.name + "."
      : itemIndexes.length + " items added to " + target.name + ".");
  } catch (error) {
    // Return the GM's current copy so a player's stale parcel view is refreshed on rejection.
    respond(false, error.message || "Could not claim the parcel items.", parcel);
  } finally {
    processingParcelClaims.delete(lockKey);
  }
}

function buildContent(parcel, actors, defaultTarget) {
  const targetId = defaultTarget?.id ?? "";
  const targets = actors.length
    ? actors.map(actor => '<option value="' + escapeHtml(actor.id) + '"' + (actor.id === targetId ? " selected" : "") + '>' +
      escapeHtml(actor.name) + (actor.type === "party" ? " (Party)" : "") + '</option>').join("")
    : '<option value="">No character or party sheet found</option>';
  const currencyRows = getCurrencies().map(currency => {
    const total = Math.max(0, Math.floor(Number(parcel.currency?.[currency.key]) || 0));
    const remaining = getAvailableCurrency(parcel, currency.key);
    const claimed = Math.max(0, total - remaining);
    return '<label class="dip-currency"><span><i class="' + escapeHtml(currency.icon) + '"></i> ' + escapeHtml(currency.label) +
      '<small class="dip-currency-balance">Current total: ' + total + ' � Claimed: ' + claimed + ' � Remaining: ' + remaining + '</small>' +
      '</span><input type="number" name="currency-' + currency.key + '" min="0" step="1" value="' + total + '"></label>';
  }).join("");
  const claimedNotice = parcel.claimed
    ? '<p class="dip-claimed"><i class="fa-solid fa-check"></i> This parcel has already been opened.</p>'
    : "";
  return '<form class="dip-form">' +
    '<label class="dip-field">Parcel name<input name="parcel-name" type="text" value="' + escapeHtml(parcel.name) + '" required></label>' +
    '<div class="dip-field"><label for="dip-parcel-image">Chest image</label><div class="dip-image-picker"><input id="dip-parcel-image" name="parcel-image" type="text" value="' + escapeHtml(parcel.image || DEFAULT_CHEST_IMAGE) + '"><button type="button" data-pick-image title="Browse for an image"><i class="fa-solid fa-folder-open"></i> Browse</button></div></div>' +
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
  const needsMigration = !Array.isArray(initialParcel?.itemIds) ||
    initialParcel.itemIds.length !== parcel.items.length || !Array.isArray(initialParcel?.claimedItems);
  ensureParcelItemIds(parcel);
  if (actor && needsMigration) {
    await actor.update({ ["flags." + MODULE_ID + ".parcel"]: parcel });
  }
  const existing = Boolean(actor);
  const buttons = [];

  if (existing) {
    buttons.push(makeButton("save", "Save Changes", "fa-solid fa-floppy-disk", async (event, button, dialog) => {
      if (processingParcelClaims.has(actor.id)) {
        notifyError("A player claim is being processed. Try saving again in a moment.");
        return false;
      }
      processingParcelClaims.add(actor.id);
      const next = mergeCurrentClaimState(actor, readForm(dialog.element, parcel));
      try {
        await actor.update({ ["flags." + MODULE_ID + ".parcel"]: next, name: next.name, img: next.image });
        ui.notifications.info("Parcel saved.");
        return next;
      } finally {
        processingParcelClaims.delete(actor.id);
      }
    }));
    buttons.push(makeButton("grant", parcel.claimed ? "Already Opened" : "Give Contents", "fa-solid fa-gift", async (event, button, dialog) => {
      if (parcel.claimed) return;
      const next = mergeCurrentClaimState(actor, readForm(dialog.element, parcel));
      const targetId = dialog.element.querySelector('[name="target-actor"]')?.value;
      const target = game.actors.get(targetId);
      if (!target || !actors.some(candidate => candidate.id === target.id)) {
        notifyError("Choose a character or party sheet first.");
        return false;
      }
      if (processingParcelClaims.has(actor.id)) {
        notifyError("A player claim is being processed. Try again in a moment.");
        return false;
      }
      processingParcelClaims.add(actor.id);
      try {
        await grantContents(target, next, next.claimedItems);
        next.claimed = true;
        next.claimedItems = [...new Set([...next.claimedItems, ...next.itemIds])];
        for (const key of CURRENCY_KEYS) {
          next.claimedCurrency[key] = Math.max(0, Math.floor(Number(next.currency[key]) || 0));
        }
        await actor.update({ name: next.name, img: next.image, ["flags." + MODULE_ID + ".parcel"]: next });
        ui.notifications.info("Contents added to " + target.name + ".");
        await dialog.close();
        return next;
      } catch (error) {
        console.error(MODULE_ID, error);
        notifyError("Could not give the parcel contents: " + (error.message || error));
        return false;
      } finally {
        processingParcelClaims.delete(actor.id);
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
  wireImagePicker(app.element);
  return app;
}

async function grantContents(target, parcel, claimedItems = []) {
  ensureParcelItemIds(parcel);
  const claimed = new Set(claimedItems);
  const availableItems = parcel.items.filter((item, index) => !claimed.has(parcel.itemIds[index]));
  if (availableItems.length) {
    const itemData = availableItems.map(item => {
      const copy = foundry.utils.deepClone(item);
      delete copy._id;
      delete copy.folder;
      delete copy.sort;
      return copy;
    });
    await target.createEmbeddedDocuments("Item", itemData);
  }
  const remainingCurrency = Object.fromEntries(CURRENCY_KEYS.map(key => [key, getAvailableCurrency(parcel, key)]));
  await grantCurrency(target, remainingCurrency);
}

async function getParcelFolder() {
  let folder = game.folders.find(candidate => candidate.type === "Actor" && candidate.name === "Item Parcels");
  if (!folder) folder = await Folder.create({ name: "Item Parcels", type: "Actor" });
  return folder;
}

async function createMapParcel(parcel) {
  ensureParcelItemIds(parcel);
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
  if (!controlled) return;
  const actor = token.actor;
  const parcel = actor?.getFlag(MODULE_ID, "parcel");
  if (!parcel) return;
  if (game.user.isGM) openParcelEditor({ actor, parcel });
  else if (isPlayerViewEnabled()) openPlayerParcel({ actor, parcel });
  else token.release();
});

Hooks.once("init", () => {
  game.settings.register(MODULE_ID, PLAYER_VIEW_SETTING, {
    name: "Enable Player Parcel View",
    hint: "Allow players to open parcel sheets and claim items or currency.",
    scope: "world",
    config: true,
    type: Boolean,
    default: true,
    onChange: enabled => {
      if (!enabled) {
        closeActivePlayerParcelViews();
        game.socket.emit(SOCKET_NAME, { type: "player-view-setting", enabled: false });
      }
    }
  });

  const TokenClass = foundry.canvas.placeables.Token;
  const originalCanControl = TokenClass.prototype._canControl;
  const originalCanDrag = TokenClass.prototype._canDrag;
  TokenClass.prototype._canControl = function(user, event) {
    if (!user.isGM && this.actor?.getFlag(MODULE_ID, "parcel")) return isPlayerViewEnabled();
    return originalCanControl.call(this, user, event);
  };
  TokenClass.prototype._canDrag = function(user, event) {
    if (!user.isGM && isPlayerViewEnabled() && this.actor?.getFlag(MODULE_ID, "parcel")) return false;
    return originalCanDrag.call(this, user, event);
  };
});

Hooks.on("updateSetting", (setting, changes) => {
  if (setting.key !== MODULE_ID + "." + PLAYER_VIEW_SETTING) return;
  if (changes?.value === false || setting.value === false) closeActivePlayerParcelViews();
});

Hooks.once("ready", () => {
  game.socket.on(SOCKET_NAME, message => {
    if (message?.type === "player-view-setting" && message.enabled === false) {
      closeActivePlayerParcelViews();
    }
    if (message?.type === "parcel-claim-result" && message.userId === game.user.id) {
      const resolve = pendingParcelRequests.get(message.requestId);
      if (resolve) {
        pendingParcelRequests.delete(message.requestId);
        resolve(message);
      }
    }
    if (message?.type === "parcel-claim-result" && message.parcel && message.actorId) {
      const views = activePlayerParcelViews.get(message.actorId);
      if (views) {
        for (const view of [...views]) {
          if (!view.root.isConnected) {
            views.delete(view);
            continue;
          }
          Object.assign(view.parcel, message.parcel);
          renderPlayerItems(view.root, view.parcel, view.character, view.party);
        }
        if (!views.size) activePlayerParcelViews.delete(message.actorId);
      }
    }
  });
  game.daggerheartItemParcels = {
    open: () => openParcelEditor(),
    openToken: token => {
      const actor = token?.actor ?? token;
      const parcel = actor?.getFlag?.(MODULE_ID, "parcel");
      if (parcel) {
        if (game.user.isGM) return openParcelEditor({ actor, parcel });
        if (!isPlayerViewEnabled()) return notifyError("Player parcel views are disabled by the GM.");
        return openPlayerParcel({ actor, parcel });
      }
      return notifyError("That token is not an item parcel.");
    }
  };
});

Hooks.on("createChatMessage", (message, options, userId) => {
  const request = message.getFlag(MODULE_ID, "parcelClaimRequest");
  if (!request || !game.user.isGM ||
    (game.users.activeGM && game.users.activeGM.id !== game.user.id)) return;
  handleParcelClaimRequest(request, userId).finally(() => message.delete().catch(console.error));
});

Hooks.on("closeApplicationV2", app => {
  for (const [actorId, views] of activePlayerParcelViews) {
    for (const view of views) if (view.app === app) views.delete(view);
    if (!views.size) activePlayerParcelViews.delete(actorId);
  }
});

