import { createApp } from "./app.js";

const port = Number(process.env.PORT ?? 4780);
const app = await createApp();

// Loopback only: nobody else on the network can connect.
app.listen(port, "127.0.0.1", () => {
  console.log(`AlambiCV is ready at http://localhost:${port} (Ctrl+C to stop it)`);
});
