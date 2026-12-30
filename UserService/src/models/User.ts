import { Schema, model, Types } from "mongoose";

export interface AccountEvent {
  eventId: string;
  type: "deleted" | "password_changed";
  requestId?: string;
  occurredAt: Date;
}

export interface User {
  _id: Types.ObjectId;
  name: string;
  email: string;
  password: string;
  contact: string;
  createdAt: Date;
  updatedAt: Date;
  role: "student" | "vendor" | "admin";
  loginsValidFrom?: Date;
  deletedAt?: Date;
  pendingEvents: AccountEvent[];
}

const AccountEventSchema = new Schema<AccountEvent>({
  eventId: { type: String, required: true },
  type: { type: String, required: true },
  requestId: { type: String },
  occurredAt: { type: Date, required: true },
}, { _id: false });

const UserSchema: Schema<User> = new Schema(
  {
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, unique: true, trim: true, lowercase: true },
    password: { type: String, required: true, select: false },
    contact: { type: String, required: true, trim: true },
    role: {
      type: String,
      enum: ["student", "vendor", "admin"],
      default : 'student',
      required: true,
    },
    loginsValidFrom: { type: Date, select: false },
    deletedAt: { type: Date, select: false },
    pendingEvents: { type: [AccountEventSchema], select: false },
  },
  {
    timestamps: true,
    toJSON: {
      transform: (_doc, result) => {
        const { password: _password, __v: _version, loginsValidFrom: _from, deletedAt: _at,
          pendingEvents: _events, ...user } = result;
        return user;
      },
    },
  }
);

UserSchema.index({ "pendingEvents.eventId": 1 }, { sparse: true });

UserSchema.pre(["find", "findOne", "findOneAndUpdate", "countDocuments"], function hideDeletedAccounts() {
  if (!this.getOptions().includeDeleted) this.where({ deletedAt: null });
});

const UserDB = model<User>("User", UserSchema);
export default UserDB;
