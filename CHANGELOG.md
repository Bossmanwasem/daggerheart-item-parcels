# Changelog

## Unreleased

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

