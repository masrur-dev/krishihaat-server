import mongoose from "mongoose";
import config from "./index";

const connectDB = async (): Promise<void> => {
  await mongoose.connect(config.mongodbUri, {
    serverSelectionTimeoutMS: 10000,
  });

  console.log("MongoDB connected successfully");
  console.log(`Database: ${mongoose.connection.name}`);
};

export default connectDB;