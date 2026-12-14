# After Hours

A small multiplayer party game for friend groups. It uses plain HTML, CSS, and browser JavaScript with a built-in Node.js server. Rooms update by polling the server, so there are no external packages or service accounts to configure.

## Run locally

1. Install Node.js 18 or newer.
2. In this folder, run `npm start`.
3. Open `http://localhost:3000`.
4. To play across multiple devices on the same Wi-Fi, open the host computer's local network address on each device. To play over the internet, deploy this folder to a Node.js host and share the deployed URL.

The host creates a room and shares its six-character code. Rooms support 3–12 players. Each player gets one anonymous question turn. Everyone, including the question writer, votes privately. The result appears once all players have voted; ties are shown as ties. The host advances each round.

## Hosting notes

Room state is held in server memory. Rooms disappear if the server restarts, and this version is intended for a single server instance. The host should use a persistent Node.js process; a serverless host or multiple replicas need shared storage before deployment. Room codes expire after 12 hours.
