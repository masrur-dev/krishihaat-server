export type TUserRole = "user" | "operator" | "admin";

export interface IUser {
  name: string;
  email: string;
  emailVerified: boolean;
  image?: string | null;
  role: TUserRole;
  phone?: string;
  district?: string;
  address?: string;
  farmName?: string;
  isVerified: boolean;
  createdAt: Date;
  updatedAt: Date;
}