# Changelog

## 0.2.3

- Unlock the parcel for everyone after any player succeeds. Treat older per-player unlocks as shared.

## 0.2.2

- Open parcel contents immediately after a successful Finesse roll while keeping the chest locked for other players.
- Save lock changes to the world parcel actor, and refresh open player windows when the GM changes the lock.
- Preserve successful attempts made while the GM has the editor open.

## 0.2.1

- Restrict player party transfers to party sheets with Owner permission and allow choosing among multiple accessible sheets.
- Show currency in claim rows with an amount field and a Claimed status when exhausted.
- Split currency among player-owned members of the selected party.
- Add a world setting for locked parcels that automatically enables the player parcel view.
- Add per-parcel Finesse difficulty and hide item and currency details until each player succeeds.
- Use the Daggerheart action-roll dialog for lock attempts, including experiences and roll modifiers; active Pick and Pull domain cards grant advantage.
- Add an optional escalating Stress rule for repeated failed attempts, tracked per player and parcel.
- Return parcel contents through private GM-to-player responses and synchronize only claim status with other players.

## 0.2.0

- Add a world setting in Game Settings to enable or disable the player parcel view; disabling it closes open player views across connected clients, prevents players from selecting parcel tokens, and blocks new views and claims. Player view opens are authorized by the active GM so stale player-side settings cannot expose the sheet.
- Add a Foundry file picker for custom parcel chest images.
- Make long item lists scroll within the parcel editor.
- Add a player parcel view with one-time item claims and a party-sheet claim-all option.
- Show parcel currency to players, support choosing a currency claim amount, and split currency evenly with remainders assigned to the party sheet.
- Fix party-sheet currency validation so split claims can apply the remainder to the Daggerheart party actor.
- Refresh the player parcel view with the GM's current balances when a claim is rejected, and report the actual remaining amount.
- Show total, claimed, and remaining currency in the GM parcel editor while retaining total in the editable field.

## 0.1.0

- Initial public release.
- Add GM parcel creation UI for Daggerheart inventory items and currency.
- Place clickable chest tokens on a scene.
- Transfer parcel contents once to a selected character or party actor.



