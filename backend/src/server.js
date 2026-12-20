import { createApp } from './app.js';
import { config } from './config.js';
import { initDb } from './db.js';

await initDb();
createApp().listen(config.port, () => {
  console.log(`Backend running on http://localhost:${config.port} (${config.env})`);
});