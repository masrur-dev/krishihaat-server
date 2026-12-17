import app from "./app";
import config from "./config";

app.listen(config.port, () => {
  console.log(
    `KrishiHaat server is running on port ${config.port}`
  );
  console.log(`Environment: ${config.nodeEnv}`);
});