import mongoose from "mongoose";
import { getMongoUri, getMongoDbName } from "../utils/config";
import { logger } from "../utils/logger";

const connectDB = async () => {
  // Reject startup on failure; the entry point awaits this before listening.
  await mongoose.connect(getMongoUri(), { dbName: getMongoDbName() });
  logger.info("MongoDB connected successfully");
};

export const isDatabaseReady = async (): Promise<boolean> => {
  try {
    await mongoose.connection.db?.command({ ping: 1 }, { timeoutMS: 1500 });
    return mongoose.connection.readyState === mongoose.ConnectionStates.connected;
  } catch {
    return false;
  }
};

export default connectDB;
