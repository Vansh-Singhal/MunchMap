import { Schema, model } from "mongoose";

interface Counter {
  _id: string;
  sequence: number;
}

const CounterSchema = new Schema<Counter>({
  _id: { type: String, required: true },
  sequence: { type: Number, required: true },
});

const CounterDB = model<Counter>("Counter", CounterSchema);

export const nextSequence = async (key: string): Promise<number> => {
  const counter = await CounterDB.findOneAndUpdate(
    { _id: key }, { $inc: { sequence: 1 } }, { returnDocument: "after", upsert: true }
  );
  return counter.sequence;
};
