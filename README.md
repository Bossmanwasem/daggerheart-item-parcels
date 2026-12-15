# Daggerheart Item Parcels

A Foundry VTT module for quickly preparing loot and currency parcels in Daggerheart. Create a chest token on the current scene; clicking the chest opens its parcel. The GM can grant remaining contents to a character or party sheet, and players can claim individual items.

## Features

- GM-only launcher in Token Controls.
- Drag Daggerheart weapons, armor, consumables, and loot into a parcel.
- Choose a custom chest image with Foundry's file picker or enter an image path.
- Scroll the item list when a parcel contains more items than fit in the visible list.
- Let players claim individual items and chosen amounts of currency to a character they own. Currency rows show the available amount and a Claim or Claimed button.
- Let players send remaining items to a party sheet they own. When multiple owned party sheets are available, players can choose the destination.
- Split currency evenly among the selected party's player-owned characters, with any remainder going to that party sheet.
- Optionally lock parcels behind a Daggerheart Finesse roll, set a difficulty for each parcel, and keep contents hidden for each player until they succeed.
- Automatically give advantage when the rolling character has the Pick and Pull domain card in their active loadout; players can still select experiences and normal roll modifiers in the Daggerheart roll dialog.
- Optionally mark escalating Stress after failed attempts: the first failure marks 1 Stress, the second marks 2, and so on for that player and parcel.
- Add the Daggerheart currency types enabled in the world: coins, handfuls, bags, and chests.
- Recipient defaults to the selected character token, the user's assigned character, or the first party actor.
- Creates a clickable chest token and marks it opened after the GM grants its contents.

## Install from Foundry

1. Open Foundry Setup and choose **Add-on Modules**.
2. Choose **Install Module**.
3. Paste this manifest URL:
   https://raw.githubusercontent.com/Bossmanwasem/daggerheart-item-parcels/main/module.json
4. Install and enable **Daggerheart Item Parcels** in the world.

## Use

1. On the scene, choose **Token Controls** and click **Create Item Parcel**.
2. Drag items into the drop area, choose a chest image if desired, and enter currency.
3. Click **Create Chest on Map**. The chest appears at the center of the active scene; move it into position.
4. Select the chest token. The GM can choose a recipient and give the remaining contents; players can claim items individually or send all remaining items to the party sheet.
5. To use locked parcels, enable **Enable Locked Parcels** under **Game Settings**. This automatically turns on **Enable Player Parcel View**. Set a difficulty on any parcel and optionally enable **Stress on Failed Lock Attempts** in the same settings menu.

## Screenshots

### Launch the parcel creator

![Create Item Parcel button in the Token Controls](https://i.imgur.com/2dkmcPt.png)

### Build the parcel

![Parcel builder with a Daggerheart item and currency](https://i.imgur.com/PhJq6s1.png)

### Place and open the chest

![Chest token on the scene with its parcel ready to give](https://i.imgur.com/FdEjwQq.png)

### Review an opened parcel

![Opened Hag Chest parcel showing its item, currency, and opened status](https://i.imgur.com/kEZCjPt.png)

## Compatibility

Developed for Foundry VTT 14 and Daggerheart 2.12.9.

## License

No open-source license has been selected yet. Until a license is added, the source is publicly visible but retains its default copyright protections.
