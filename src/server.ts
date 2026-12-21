import app from "./app";
import config from "./config";
import connectDB from "./config/db";

const bootstrap = async (): Promise<void> => {
  try {
    await connectDB();

    app.listen(config.port, "0.0.0.0", () => {
      console.log(
        `KrishiHaat server is running on port ${config.port}`
      );

      console.log(`Environment: ${config.nodeEnv}`);
    });
  } catch (error) {
    console.error("Failed to start KrishiHaat server");
    console.error(
      error instanceof Error ? error.message : "Unknown error"
    );

    process.exit(1);
  }
};

void bootstrap();
