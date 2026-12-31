import { Schema, model, Types } from "mongoose";
export interface MenuEvent {
  eventId: string;
  type: "updated";
  requestId?: string;
  occurredAt: Date;
}

export interface MenuItem {
  _id: Types.ObjectId;
  vendor: Types.ObjectId; // Outlet document ID, never the account ID.
  name: string;
  description?: string;
  category?: string;
  imageUrl?: string;
  pricePaise: number;
  isListed: boolean;
  isAvailable: boolean;
  pendingEvents: MenuEvent[];
  createdAt: Date;
  updatedAt: Date;
}
const MenuEventSchema = new Schema<MenuEvent>({
  eventId: { type: String, required: true },
  type: { type: String, required: true },
  requestId: { type: String },
  occurredAt: { type: Date, required: true },
}, { _id: false });

const MenuSchema = new Schema<MenuItem>({
  vendor: { type: Schema.Types.ObjectId, required: true, immutable: true },
  name: { type: String, required: true, trim: true },
  description: { type: String }, category: { type: String }, imageUrl: { type: String },
  pricePaise: { type: Number, required: true, min: 0, validate: Number.isSafeInteger },
  isListed: { type: Boolean, default: false, required: true },
  isAvailable: { type: Boolean, default: true, required: true },
  pendingEvents: { type: [MenuEventSchema], select: false },
}, {
  timestamps: true,
  toJSON: {
    transform: (_doc, result) => {
      const { pricePaise, __v: _version, pendingEvents: _events, ...item } = result;
      return { ...item, price: pricePaise / 100, currency: "INR" };
    },
  },
});
MenuSchema.index({ vendor: 1, isListed: 1, _id: 1 });
MenuSchema.index({ "pendingEvents.eventId": 1 }, { sparse: true });
const MenuDB = model<MenuItem>("Menu", MenuSchema);
export default MenuDB;
