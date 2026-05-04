import { createApp } from './app';

const PORT = process.env.PORT ?? 3000;

const app = createApp();

app.listen(PORT, () => {
  console.log(`Telecom Cart API  →  http://localhost:${PORT}`);
  console.log(`Health check      →  http://localhost:${PORT}/health`);
});
